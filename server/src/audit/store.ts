import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ReconEvent } from "../types.js";

const here = path.dirname(fileURLToPath(import.meta.url));
export const EVENTS_FILE = process.env.RECON_EVENTS_FILE ?? path.resolve(here, "../../../data/events.jsonl");

/**
 * Append-only JSONL. The MCP server (one process per user's AI tool) and the API (UI)
 * are separate processes; a shared append-only file is the simplest thing that works.
 * In production: Postgres, with the same shape.
 */
export const store = {
  append(e: ReconEvent) {
    fs.mkdirSync(path.dirname(EVENTS_FILE), { recursive: true });
    fs.appendFileSync(EVENTS_FILE, JSON.stringify(e) + "\n");
  },
  list(): ReconEvent[] {
    if (!fs.existsSync(EVENTS_FILE)) return [];
    return fs.readFileSync(EVENTS_FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as ReconEvent).reverse();
  },
  get(id: string) {
    return this.list().find((e) => e.id === id);
  },
};
