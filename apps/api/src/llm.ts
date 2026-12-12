import { env } from "./env";

// Google Gemini via its REST API (plain fetch, no SDK).
const BASE = "https://generativelanguage.googleapis.com/v1beta";
export const EMBEDDING_DIMS = 1536; // must match vector(1536) in db.ts

/** Gemini was unreachable, rate-limited after retries, or returned an error. Shown to users as a 503. */
export class GeminiError extends Error {}

type CallOpts = { timeoutMs: number; maxRetries: number };
const EMBED_OPTS: CallOpts = { timeoutMs: 30_000, maxRetries: 3 };
const GENERATE_OPTS: CallOpts = { timeoutMs: 60_000, maxRetries: 1 };

async function gemini<T>(path: string, body: unknown, opts: CallOpts, attempt = 0): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(opts.timeoutMs), // fail to a 503 instead of hanging
    });
  } catch (e) {
    if (attempt < Math.min(1, opts.maxRetries)) return gemini<T>(path, body, opts, attempt + 1);
    throw new GeminiError(`Gemini network error: ${e instanceof Error ? e.message : e}`);
  }
  // Free-tier rate limits: back off and retry a few times.
  if ((res.status === 429 || res.status >= 500) && attempt < opts.maxRetries) {
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
    return gemini<T>(path, body, opts, attempt + 1);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GeminiError(`Gemini ${path.split(":").pop()} failed: ${res.status} ${text.slice(0, 300)}`);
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
    }, EMBED_OPTS);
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
      generationConfig: {
        responseMimeType: "application/json",
        // Least thinking the model allows: retrieval QA needs speed, and the quote check guards accuracy.
        ...(env.THINKING_LEVEL ? { thinkingConfig: { thinkingLevel: env.THINKING_LEVEL } } : {}),
      },
    },
    GENERATE_OPTS,
  );
  return r.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
}
