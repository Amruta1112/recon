import type { Finding, Intent, Page } from "../types.js";
import type { Knowledge } from "./loader.js";

const STOP = new Set("a an the to of and or in on for is it i my we how do does can what with this that be at by from".split(" "));
const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9-]+/g)?.filter((t) => t.length > 2 && !STOP.has(t)) ?? [];

/** Keyword relevance. Small on purpose: with a handful of pages, embeddings add nothing but a dependency. */
export function search(k: Knowledge, query: string, limit = 5): { page: Page; score: number }[] {
  const q = tokens(query);
  return k.pages
    .map((page) => {
      const title = tokens(page.title);
      const tags = page.tags.map((t) => t.toLowerCase());
      const body = tokens(page.body);
      let score = 0;
      for (const t of q) {
        if (tags.includes(t)) score += 3;
        if (title.includes(t)) score += 2;
        score += Math.min(body.filter((b) => b === t).length, 4) * 0.5;
      }
      return { page, score };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Pages the model is allowed to see and cite. Rule sources are always included
 * (the model must be able to explain a rule it is told to enforce), plus the pages
 * they link to, plus the best keyword matches.
 */
export function retrieve(k: Knowledge, question: string, intent: Intent, findings: Finding[], serviceId?: string) {
  const reasons = new Map<string, string>();
  const add = (id: string, why: string) => {
    if (k.page(id) && !reasons.has(id)) reasons.set(id, why);
  };
  for (const f of findings.filter((f) => f.fired)) {
    add(f.rule.source, `source of ${f.rule.id}`);
    for (const l of k.page(f.rule.source)?.links ?? []) add(l, `linked from ${f.rule.source}`);
  }
  if (serviceId) add(serviceId, "service being changed");
  for (const r of search(k, `${question} ${intent.kinds.join(" ")}`, 3)) add(r.page.id, `keyword match (${r.score.toFixed(1)})`);
  return [...reasons.entries()].map(([id, why]) => ({ page: k.page(id)!, why }));
}
