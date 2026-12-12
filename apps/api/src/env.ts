import { z } from "zod";

try {
  process.loadEnvFile(".env");
} catch {
  // no .env file: rely on real environment variables
}

const schema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  OPENAI_API_KEY: z.string().min(1),
  CHAT_MODEL: z.string().default("gpt-4o-mini"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.string().default("development"),
  // Below this cosine similarity, with no keyword hit, we refuse without calling the LLM.
  MIN_SIMILARITY: z.coerce.number().default(0.25),
});

export const env = schema.parse(process.env);
