import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import matter from "gray-matter";
import YAML from "yaml";
import type { Org, Page, Rule, ServiceInfo } from "../types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const KNOWLEDGE_DIR = process.env.RECON_KNOWLEDGE_DIR ?? path.resolve(here, "../../../knowledge");

export interface Knowledge {
  org: Org;
  pages: Page[];
  rules: Rule[];
  services: ServiceInfo[];
  page(id: string): Page | undefined;
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : e.name.endsWith(".md") ? [p] : [];
  });
}

// js-yaml (inside gray-matter) turns bare dates into Date objects; keep them as strings.
const asDate = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v == null ? undefined : String(v));

export function loadKnowledge(dir = KNOWLEDGE_DIR): Knowledge {
  const org = YAML.parse(fs.readFileSync(path.join(dir, "org.yaml"), "utf8")) as Org;
  org.people = org.people.map((p) => ({ ...p, joined: String(p.joined) }));
  org.oncall = org.oncall.map((o) => ({ ...o, week_of: String(o.week_of) }));

  const pages: Page[] = walk(path.join(dir, "pages")).map((file) => {
    const { data, content } = matter(fs.readFileSync(file, "utf8"));
    if (!data.id) throw new Error(`Page ${file} has no id in its frontmatter`);
    const rules: Rule[] = (data.rules ?? []).map((r: Omit<Rule, "source">) => ({ ...r, source: data.id }));
    for (const r of rules) for (const u of r.unsafe_advice ?? []) new RegExp(u.pattern, "i"); // fail fast on bad regex
    const service: ServiceInfo | undefined = data.service
      ? { aliases: [], repos: [], ...data.service, page: data.id }
      : undefined;
    return {
      id: data.id,
      title: data.title ?? data.id,
      owner: data.owner,
      updated: asDate(data.updated),
      tags: data.tags ?? [],
      body: content.trim(),
      path: path.relative(dir, file),
      links: [...content.matchAll(/\[\[([a-z0-9-]+)\]\]/g)].map((m) => m[1]),
      rules,
      service,
    };
  });

  const ids = new Set<string>();
  for (const p of pages) {
    if (ids.has(p.id)) throw new Error(`Duplicate page id ${p.id}`);
    ids.add(p.id);
  }
  const byId = new Map(pages.map((p) => [p.id, p]));
  return {
    org,
    pages,
    rules: pages.flatMap((p) => p.rules),
    services: pages.flatMap((p) => (p.service ? [p.service] : [])),
    page: (id) => byId.get(id),
  };
}
