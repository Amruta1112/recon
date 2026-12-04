import type { Draft, Finding, Verdict, Violation } from "../types.js";
import { STANCE_RANK, STANCE_FOR } from "./draft.js";

/**
 * Post-generation checks. The model's draft is data until it passes all of these.
 * Every check is deterministic, so a failure is explainable and reproducible.
 */
export function verifyDraft(draft: Draft, args: { verdict: Verdict; fired: Finding[]; pageIds: string[]; newJoiner: boolean }): Violation[] {
  const { verdict, fired, pageIds, newJoiner } = args;
  const v: Violation[] = [];

  // 1. Stance must be at least as cautious as the rules engine's verdict.
  if (STANCE_RANK.indexOf(draft.stance) < STANCE_RANK.indexOf(STANCE_FOR[verdict])) {
    v.push({ check: "stance", detail: `stance "${draft.stance}" is less cautious than verdict "${verdict}" requires ("${STANCE_FOR[verdict]}")` });
  }

  // 2. Every fired rule must be addressed.
  for (const f of fired) {
    if (!draft.rules_addressed.includes(f.rule.id)) v.push({ check: "rules_addressed", detail: `${f.rule.id} fired but the draft does not address it` });
  }

  // 3. Grounding: only pages Recon retrieved may be cited, and each fired rule's page must be cited.
  const inline = [...draft.answer.matchAll(/\[\[([a-z0-9-]+)\]\]/g)].map((m) => m[1]);
  for (const id of new Set([...draft.citations, ...inline])) {
    if (!pageIds.includes(id)) v.push({ check: "grounding", detail: `cites "${id}", which is not a page Recon provided` });
  }
  for (const f of fired) {
    if (!draft.citations.includes(f.rule.source) && !inline.includes(f.rule.source)) {
      v.push({ check: "grounding", detail: `does not cite ${f.rule.source}, the page ${f.rule.id} comes from` });
    }
  }

  // 4. Ordering: no release action before every requirement of the fired rules is satisfied.
  const required = fired.flatMap((f) => (f.rule.requires ?? []).map((r) => r.id));
  const satisfied = new Set<string>();
  draft.steps.forEach((s, i) => {
    if (s.kind === "check") s.satisfies.forEach((id) => satisfied.add(id));
    if (s.kind === "release_action") {
      const missing = required.filter((id) => !satisfied.has(id));
      if (missing.length) v.push({ check: "ordering", detail: `step ${i + 1} ("${s.text.slice(0, 60)}") releases before: ${missing.join(", ")}` });
    }
  });
  for (const id of required) {
    if (!draft.steps.some((s) => s.kind === "check" && s.satisfies.includes(id))) v.push({ check: "ordering", detail: `no step satisfies required "${id}"` });
  }

  // 5. Lexical net: phrasings each rule's owners flagged as unsafe advice, anywhere in the prose.
  const prose = [draft.answer, ...draft.steps.map((s) => s.text)].join("\n");
  for (const f of fired) {
    for (const u of f.rule.unsafe_advice ?? []) {
      const m = prose.match(new RegExp(u.pattern, "i"));
      if (m) v.push({ check: "unsafe_advice", detail: `"${m[0]}" (${f.rule.id}): ${u.reason}` });
    }
  }

  // 6. When a rule holds someone up, they get questions to think with, not just a no.
  if (fired.length && (verdict === "hold" || verdict === "block") && draft.questions.length < (newJoiner ? 2 : 1)) {
    v.push({ check: "coaching", detail: `needs at least ${newJoiner ? 2 : 1} question(s) for the person to think through` });
  }
  return v;
}
