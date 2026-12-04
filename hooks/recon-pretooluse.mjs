#!/usr/bin/env node
// Claude Code PreToolUse hook: before a Bash command that would release code, ask Recon.
// The MCP tools rely on the assistant choosing to call them; this hook does not.
//
// .claude/settings.json:
//   { "hooks": { "PreToolUse": [ { "matcher": "Bash",
//       "hooks": [ { "type": "command", "command": "node /path/to/recon/hooks/recon-pretooluse.mjs" } ] } ] } }
//
// Exit 2 blocks the tool call and sends stderr back to the model as the reason.
import { execSync } from "node:child_process";

const RELEASE = /\b(git\s+push\b.*\b(main|master)\b|git\s+merge\b.*\b(main|master)\b|gh\s+pr\s+merge\b|kubectl\s+(apply|rollout)|helm\s+upgrade|npm\s+run\s+deploy)\b/;
const API = process.env.RECON_API ?? "http://localhost:4317";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { tool_input = {}, cwd } = JSON.parse(input || "{}");
const command = tool_input.command ?? "";
if (!RELEASE.test(command)) process.exit(0);

let repo;
try {
  repo = execSync("git remote get-url origin", { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim().replace(/^.*[:/]([^/]+\/[^/]+?)(\.git)?$/, "$1");
} catch {}

try {
  const res = await fetch(`${API}/api/check`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: command, repo, user: process.env.RECON_USER }),
    signal: AbortSignal.timeout(20_000),
  });
  const e = await res.json();
  if (e.verdict === "hold" || e.verdict === "block") {
    console.error(`Recon ${e.verdict.toUpperCase()} (event ${e.id}). Do not run this command yet.\n\n${e.response_markdown}\n\n${e.assistant_instructions}`);
    process.exit(2);
  }
  process.exit(0);
} catch (err) {
  // Fail open, loudly: an unreachable Recon must not stop all work. (A team could choose fail-closed.)
  console.error(`[recon] check skipped, Recon unreachable: ${err.message}`);
  process.exit(0);
}
