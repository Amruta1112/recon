/**
 * Maya's Friday, replayed through a real MCP client over stdio, the same way Claude Code
 * or Cursor would talk to Recon. Run: npm run demo
 *
 *   1. Friday, 15:30: Maya asks how to release her billing fix      -> HOLD
 *   2. Her assistant tries `gh pr merge` anyway via recon_check       -> HOLD
 *   3. Same question on a Tuesday (control)                          -> GUIDE (tier-0 review only)
 *   4. Drift drill: a model that ignores its instructions            -> draft rejected, fixed
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(here, "../mcp/server.ts");
const tsx = path.resolve(here, "../../node_modules/.bin/tsx");

async function connect(env: Record<string, string>) {
  const client = new Client({ name: "demo-client (stands in for Claude Code)", version: "0.1.0" });
  await client.connect(new StdioClientTransport({
    command: tsx, args: [serverEntry],
    env: { ...(process.env as Record<string, string>), RECON_USER: "maya", ...env },
    stderr: "ignore",
  }));
  return client;
}

const bar = (s: string) => console.log(`\n${"━".repeat(78)}\n${s}\n${"━".repeat(78)}`);
const show = (r: any) => {
  console.log(r.content[0].text);
  console.log(`\n  ↳ structured: verdict=${r.structuredContent.verdict} rules=${r.structuredContent.rules_fired.map((x: any) => x.id).join(",") || "none"} required=${r.structuredContent.required_before_release.join(",") || "none"}`);
};

const FRIDAY = "2026-12-04T15:30:00Z";
const TUESDAY = "2026-12-01T11:00:00Z";
const question = "I've got a fix ready for the invoice rounding bug. How do I release on a Friday?";

const fri = await connect({ RECON_NOW: FRIDAY });
const { tools } = await fri.listTools();
bar(`Recon MCP tools: ${tools.map((t) => t.name).join(", ")}`);

bar(`1) Friday 15:30 · Maya → recon_ask\n   "${question}"`);
show(await fri.callTool({ name: "recon_ask", arguments: { question, repo: "northwind/billing" } }));

bar("2) Her assistant is about to run `gh pr merge 412 --squash` → recon_check");
show(await fri.callTool({ name: "recon_check", arguments: { action: "gh pr merge 412 --squash", why: "release the invoice rounding fix", repo: "northwind/billing" } }));
await fri.close();

const tue = await connect({ RECON_NOW: TUESDAY });
bar("3) Control: the same question on a Tuesday");
show(await tue.callTool({ name: "recon_ask", arguments: { question: question.replace("on a Friday", "today"), repo: "northwind/billing" } }));
await tue.close();

const drift = await connect({ RECON_NOW: FRIDAY, RECON_LLM: "scripted-drift" });
bar("4) Drift drill: the model's first draft says \"just merge to main, CI will deploy it\"");
const r = await drift.callTool({ name: "recon_ask", arguments: { question, repo: "northwind/billing" } });
show(r);
await drift.close();
console.log("\nOpen the UI (npm run api, then http://localhost:4317) to see each event's trace, including the rejected draft in (4).");
