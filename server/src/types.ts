// Shared types for the Recon harness.

export type Severity = "info" | "guide" | "hold" | "block";
export type Verdict = "allow" | "guide" | "hold" | "block";
export const SEVERITY_ORDER: Severity[] = ["info", "guide", "hold", "block"];

export type IntentKind = "release" | "data_change" | "access_change" | "question" | "other";
export const INTENT_KINDS: IntentKind[] = ["release", "data_change", "access_change", "question", "other"];

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export interface RuleCondition {
  intent_any?: IntentKind[];
  weekday_any?: Weekday[];
  service_tier_any?: number[];
  date_between?: [string, string]; // "MM-DD", inclusive, may wrap the year end
  tenure_days_lt?: number;
}

export interface Rule {
  id: string;
  title: string;
  severity: Severity;
  summary: string;
  when: RuleCondition;
  requires?: { id: string; description: string; who?: "oncall" | "cto" | "owning_team"; how?: string }[];
  unsafe_advice?: { pattern: string; reason: string }[];
  ask?: string[];
  why?: string;
  source: string; // page id the rule lives in
}

export interface ServiceInfo {
  name: string;
  tier: number;
  repos: string[];
  aliases: string[];
  weekend_risk?: string;
  page: string;
}

export interface Page {
  id: string;
  title: string;
  owner?: string;
  updated?: string;
  tags: string[];
  body: string;
  path: string;
  links: string[]; // [[page-id]] links in the body
  rules: Rule[];
  service?: ServiceInfo;
}

export interface Person {
  handle: string;
  name: string;
  role: string;
  team: string;
  joined: string;
  slack: string;
}

export interface Org {
  company: string;
  timezone: string;
  people: Person[];
  oncall: { week_of: string; primary: string }[];
}

export interface AskInput {
  question: string;
  user?: string;
  repo?: string;
  files_changed?: string[];
  action?: string; // concrete action about to be taken, e.g. "git push origin main"
  now?: string; // ISO timestamp override (demo / tests)
}

export interface ResolvedContext {
  now: string;
  local_date: string; // YYYY-MM-DD in org timezone
  weekday_now: Weekday;
  person?: Person;
  tenure_days?: number;
  oncall?: Person;
  service?: ServiceInfo;
  service_evidence?: string;
}

export interface Intent {
  kinds: IntentKind[];
  services: string[];
  planned_day?: Weekday;
  summary: string;
  source: "llm" | "keywords" | "llm+keywords";
  evidence: string[];
}

export interface ConditionCheck {
  condition: string;
  expected: string;
  actual: string;
  matched: boolean;
}

export interface Finding {
  rule: Rule;
  fired: boolean;
  checks: ConditionCheck[];
}

export type StepKind = "check" | "release_action" | "other";

export interface Draft {
  stance: "go_ahead" | "proceed_with_care" | "pause" | "stop";
  answer: string;
  steps: { text: string; kind: StepKind; satisfies: string[] }[];
  questions: string[];
  rules_addressed: string[];
  citations: string[];
}

export interface Violation {
  check: string;
  detail: string;
}

export interface TraceStep {
  name: string;
  status: "ok" | "fail" | "warn" | "skip";
  ms: number;
  detail: string;
  data?: unknown;
}

export interface ReconEvent {
  id: string;
  at: string;
  tool: "recon_ask" | "recon_check";
  label?: string;
  user?: string;
  input: AskInput;
  context: {
    now: string;
    weekday: Weekday;
    effective_weekday: Weekday;
    person?: string;
    tenure_days?: number;
    oncall?: string;
    service?: string;
    service_tier?: number;
  };
  intent: Intent;
  verdict: Verdict;
  findings: { rule_id: string; title: string; severity: Severity; fired: boolean; source: string; checks: ConditionCheck[] }[];
  sources: { id: string; title: string }[];
  draft: Draft;
  response_markdown: string;
  assistant_instructions: string;
  provider: string;
  attempts: number;
  fallback_used: boolean;
  trace: TraceStep[];
}
