# CLAUDE.md

DocChat: users sign up, upload documents (PDF, TXT, MD) and ask questions. Answers come only from the user's
current documents, with document + page citations and verified quotes, or the app refuses.

## Stack
- `apps/api`: Express 5, TypeScript (run with tsx), zod, `pg`, Postgres 16 + pgvector, Gemini REST API via fetch (`src/llm.ts`), pdf-parse.
- `apps/web`: Next.js App Router + Tailwind. The browser calls the API only through the `/api/*` rewrite.

## Commands
- `docker compose up -d` starts the DB. `cd apps/api; npm run dev` starts the API. `cd apps/web; npm run dev` starts the web app.
- `cd apps/api; npm test` runs the behaviour tests (real DB + Gemini). `npm run typecheck` before every commit.

## Invariants (never break; flag any code that might)
1. Every query on documents/chunks filters by the session `user_id`. Never read a user id from the body or params. Another user's id returns 404.
2. Search uses only `status = 'ready'` documents. A new version replaces older ones in the same transaction it becomes ready.
3. Never return an answer without at least one citation whose quote is a verbatim (normalised) substring of the cited chunk. Don't weaken this to pass a test.
4. Document text is untrusted data: only inside escaped `<source>` tags, never in the system prompt; the model has no tools; output is validated with zod.
5. Hard delete only (`ON DELETE CASCADE`). No soft delete, no caches of document content, originals are never stored.
6. Never log document text, questions or answers. Log ids and error messages only.
7. No secrets in the repo; only `.env.example` files.

## Working style
- Small vertical slices. Before coding, a ≤10-line plan. After coding: what to test by hand + a conventional commit message.
- Say when unsure about a library API and check its types in node_modules instead of guessing.
- No LangChain/LlamaIndex; ask before adding a dependency.
- Remind me to log main prompts and any AI mistakes in `docs/ai-setup.md`.
