import Anthropic from "@anthropic-ai/sdk";
import type { LLM, StructuredRequest } from "./provider.js";

/** Claude via the API. Structured output is forced through a single required tool call. */
export function anthropicLLM(): LLM {
  const client = new Anthropic();
  const model = process.env.RECON_MODEL ?? "claude-sonnet-5-5";
  return {
    name: `anthropic:${model}`,
    async structured<T>(req: StructuredRequest<T>): Promise<T> {
      const res = await client.messages.create({
        model,
        max_tokens: 2000,
        system: req.system,
        messages: [{ role: "user", content: req.prompt }],
        tools: [{ name: req.name, description: req.description, input_schema: req.jsonSchema as Anthropic.Tool.InputSchema }],
        tool_choice: { type: "tool", name: req.name },
      });
      const call = res.content.find((b) => b.type === "tool_use");
      if (!call || call.type !== "tool_use") throw new Error("model did not call the required tool");
      return req.zod.parse(call.input);
    },
  };
}
