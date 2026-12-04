import type { ZodType } from "zod";

export interface StructuredRequest<T> {
  /** Tool / schema name the model must fill in. */
  name: string;
  description: string;
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  zod: ZodType<T>;
  /** What the offline (scripted) provider returns. Real providers ignore it. */
  offline: () => T | null;
}

/**
 * The only thing Recon asks of a model: fill in a schema. Recon never takes free text
 * from the model and shows it to a person without parsing and checking it first.
 */
export interface LLM {
  name: string;
  structured<T>(req: StructuredRequest<T>): Promise<T>;
}

export async function createLLM(): Promise<LLM> {
  const choice = process.env.RECON_LLM ?? (process.env.ANTHROPIC_API_KEY ? "anthropic" : "scripted");
  switch (choice) {
    case "anthropic": return (await import("./anthropic.js")).anthropicLLM();
    case "claude-cli": return (await import("./claudeCli.js")).claudeCliLLM();
    case "scripted": return (await import("./scripted.js")).scriptedLLM();
    case "scripted-drift": return (await import("./scripted.js")).scriptedLLM({ drift: true });
    default: throw new Error(`Unknown RECON_LLM "${choice}"`);
  }
}

/** Pull the first JSON object out of a text reply (for providers without tool calling). */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("model reply contained no JSON object");
  return JSON.parse(text.slice(start, end + 1));
}
