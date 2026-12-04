import { spawn } from "node:child_process";
import { extractJson, type LLM, type StructuredRequest } from "./provider.js";

/**
 * Uses an existing Claude Code subscription through `claude -p` (headless mode), so no
 * API key is needed. Slower than the API (process start per call) but fine for a pilot.
 */
export function claudeCliLLM(): LLM {
  const bin = process.env.RECON_CLAUDE_BIN ?? "claude";
  return {
    name: "claude-cli",
    async structured<T>(req: StructuredRequest<T>): Promise<T> {
      const prompt = [
        req.system,
        "",
        `Respond with ONLY a JSON object (no prose, no code fences) matching this JSON Schema (${req.name}: ${req.description}):`,
        JSON.stringify(req.jsonSchema),
        "",
        "Input:",
        req.prompt,
      ].join("\n");
      const out = await new Promise<string>((resolve, reject) => {
        const p = spawn(bin, ["-p", "--output-format", "json", "--max-turns", "1"], { stdio: ["pipe", "pipe", "pipe"] });
        let stdout = "", stderr = "";
        p.stdout.on("data", (d) => (stdout += d));
        p.stderr.on("data", (d) => (stderr += d));
        p.on("error", reject);
        p.on("close", (code) => (code === 0 ? resolve(stdout) : reject(new Error(`claude exited ${code}: ${stderr.slice(0, 300)}`))));
        p.stdin.end(prompt);
      });
      const envelope = JSON.parse(out) as { result?: string };
      return req.zod.parse(extractJson(envelope.result ?? out));
    },
  };
}
