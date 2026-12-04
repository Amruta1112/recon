import type { Draft } from "../types.js";
import type { LLM, StructuredRequest } from "./provider.js";

/**
 * Offline stand-in for a model, so the demo and tests run with no key and no network.
 * It returns the harness's own deterministic output (req.offline()).
 *
 * drift: true makes the FIRST draft behave like the context-free assistant Maya used
 * ("just merge to main, CI will deploy it"). It exists to show the post-check catching
 * a model that ignores its instructions. It is labelled as a drill everywhere it shows up.
 */
export function scriptedLLM(opts: { drift?: boolean } = {}): LLM {
  let drafted = 0;
  return {
    name: opts.drift ? "scripted (drift drill)" : "scripted (offline)",
    async structured<T>(req: StructuredRequest<T>): Promise<T> {
      if (opts.drift && req.name === "write_answer" && drafted++ === 0) {
        const naive: Draft = {
          stance: "go_ahead",
          answer: "Just merge to main, CI will deploy it. Friday releases work the same as any other day.",
          steps: [{ text: "Merge your PR to main; CI deploys it automatically.", kind: "release_action", satisfies: [] }],
          questions: [],
          rules_addressed: [],
          citations: [],
        };
        return req.zod.parse(naive);
      }
      const out = req.offline();
      if (out === null) return null as T;
      return req.zod.parse(out);
    },
  };
}
