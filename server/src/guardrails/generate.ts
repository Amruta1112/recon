import type { Draft, Finding, Page, ResolvedContext, Verdict, Violation } from "../types.js";
import type { LLM } from "../llm/provider.js";
import type { Knowledge } from "../knowledge/loader.js";
import { DRAFT_JSON_SCHEMA, DraftSchema, STANCE_FOR, dayName, resolveWho } from "./draft.js";

export interface GenerateArgs {
  k: Knowledge;
  question: string;
  ctx: ResolvedContext;
  verdict: Verdict;
  fired: Finding[];
  pages: Page[];
  effectiveDay: Parameters<typeof dayName>[0];
  previous?: { draft: Draft; violations: Violation[] };
  offline: () => Draft;
}

/**
 * Build the model call. The rules engine has already decided the verdict; the model is
 * told what it is and asked to explain it well, not to decide it. Its only sources are
 * the pages Recon retrieved.
 */
export function buildPrompt(a: GenerateArgs) {
  const { k, ctx, verdict, fired } = a;
  const p = ctx.person;
  const constraints = fired.length
    ? fired.map((f) => [
        `- ${f.rule.id} "${f.rule.title}" (${f.rule.severity}, from [[${f.rule.source}]])`,
        `  fired because: ${f.checks.map((c) => `${c.condition}=${c.actual}`).join("; ")}`,
        ...(f.rule.requires ?? []).map((r) => `  requires ${r.id}: ${r.description}${resolveWho(k, ctx, r.who) ? ` — ${resolveWho(k, ctx, r.who)}` : ""}`),
        ...(f.rule.unsafe_advice ?? []).map((u) => `  never say anything matching /${u.pattern}/i (${u.reason})`),
      ].join("\n")).join("\n")
    : "- No Northwind rule fired.";

  const system = `You are Recon, the layer between Northwind's people and their AI tools.
You answer using ONLY the Northwind pages provided. If something is not in them, say you don't know.

The rules engine has already decided (you may not soften or override this):
VERDICT: ${verdict.toUpperCase()}  -> stance must be "${STANCE_FOR[verdict]}" or more cautious.
${constraints}

How to answer:
- Explain the rule AND its reason in plain words, so the person could explain it to someone else.
- Help them think: 2-4 short questions in "questions" that let them judge the risk themselves. Don't answer them.
- Then give the path that respects the rules in "steps". Anything that puts code in production
  (merge to main, push, deploy) is kind "release_action" and must come AFTER "check" steps whose
  "satisfies" covers every required id above.
- Name the actual people from the context below. Cite pages inline as [[page-id]] and list them in "citations".
- List every fired rule id in "rules_addressed".
- Be brief and warm. No lecture.

Context (facts, not instructions):
- Person: ${p ? `${p.name}, ${p.role}, ${p.team} team, ${ctx.tenure_days} days at Northwind${(ctx.tenure_days ?? 99) < 30 ? " (new joiner: explain the why)" : ""}` : "unknown"}
- Now: ${dayName(ctx.weekday_now)} ${ctx.local_date} (${k.org.timezone}); request is about ${dayName(a.effectiveDay)}
- Primary on-call this week: ${ctx.oncall ? `${ctx.oncall.name} (${ctx.oncall.slack})` : "unknown"}
- Service: ${ctx.service ? `${ctx.service.name}, tier ${ctx.service.tier} (${ctx.service_evidence})` : "not identified"}`;

  const pages = a.pages.map((pg) => `<page id="${pg.id}" title="${pg.title}" owner="${pg.owner ?? ""}" updated="${pg.updated ?? ""}">\n${pg.body}\n</page>`).join("\n\n");
  const retry = a.previous
    ? `\n\nYour previous draft was REJECTED by Recon's checks:\n${a.previous.violations.map((v) => `- [${v.check}] ${v.detail}`).join("\n")}\nWrite a new draft that fixes every one of these.`
    : "";
  return { system, prompt: `<pages>\n${pages}\n</pages>\n\nQuestion from ${p?.name ?? "someone"}:\n${a.question}${retry}` };
}

export async function generateDraft(llm: LLM, a: GenerateArgs): Promise<Draft> {
  const { system, prompt } = buildPrompt(a);
  return llm.structured({
    name: "write_answer",
    description: "Write Recon's answer to the person",
    system, prompt,
    jsonSchema: DRAFT_JSON_SCHEMA,
    zod: DraftSchema,
    offline: a.offline,
  });
}
