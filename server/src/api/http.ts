import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runRecon } from "../harness/recon.js";
import { loadKnowledge } from "../knowledge/loader.js";
import { createLLM } from "../llm/provider.js";
import { store } from "../audit/store.js";

/** HTTP API for the UI and the Claude Code hook. Also serves the built UI if present. */
const PORT = Number(process.env.PORT ?? 4317);
const here = path.dirname(fileURLToPath(import.meta.url));
const UI_DIST = path.resolve(here, "../../../ui/dist");
const knowledge = loadKnowledge();
const llm = await createLLM();

const json = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" });
  res.end(JSON.stringify(body));
};
const readBody = (req: http.IncomingMessage) =>
  new Promise<any>((resolve, reject) => {
    let s = "";
    req.on("data", (d) => (s += d));
    req.on("end", () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { reject(e); } });
  });

const MIME: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml" };

http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  try {
    if (req.method === "OPTIONS") return json(res, 204, {});
    if (url.pathname === "/api/health") return json(res, 200, { ok: true, model: llm.name, pages: knowledge.pages.length, rules: knowledge.rules.length });
    if (url.pathname === "/api/events" && req.method === "GET") {
      return json(res, 200, store.list().map((e) => ({
        id: e.id, at: e.at, now: e.context.now, tool: e.tool, user: e.context.person ?? e.user, question: e.input.question, action: e.input.action,
        verdict: e.verdict, rules: e.findings.filter((f) => f.fired).map((f) => f.rule_id), provider: e.provider, fallback_used: e.fallback_used, attempts: e.attempts,
      })));
    }
    const m = url.pathname.match(/^\/api\/events\/([\w-]+)$/);
    if (m) {
      const e = store.get(m[1]);
      return e ? json(res, 200, e) : json(res, 404, { error: "not found" });
    }
    if (url.pathname === "/api/pages") {
      return json(res, 200, knowledge.pages.map((p) => ({ id: p.id, title: p.title, owner: p.owner, updated: p.updated, path: p.path, rules: p.rules.map((r) => ({ id: r.id, title: r.title, severity: r.severity })) })));
    }
    if ((url.pathname === "/api/ask" || url.pathname === "/api/check") && req.method === "POST") {
      const b = await readBody(req);
      const isCheck = url.pathname === "/api/check";
      if (!(isCheck ? b.action : b.question)) return json(res, 400, { error: isCheck ? "action is required" : "question is required" });
      const e = await runRecon({ question: b.question ?? b.action, action: b.action, user: b.user, repo: b.repo, now: b.now }, isCheck ? "recon_check" : "recon_ask", { llm, knowledge });
      return json(res, 200, e);
    }
    // Static UI
    if (fs.existsSync(UI_DIST)) {
      const file = path.join(UI_DIST, url.pathname === "/" ? "index.html" : url.pathname);
      const target = file.startsWith(UI_DIST) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : path.join(UI_DIST, "index.html");
      res.writeHead(200, { "content-type": MIME[path.extname(target)] ?? "application/octet-stream" });
      return fs.createReadStream(target).pipe(res);
    }
    json(res, 404, { error: "not found" });
  } catch (e) {
    json(res, 500, { error: (e as Error).message });
  }
}).listen(PORT, () => console.log(`[recon] API on http://localhost:${PORT} · model: ${llm.name}`));
