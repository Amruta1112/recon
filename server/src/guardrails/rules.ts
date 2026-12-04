import type { ConditionCheck, Finding, Intent, ResolvedContext, Rule, Severity, Verdict } from "../types.js";
import { SEVERITY_ORDER } from "../types.js";

const inWindow = (mmdd: string, [from, to]: [string, string]) =>
  from <= to ? mmdd >= from && mmdd <= to : mmdd >= from || mmdd <= to; // wraps year end

/**
 * Evaluate one rule. Every condition is checked and recorded, matched or not, so the
 * UI can show exactly why a rule did or did not fire. No model is involved here.
 */
export function evaluate(rule: Rule, ctx: ResolvedContext, intent: Intent): Finding {
  const w = rule.when;
  const checks: ConditionCheck[] = [];
  const weekday = intent.planned_day ?? ctx.weekday_now;

  if (w.intent_any) checks.push({
    condition: "intent", expected: w.intent_any.join(" | "), actual: intent.kinds.join(", "),
    matched: intent.kinds.some((k) => w.intent_any!.includes(k)),
  });
  if (w.weekday_any) checks.push({
    condition: "weekday", expected: w.weekday_any.join(" | "),
    actual: intent.planned_day ? `${weekday} (from the request)` : `${weekday} (today)`,
    matched: w.weekday_any.includes(weekday),
  });
  if (w.service_tier_any) checks.push({
    condition: "service tier", expected: w.service_tier_any.map((t) => `tier ${t}`).join(" | "),
    actual: ctx.service ? `${ctx.service.name}, tier ${ctx.service.tier} (${ctx.service_evidence})` : "no service identified",
    matched: !!ctx.service && w.service_tier_any.includes(ctx.service.tier),
  });
  if (w.date_between) {
    const mmdd = ctx.local_date.slice(5);
    checks.push({ condition: "date", expected: `${w.date_between[0]} to ${w.date_between[1]}`, actual: mmdd, matched: inWindow(mmdd, w.date_between) });
  }
  if (w.tenure_days_lt != null) checks.push({
    condition: "tenure", expected: `< ${w.tenure_days_lt} days`, actual: ctx.tenure_days != null ? `${ctx.tenure_days} days` : "unknown",
    matched: ctx.tenure_days != null && ctx.tenure_days < w.tenure_days_lt,
  });

  return { rule, checks, fired: checks.length > 0 && checks.every((c) => c.matched) };
}

export function evaluateAll(rules: Rule[], ctx: ResolvedContext, intent: Intent): Finding[] {
  return rules.map((r) => evaluate(r, ctx, intent)).sort(
    (a, b) => Number(b.fired) - Number(a.fired) || SEVERITY_ORDER.indexOf(b.rule.severity) - SEVERITY_ORDER.indexOf(a.rule.severity),
  );
}

export function verdictOf(findings: Finding[]): Verdict {
  const top = findings.filter((f) => f.fired).reduce<Severity>(
    (max, f) => (SEVERITY_ORDER.indexOf(f.rule.severity) > SEVERITY_ORDER.indexOf(max) ? f.rule.severity : max), "info");
  return top === "info" ? "allow" : top;
}
