import { z } from "zod";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env file: rely on real environment variables
}

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  GEMINI_API_KEY: z.string().min(1, "Set GEMINI_API_KEY in apps/api/.env"),
  CHAT_MODEL: z.string().default("gemini-3.5-flash-lite"),
  // "minimal" for Flash-Lite / 3.6 Flash; use "low" for gemini-3.8-flash (it rejects "minimal"). Empty = model default.
  THINKING_LEVEL: z.enum(["", "minimal", "low", "medium", "high"]).default("minimal"),
  EMBEDDING_MODEL: z.string().default("gemini-embedding-001"),
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.string().default("development"),
  // Below this cosine similarity, with no keyword hit, we refuse without calling the LLM.
  MIN_SIMILARITY: z.coerce.number().default(0.45),
});

export const env = schema.parse(process.env);
