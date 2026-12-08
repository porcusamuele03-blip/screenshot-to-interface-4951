import { AI_LIMITS } from "./registry";
import type { RawModel } from "./runner.server";

/**
 * The only place that knows which AI provider answers. The agent engine depends on
 * RawModel alone, so moving off Lovable means setting AI_PROVIDER=openai-compatible
 * with AI_BASE_URL, AI_API_KEY and AI_MODEL — no engine change. See docs/SELF_HOSTING.md.
 */
export async function createRawModel(): Promise<RawModel> {
  if (process.env["AI_PROVIDER"] === "openai-compatible") return openAiCompatible;
  const { defaultModelCall } = await import("@/features/business/research.server");
  return defaultModelCall;
}

const openAiCompatible: RawModel = async (req) => {
  const base = process.env["AI_BASE_URL"];
  const key = process.env["AI_API_KEY"];
  const model = process.env["AI_MODEL"];
  if (!base || !key || !model)
    throw new Error(
      "AI provider not configured: AI_BASE_URL, AI_API_KEY and AI_MODEL are required.",
    );
  const res = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      max_tokens: AI_LIMITS.maxOutputTokens,
      messages: [
        { role: "system", content: req.instructions },
        { role: "user", content: req.input },
      ],
      response_format: {
        type: "json_schema",
        json_schema: { name: req.name, schema: req.schema, strict: true },
      },
    }),
    ...(req.signal ? { signal: req.signal } : {}),
  });
  if (!res.ok) throw new Error(`AI provider answered ${res.status}`);
  const body = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
  };
  return {
    text: body.choices?.[0]?.message?.content ?? "",
    tokens: body.usage?.total_tokens ?? 0,
    inputTokens: body.usage?.prompt_tokens ?? 0,
    outputTokens: body.usage?.completion_tokens ?? 0,
  };
};
