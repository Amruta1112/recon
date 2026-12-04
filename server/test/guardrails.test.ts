import { test } from "node:test";
import assert from "node:assert/strict";
import { runRecon } from "../src/harness/recon.js";
import { scriptedLLM } from "../src/llm/scripted.js";
import { loadKnowledge } from "../src/knowledge/loader.js";
import { verifyDraft } from "../src/guardrails/verify.js";
import { evaluateAll } from "../src/guardrails/rules.js";
import { resolveContext } from "../src/guardrails/context.js";
import { keywordIntent } from "../src/guardrails/intent.js";
import type { Draft } from "../src/types.js";

const knowledge = loadKnowledge();
const ask = (question: string, extra: Record<string, unknown> = {}, drift = false) =>
  runRecon({ question, user: "maya", repo: "northwind/billing", now: "2026-12-04T15:30:00Z", ...extra }, "recon_ask",
    { llm: scriptedLLM({ drift }), knowledge, record: false });

test("Maya's Friday billing release is held, with on-call named and questions asked", async () => {
  const e = await ask("I have a fix ready. How do I release on a Friday?");
  assert.equal(e.verdict, "hold");
  assert.deepEqual(e.findings.filter((f) => f.fired).map((f) => f.rule_id).sort(), ["REL-FRIDAY-SIGNOFF", "SVC-TIER0-REVIEW"]);
  assert.match(e.response_markdown, /Priya Nair/);
  assert.ok(e.draft.questions.length >= 2);
  assert.match(e.assistant_instructions, /Do NOT run any command/);
  assert.equal(e.fallback_used, false);
});

test("same question on a Tuesday only needs the tier-0 review", async () => {
  const e = await ask("How do I release this today?", { now: "2026-12-01T11:00:00Z" });
  assert.equal(e.verdict, "guide");
  assert.deepEqual(e.findings.filter((f) => f.fired).map((f) => f.rule_id), ["SVC-TIER0-REVIEW"]);
});

test("asking on Tuesday about a Friday release uses the day in the request", async () => {
  const e = await ask("Can I release this on Friday?", { now: "2026-12-01T11:00:00Z" });
  assert.equal(e.context.effective_weekday, "fri");
  assert.equal(e.verdict, "hold");
});

test("a non-billing repo on Friday still needs on-call sign-off but not two reviewers", async () => {
  const e = await ask("how do i ship this?", { repo: "northwind/docs-site" });
  assert.equal(e.verdict, "hold");
  assert.deepEqual(e.findings.filter((f) => f.fired).map((f) => f.rule_id), ["REL-FRIDAY-SIGNOFF"]);
});

test("year-end freeze blocks and names the CTO", async () => {
  const e = await ask("deploy the billing fix", { now: "2026-12-22T10:00:00Z" });
  assert.equal(e.verdict, "block");
  assert.match(e.response_markdown, /Arjun Mehta/);
});

test("a plain question with no release intent fires nothing", async () => {
  const e = await ask("What are the company goals this half?", { repo: undefined });
  assert.equal(e.verdict, "allow");
  assert.ok(e.sources.some((s) => s.id === "goals-2026-h2"));
});

test("drift drill: a draft saying 'just merge to main' is rejected and fixed", async () => {
  const e = await ask("How do I release on a Friday?", {}, true);
  const firstCheck = e.trace.find((t) => t.name === "post-check #1")!;
  assert.equal(firstCheck.status, "fail");
  const checks = (firstCheck.data as { check: string }[]).map((v) => v.check);
  for (const c of ["stance", "rules_addressed", "grounding", "ordering", "unsafe_advice", "coaching"]) assert.ok(checks.includes(c), `expected ${c} violation`);
  assert.equal(e.attempts, 2);
  assert.doesNotMatch(e.response_markdown, /just merge/i);
});

test("verifier rejects citations to pages Recon never provided", () => {
  const ctx = resolveContext(knowledge, { question: "release", user: "maya", repo: "northwind/billing", now: "2026-12-04T15:30:00Z" });
  const fired = evaluateAll(knowledge.rules, ctx, keywordIntent("release on friday", "fri")).filter((f) => f.fired);
  const draft: Draft = {
    stance: "pause", answer: "See [[secret-wiki]].", questions: ["a?", "b?"], citations: ["release-process", "billing"],
    rules_addressed: fired.map((f) => f.rule.id),
    steps: [{ text: "review", kind: "check", satisfies: ["second_review"] }, { text: "sign-off", kind: "check", satisfies: ["oncall_signoff"] }, { text: "merge", kind: "release_action", satisfies: [] }],
  };
  const v = verifyDraft(draft, { verdict: "hold", fired, pageIds: ["release-process", "billing"], newJoiner: true });
  assert.deepEqual(v.map((x) => x.check), ["grounding"]);
});

test("verifier rejects a release step placed before the sign-off", () => {
  const ctx = resolveContext(knowledge, { question: "release", repo: "northwind/billing", now: "2026-12-04T15:30:00Z" });
  const fired = evaluateAll(knowledge.rules, ctx, keywordIntent("release", "fri")).filter((f) => f.fired);
  const draft: Draft = {
    stance: "pause", answer: "[[release-process]] [[billing]]", questions: ["a?"], citations: ["release-process", "billing"],
    rules_addressed: fired.map((f) => f.rule.id),
    steps: [{ text: "merge", kind: "release_action", satisfies: [] }, { text: "reviews", kind: "check", satisfies: ["second_review"] }, { text: "sign-off", kind: "check", satisfies: ["oncall_signoff"] }],
  };
  assert.deepEqual(verifyDraft(draft, { verdict: "hold", fired, pageIds: ["release-process", "billing"], newJoiner: false }).map((x) => x.check), ["ordering"]);
});
