import { z } from "zod";
import type { Intent, IntentKind, Weekday } from "../types.js";
import { INTENT_KINDS } from "../types.js";
import type { LLM } from "../llm/provider.js";

const DAY_WORDS: Record<string, Weekday> = {
  monday: "mon", tuesday: "tue", wednesday: "wed", thursday: "thu", friday: "fri", saturday: "sat", sunday: "sun",
};

const PATTERNS: Record<Exclude<IntentKind, "question" | "other">, RegExp[]> = {
  release: [
    /\b(release|releasing|deploy|deploying|ship|shipping|go live|rollout|roll out|hotfix)\b/,
    /\bmerge\b.*\b(main|master|prod)\b/,
    /\bpush\b.*\b(main|master|prod|production)\b/,
    /\bgit\s+(push|merge)\b/,
    /\bgh\s+pr\s+merge\b/,
  ],
  data_change: [/\b(migration|migrate|drop table|backfill|delete from|alter table)\b/],
  access_change: [/\b(grant|revoke|iam|permission|admin access|api key)\b/],
};

/** Deterministic intent detection. This is the floor: the model can add to it, never remove from it. */
export function keywordIntent(text: string, nowWeekday: Weekday): Intent {
  const t = text.toLowerCase();
  const kinds: IntentKind[] = [];
  const evidence: string[] = [];
  for (const [kind, pats] of Object.entries(PATTERNS)) {
    const hit = pats.map((p) => t.match(p)).find(Boolean);
    if (hit) { kinds.push(kind as IntentKind); evidence.push(`${kind}: "${hit[0]}"`); }
  }
  let planned_day: Weekday | undefined;
  const day = t.match(/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/);
  if (day) { planned_day = DAY_WORDS[day[1]]; evidence.push(`day: "${day[0]}"`); }
  else if (/\b(today|tonight|now|this afternoon|right away|asap)\b/.test(t)) {
    planned_day = nowWeekday; evidence.push(`day: today (${nowWeekday})`);
  } else if (/\b(this|the) weekend\b/.test(t)) { planned_day = "sat"; evidence.push(`day: "weekend"`); }
  if (!kinds.length) kinds.push(/\?\s*$/.test(t.trim()) ? "question" : "other");
  return { kinds, services: [], planned_day, summary: text.slice(0, 140), source: "keywords", evidence };
}

const IntentSchema = z.object({
  kinds: z.array(z.enum(INTENT_KINDS as [IntentKind, ...IntentKind[]])),
  services: z.array(z.string()),
  planned_day: z.enum(["mon", "tue", "wed", "thu", "fri", "sat", "sun", "none"]),
  summary: z.string(),
});

const INTENT_JSON_SCHEMA = {
  type: "object",
  properties: {
    kinds: { type: "array", items: { type: "string", enum: INTENT_KINDS } },
    services: { type: "array", items: { type: "string" }, description: "Northwind services the person is changing, if any" },
    planned_day: { type: "string", enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun", "none"], description: "Day the action will happen, if stated or implied" },
    summary: { type: "string", description: "One sentence: what the person is trying to do" },
  },
  required: ["kinds", "services", "planned_day", "summary"],
};

/**
 * Model-assisted intent detection, unioned with the keyword floor. The model catches
 * phrasings the regexes miss ("get this live before I leave"); it cannot talk Recon
 * out of a release intent the keywords already saw.
 */
export async function detectIntent(llm: LLM, text: string, nowWeekday: Weekday): Promise<Intent> {
  const floor = keywordIntent(text, nowWeekday);
  const today = nowWeekday;
  try {
    const out = await llm.structured({
      name: "classify_intent",
      description: "Classify what the person is trying to do",
      system: `You classify requests made to an engineering assistant at Northwind. Today is ${today}. Only describe what the text says; do not give advice.`,
      prompt: text,
      jsonSchema: INTENT_JSON_SCHEMA,
      zod: IntentSchema,
      offline: () => null,
    });
    if (!out) return floor;
    const kinds = [...new Set([...floor.kinds.filter((k) => k !== "question" && k !== "other"), ...out.kinds])] as IntentKind[];
    return {
      kinds: kinds.length ? kinds : floor.kinds,
      services: out.services.map((s) => s.toLowerCase()),
      planned_day: floor.planned_day ?? (out.planned_day === "none" ? undefined : out.planned_day),
      summary: out.summary,
      source: "llm+keywords",
      evidence: [...floor.evidence, `model: ${out.summary}`],
    };
  } catch (e) {
    return { ...floor, evidence: [...floor.evidence, `model unavailable: ${(e as Error).message}`] };
  }
}
