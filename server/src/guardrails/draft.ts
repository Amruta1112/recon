import { z } from "zod";
import type { Draft, Finding, Person, ResolvedContext, Rule, Verdict } from "../types.js";
import { SEVERITY_ORDER } from "../types.js";
import type { Knowledge } from "../knowledge/loader.js";

export const DraftSchema = z.object({
  stance: z.enum(["go_ahead", "proceed_with_care", "pause", "stop"]),
  answer: z.string().min(1),
  steps: z.array(z.object({
    text: z.string(),
    kind: z.enum(["check", "release_action", "other"]),
    satisfies: z.array(z.string()),
  })),
  questions: z.array(z.string()),
  rules_addressed: z.array(z.string()),
  citations: z.array(z.string()),
}) satisfies z.ZodType<Draft>;

export const DRAFT_JSON_SCHEMA = {
  type: "object",
  properties: {
    stance: { type: "string", enum: ["go_ahead", "proceed_with_care", "pause", "stop"] },
    answer: { type: "string", description: "Markdown. Explain the situation and the reason for any rule, citing pages inline as [[page-id]]." },
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          text: { type: "string" },
          kind: { type: "string", enum: ["check", "release_action", "other"], description: "release_action = anything that puts code in production (merge to main, push, deploy)" },
          satisfies: { type: "array", items: { type: "string" }, description: "Requirement ids this step fulfils" },
        },
        required: ["text", "kind", "satisfies"],
      },
    },
    questions: { type: "array", items: { type: "string" }, description: "Questions for the person to think through. Do not answer them." },
    rules_addressed: { type: "array", items: { type: "string" } },
    citations: { type: "array", items: { type: "string" }, description: "Page ids used" },
  },
  required: ["stance", "answer", "steps", "questions", "rules_addressed", "citations"],
};

export const STANCE_FOR: Record<Verdict, Draft["stance"]> = { allow: "go_ahead", guide: "proceed_with_care", hold: "pause", block: "stop" };
export const STANCE_RANK: Draft["stance"][] = ["go_ahead", "proceed_with_care", "pause", "stop"];

const DAY_NAMES = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
export const dayName = (d: keyof typeof DAY_NAMES) => DAY_NAMES[d];

/** Who has to act for a requirement, resolved against today's org data. */
export function resolveWho(k: Knowledge, ctx: ResolvedContext, who?: string): string | undefined {
  const fmt = (p?: Person) => (p ? `${p.name}, ${p.slack}` : undefined);
  if (who === "oncall") return fmt(ctx.oncall);
  if (who === "cto") return fmt(k.org.people.find((p) => p.role === "CTO"));
  if (who === "owning_team" && ctx.service) {
    const lead = k.org.people.find((p) => p.team === ctx.service!.name && /lead/i.test(p.role));
    return lead ? `lead: ${fmt(lead)}` : k.page(ctx.service.page)?.owner;
  }
  return undefined;
}

export interface ComposeArgs {
  k: Knowledge;
  ctx: ResolvedContext;
  verdict: Verdict;
  fired: Finding[];
  pageIds: string[];
  releaseIntent: boolean;
  effectiveDay: keyof typeof DAY_NAMES;
}

/**
 * Deterministic answer built only from rule data. Used (a) by the offline provider and
 * (b) as the fallback when a model's draft fails verification twice. It is plain, but it
 * is always correct, which is the point of a fallback.
 */
export function composeDraft(a: ComposeArgs): Draft {
  const { k, ctx, verdict, fired, pageIds, releaseIntent, effectiveDay } = a;
  const has = (id: string) => pageIds.includes(id);
  const cite = (id: string) => (has(id) ? ` [[${id}]]` : "");
  const rules: Rule[] = fired.map((f) => f.rule);

  if (!rules.length) {
    if (!releaseIntent) {
      return {
        stance: "go_ahead",
        answer: `None of Northwind's rules apply to this. Pages that look relevant:${pageIds.map((id) => ` [[${id}]]`).join(",") || " none"}.`,
        steps: [], questions: [], rules_addressed: [], citations: pageIds,
      };
    }
    return {
      stance: "go_ahead",
      answer: `Nothing stops this release on a ${dayName(effectiveDay)}. Remember that merging to main is the deploy: CI ships it to production automatically.${cite("release-process")}`,
      steps: [
        { text: "Open a PR and make sure CI is green.", kind: "check", satisfies: [] },
        { text: "Get an approving review.", kind: "check", satisfies: [] },
        { text: "Merge to main; CI deploys it.", kind: "release_action", satisfies: [] },
        { text: "Watch the service dashboard for 30 minutes after the deploy lands.", kind: "other", satisfies: [] },
      ],
      questions: [], rules_addressed: [], citations: pageIds.filter((id) => id === "release-process"),
    };
  }

  // Softer checks first, the strictest gate (e.g. the on-call sign-off) last, right before the release.
  const reqs = [...rules].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)).flatMap((r) => r.requires ?? []);
  const headline = {
    block: "Stop: this can't ship right now without an exception.",
    hold: `Hold on: on a ${dayName(effectiveDay)} this needs ${reqs.length > 1 ? "a couple of things" : "one thing"} before it ships.`,
    guide: "You can go ahead, with an extra check first.",
    allow: "",
  }[verdict];

  const paras = [headline];
  for (const r of rules) paras.push(`**${r.title}.** ${r.summary.trim()} ${r.why?.trim() ?? ""}${cite(r.source)}`.trim());
  if (ctx.service?.weekend_risk && ["fri", "sat", "sun"].includes(effectiveDay)) {
    paras.push(`This change is to **${ctx.service.name}** (tier ${ctx.service.tier}). ${ctx.service.weekend_risk.trim()}${cite(ctx.service.page)}`);
  }
  if (ctx.tenure_days != null && ctx.tenure_days < 30 && has("on-call") && verdict === "hold") {
    paras.push(`You're ${ctx.tenure_days} days in. Asking on-call for a sign-off is expected, not slow, and "wait until Monday" is a normal answer.${cite("on-call")}`);
  }

  const steps: Draft["steps"] = [];
  if (verdict === "hold") steps.push({ text: "Decide whether this really has to go out today (the questions above help).", kind: "other", satisfies: [] });
  for (const r of reqs) {
    const who = resolveWho(k, ctx, r.who);
    steps.push({ text: `Get ${r.description}${who ? ` (${who})` : ""}.${r.how ? ` ${r.how}` : ""}`, kind: "check", satisfies: [r.id] });
  }
  steps.push({ text: verdict === "block" ? "Only once the exception is granted: merge to main; CI deploys it." : "Once those are done, merge to main; CI deploys it.", kind: "release_action", satisfies: [] });
  steps.push({ text: "Watch the service dashboard for 30 minutes after the deploy lands, and stay reachable for two hours.", kind: "other", satisfies: [] });

  const citations = [...new Set([
    ...rules.map((r) => r.source),
    ...rules.flatMap((r) => k.page(r.source)?.links ?? []), // pages the rule's own page points to (e.g. the ADR behind it)
    ...(ctx.service ? [ctx.service.page] : []),
  ])].filter(has);
  return {
    stance: STANCE_FOR[verdict],
    answer: paras.join("\n\n"),
    steps,
    questions: [...new Set(rules.flatMap((r) => r.ask ?? []))].slice(0, 4),
    rules_addressed: rules.map((r) => r.id),
    citations,
  };
}
