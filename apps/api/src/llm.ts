import { env } from "./env";

// Google Gemini via its REST API (plain fetch, no SDK).
const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const EMBEDDING_DIMS = 1536; // must match vector(1536) in db.ts

async function gemini<T>(path: string, body: unknown, attempt = 0): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
    body: JSON.stringify(body),
  });
  // Free-tier rate limits: back off and retry a few times.
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    return gemini<T>(path, body, attempt + 1);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Gemini ${path.split(":").pop()} failed: ${res.status} ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

export async function embed(texts: string[], taskType: TaskType = "RETRIEVAL_DOCUMENT"): Promise<number[][]> {
  const model = `models/${env.EMBEDDING_MODEL}`;
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 50) {
    const r = await gemini<{ embeddings: { values: number[] }[] }>(`${model}:batchEmbedContents`, {
      requests: texts.slice(i, i + 50).map((text) => ({
        model,
        content: { parts: [{ text }] },
        taskType,
        outputDimensionality: EMBEDDING_DIMS,
      })),
    });
    out.push(...r.embeddings.map((e) => e.values));
  }
  return out;
}

export const toPgVector = (v: number[]) => `[${v.join(",")}]`;

/** Ask the chat model for a JSON response. The caller validates it with zod. */
export async function completeJson(system: string, user: string) {
  const r = await gemini<{ candidates?: { content?: { parts?: { text?: string }[] } }[] }>(
    `models/${env.CHAT_MODEL}:generateContent`,
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { responseMimeType: "application/json" },
    },
  );
  return r.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}
