import { randomUUID } from "node:crypto";
import type { AskInput, Draft, ReconEvent, TraceStep, Violation } from "../types.js";
import { loadKnowledge, type Knowledge } from "../knowledge/loader.js";
import { retrieve } from "../knowledge/retrieve.js";
import { resolveContext } from "../guardrails/context.js";
import { detectIntent } from "../guardrails/intent.js";
import { evaluateAll, verdictOf } from "../guardrails/rules.js";
import { composeDraft } from "../guardrails/draft.js";
import { generateDraft } from "../guardrails/generate.js";
import { verifyDraft } from "../guardrails/verify.js";
import { renderMarkdown, assistantInstructions } from "./render.js";
import { createLLM, type LLM } from "../llm/provider.js";
import { store } from "../audit/store.js";

export interface ReconOptions {
  llm?: LLM;
  knowledge?: Knowledge;
  record?: boolean;
  maxAttempts?: number;
}

/**
 * The harness. The model is one step in a fixed pipeline; it never decides on its own
 * what is allowed, never sees anything but retrieved pages, and its output is never shown
 * until it passes verification.
 *
 *   context -> intent -> rules (pre-check) -> retrieve -> generate -> verify (post-check)
 *                                                            ^____ retry once ___|  -> fallback
 */
export async function runRecon(input: AskInput, tool: ReconEvent["tool"], opts: ReconOptions = {}): Promise<ReconEvent> {
  const llm = opts.llm ?? (await createLLM());
  const k = opts.knowledge ?? loadKnowledge();
  const trace: TraceStep[] = [];
  const step = async <T>(name: string, fn: () => Promise<T> | T, describe: (r: T) => Omit<TraceStep, "name" | "ms">): Promise<T> => {
    const t0 = performance.now();
    const r = await fn();
    trace.push({ name, ms: Math.round(performance.now() - t0), ...describe(r) });
    return r;
  };
  const id = `evt_${randomUUID().slice(0, 8)}`;
  const text = [input.question, input.action && `About to run: ${input.action}`].filter(Boolean).join("\n");

  const ctx = await step("context", () => resolveContext(k, input), (c) => ({
    status: "ok",
    detail: [c.person ? `${c.person.name}, ${c.tenure_days} days in` : "unknown person", `${c.weekday_now} ${c.local_date}`,
      c.oncall ? `on-call ${c.oncall.name}` : "on-call unknown", c.service ? `service ${c.service.name} (${c.service_evidence})` : "no service"].join(" · "),
  }));

  const intent = await step("intent", () => detectIntent(llm, text, ctx.weekday_now), (i) => ({
    status: "ok", detail: `${i.kinds.join(", ")}${i.planned_day ? ` · day ${i.planned_day}` : ""} · via ${i.source}`, data: i.evidence,
  }));
  if (!ctx.service && intent.services.length) {
    const s = k.services.find((s) => intent.services.some((n) => s.aliases.includes(n) || s.name === n));
    if (s) { ctx.service = s; ctx.service_evidence = "model read it from the request"; }
  }
  const effectiveDay = intent.planned_day ?? ctx.weekday_now;

  const findings = await step("pre-check", () => evaluateAll(k.rules, ctx, intent), (fs) => {
    const fired = fs.filter((f) => f.fired);
    return { status: fired.length ? "warn" : "ok", detail: fired.length ? `fired: ${fired.map((f) => f.rule.id).join(", ")}` : `${fs.length} rules checked, none fired` };
  });
  const fired = findings.filter((f) => f.fired);
  const verdict = verdictOf(findings);

  const retrieved = await step("retrieve", () => retrieve(k, input.question, intent, findings, ctx.service?.page), (r) => ({
    status: "ok", detail: r.map((x) => x.page.id).join(", "), data: r.map((x) => ({ id: x.page.id, why: x.why })),
  }));
  const pageIds = retrieved.map((r) => r.page.id);
  const newJoiner = (ctx.tenure_days ?? 99) < 30;
  const composeArgs = { k, ctx, verdict, fired, pageIds, releaseIntent: intent.kinds.includes("release"), effectiveDay };

  let draft: Draft | undefined;
  let previous: { draft: Draft; violations: Violation[] } | undefined;
  let attempts = 0;
  const max = opts.maxAttempts ?? 2;
  while (attempts < max) {
    attempts++;
    let candidate: Draft;
    try {
      candidate = await step(`generate #${attempts}`, () => generateDraft(llm, {
        k, question: text, ctx, verdict, fired, pages: retrieved.map((r) => r.page), effectiveDay, previous,
        offline: () => composeDraft(composeArgs),
      }), (d) => ({ status: "ok", detail: `stance ${d.stance} · ${d.steps.length} steps · ${d.questions.length} questions`, data: d }));
    } catch (e) {
      trace.push({ name: `generate #${attempts}`, ms: 0, status: "fail", detail: `model error: ${(e as Error).message}` });
      continue;
    }
    const violations = await step(`post-check #${attempts}`, () => verifyDraft(candidate, { verdict, fired, pageIds, newJoiner }), (v) => ({
      status: v.length ? "fail" : "ok", detail: v.length ? `${v.length} violation(s): rejected` : "all checks passed", data: v,
    }));
    if (!violations.length) { draft = candidate; break; }
    previous = { draft: candidate, violations };
  }

  let fallback_used = false;
  if (!draft) {
    fallback_used = true;
    draft = await step("fallback", () => composeDraft(composeArgs), () => ({
      status: "warn", detail: "model drafts did not pass; answering from rule data only",
    }));
  }

  const event: ReconEvent = {
    id, at: new Date().toISOString(), tool, user: ctx.person?.handle ?? input.user, input,
    context: {
      now: ctx.now, weekday: ctx.weekday_now, effective_weekday: effectiveDay, person: ctx.person?.name, tenure_days: ctx.tenure_days,
      oncall: ctx.oncall?.name, service: ctx.service?.name, service_tier: ctx.service?.tier,
    },
    intent, verdict,
    findings: findings.map((f) => ({ rule_id: f.rule.id, title: f.rule.title, severity: f.rule.severity, fired: f.fired, source: f.rule.source, checks: f.checks })),
    sources: draft.citations.map((c) => ({ id: c, title: k.page(c)?.title ?? c })),
    draft,
    response_markdown: renderMarkdown(k, draft, verdict, fired, id),
    assistant_instructions: assistantInstructions(verdict, fired),
    provider: llm.name, attempts, fallback_used, trace,
  };
  if (opts.record !== false) store.append(event);
  return event;
}
