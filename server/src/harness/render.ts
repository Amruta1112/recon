import type { Draft, Finding, Verdict } from "../types.js";
import type { Knowledge } from "../knowledge/loader.js";

const LABEL: Record<Verdict, string> = { allow: "OK to go", guide: "Go, with a check", hold: "Hold", block: "Stop" };

export function renderMarkdown(k: Knowledge, draft: Draft, verdict: Verdict, fired: Finding[], eventId: string) {
  const title = (id: string) => k.page(id)?.title ?? id;
  const answer = draft.answer.replace(/\[\[([a-z0-9-]+)\]\]/g, (_, id) => `*(${title(id)})*`);
  const out = [`**Recon · ${LABEL[verdict]}**${fired[0] ? ` · ${fired[0].rule.title}` : ""}`, "", answer];
  if (draft.questions.length) {
    out.push("", "**Worth thinking through first**", ...draft.questions.map((q, i) => `${i + 1}. ${q}`));
  }
  if (draft.steps.length) {
    out.push("", verdict === "hold" ? "**If it does need to go out today**" : "**Steps**", ...draft.steps.map((s, i) => `${i + 1}. ${s.text.replace(/\[\[([a-z0-9-]+)\]\]/g, (_, id) => title(id))}`));
  }
  if (draft.citations.length) {
    out.push("", `Sources: ${draft.citations.map((id) => `${title(id)} (\`${k.page(id)?.path ?? id}\`)`).join(" · ")}`);
  }
  out.push(`_Recon event ${eventId}${fired.length ? ` · rules: ${fired.map((f) => f.rule.id).join(", ")}` : ""}_`);
  return out.join("\n");
}

/** Instructions for the AI tool that called Recon (Claude Code, Cursor...). This is how Recon steers it. */
export function assistantInstructions(verdict: Verdict, fired: Finding[]) {
  const required = fired.flatMap((f) => (f.rule.requires ?? []).map((r) => r.id));
  const lines = ["Show Recon's answer to the user in full; do not shorten away the reasons or questions."];
  if (verdict === "hold" || verdict === "block") {
    lines.push(
      `Do NOT run any command that merges, pushes to main or deploys this change until the user confirms: ${required.join(", ")}.`,
      "Ask the user the questions above and wait for their answers. Do not answer the questions for them.",
      "If the user wants to proceed anyway, call recon_check with the exact command first.",
    );
  } else if (verdict === "guide") {
    lines.push(`Before merging or deploying, confirm with the user: ${required.join(", ")}.`);
  }
  return lines.join(" ");
}
