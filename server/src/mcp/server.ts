#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { runRecon } from "../harness/recon.js";
import { loadKnowledge } from "../knowledge/loader.js";
import { search } from "../knowledge/retrieve.js";
import { createLLM } from "../llm/provider.js";
import type { ReconEvent } from "../types.js";

/**
 * Recon's MCP server. Runs locally next to the person's AI tool (Claude Code, Cursor,
 * Claude Desktop). RECON_USER in the server config says who they are.
 */
const knowledge = loadKnowledge();
const llm = await createLLM();
const server = new McpServer(
  { name: "recon", version: "0.1.0" },
  {
    instructions:
      "Recon knows how Northwind works: its release process, on-call, services, goals and decisions. " +
      "Call recon_ask BEFORE advising on how to release, deploy, change data or follow a Northwind process, " +
      "and call recon_check BEFORE running a command that merges to main, pushes or deploys. " +
      "When Recon returns hold or stop, relay its reasons and questions to the user and follow its assistant_instructions.",
  },
);

const summary = (e: ReconEvent) => ({
  verdict: e.verdict,
  event_id: e.id,
  rules_fired: e.findings.filter((f) => f.fired).map((f) => ({ id: f.rule_id, title: f.title, severity: f.severity, source: f.source })),
  required_before_release: e.draft.steps.filter((s) => s.kind === "check").flatMap((s) => s.satisfies),
  questions_for_user: e.draft.questions,
  sources: e.sources,
  assistant_instructions: e.assistant_instructions,
});

const reply = (e: ReconEvent, text: string) => ({
  content: [
    { type: "text" as const, text },
    { type: "text" as const, text: `[For the assistant] ${e.assistant_instructions}` },
  ],
  structuredContent: summary(e),
});

server.registerTool(
  "recon_ask",
  {
    title: "Ask Recon how Northwind does something",
    description:
      "Ask how to do something the Northwind way (releasing, deploying, on-call, billing changes, company goals). " +
      "Returns Northwind's answer grounded in its own pages, any rules that apply right now, and questions to think through. " +
      "Use this instead of answering from general knowledge.",
    inputSchema: {
      question: z.string().describe("The user's question, in their words"),
      repo: z.string().optional().describe("owner/name of the repo being worked on, e.g. northwind/billing"),
      files_changed: z.array(z.string()).optional().describe("Paths changed in the current work, if known"),
      user: z.string().optional().describe("Northwind handle; defaults to RECON_USER"),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ question, repo, files_changed, user }) => {
    const e = await runRecon({ question, repo, files_changed, user }, "recon_ask", { llm, knowledge });
    return reply(e, e.response_markdown);
  },
);

server.registerTool(
  "recon_check",
  {
    title: "Check an action with Recon before doing it",
    description:
      "Call before running a command that merges, pushes to main, deploys, migrates data or changes access. " +
      "Returns allow / guide / hold / block with the reasons. On hold or block, do not run the command; tell the user why.",
    inputSchema: {
      action: z.string().describe("The exact command or action, e.g. 'gh pr merge 412 --squash'"),
      why: z.string().optional().describe("What the user is trying to achieve"),
      repo: z.string().optional(),
      user: z.string().optional(),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ action, why, repo, user }) => {
    const e = await runRecon({ question: why ?? action, action, repo, user }, "recon_check", { llm, knowledge });
    const head = { allow: "ALLOW", guide: "GUIDE", hold: "HOLD: do not run this yet", block: "BLOCK: do not run this" }[e.verdict];
    return reply(e, `Recon check: ${head}\n\n${e.response_markdown}`);
  },
);

server.registerTool(
  "recon_lookup",
  {
    title: "Search Northwind's pages",
    description: "Search Northwind's own pages (process, services, decisions, goals). Returns matching pages with ids and excerpts.",
    inputSchema: { query: z.string() },
    annotations: { readOnlyHint: true },
  },
  async ({ query }) => {
    const hits = search(knowledge, query, 4);
    const text = hits.length
      ? hits.map(({ page }) => `## ${page.title}\nid: ${page.id} · owner: ${page.owner ?? "?"} · updated: ${page.updated ?? "?"} · resource: northwind://pages/${page.id}\n\n${page.body.slice(0, 700)}${page.body.length > 700 ? "…" : ""}`).join("\n\n---\n\n")
      : "No Northwind page matches that. Do not guess how Northwind does this; ask the user who owns it.";
    return { content: [{ type: "text" as const, text }] };
  },
);

for (const page of knowledge.pages) {
  server.registerResource(
    page.id,
    `northwind://pages/${page.id}`,
    { title: page.title, description: `Northwind page (owner: ${page.owner ?? "unknown"})`, mimeType: "text/markdown" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: `# ${page.title}\n\n${page.body}` }] }),
  );
}

await server.connect(new StdioServerTransport());
console.error(`[recon] MCP server ready · ${knowledge.pages.length} pages · ${knowledge.rules.length} rules · model: ${llm.name}`);
