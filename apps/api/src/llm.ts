import OpenAI from "openai";
import { env } from "./env";

const client = new OpenAI({ apiKey: env.OPENAI_API_KEY });

export async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 96) {
    const r = await client.embeddings.create({ model: env.EMBEDDING_MODEL, input: texts.slice(i, i + 96) });
    out.push(...r.data.map((d) => d.embedding));
  }
  return out;
}

export const toPgVector = (v: number[]) => `[${v.join(",")}]`;

/** Chat completion constrained to a JSON schema. Returns the raw JSON string. */
export async function completeJson(system: string, user: string, schema: Record<string, unknown>) {
  const r = await client.chat.completions.create({
    model: env.CHAT_MODEL,
    temperature: 0,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
  });
  return r.choices[0]?.message?.content ?? "";
}
