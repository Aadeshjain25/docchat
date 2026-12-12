# DocChat: chat with your documents

Sign up, upload your PDFs, text or markdown files, and ask questions in plain language. Every answer
cites the document and page it came from, with the exact quote. If the documents don't support an
answer, DocChat says **"I couldn't find this in your documents."** instead of guessing.

I built this from scratch for the ViralLens take-home: Next.js + Tailwind frontend, Express + TypeScript backend,
Postgres + pgvector, Google Gemini for embeddings and answers. No RAG framework (no LangChain or LlamaIndex): the
chunking, retrieval, abstain logic and citation checks are all in `apps/api/src`.

**Live demo:** https://docchat-dun.vercel.app
(Free tier: the first request after the app has been idle can take about 50 seconds while the API wakes up.)

## Run it locally

Requirements: Node 20+, Docker Desktop, a Gemini API key (https://aistudio.google.com/apikey).

```powershell
# 1. Database (Postgres 16 + pgvector), exposed on port 5433 so it doesn't clash with a local Postgres
copy .env.example .env            # set POSTGRES_PASSWORD
docker compose up -d

# 2. API on :4000
cd apps/api
copy .env.example .env            # set DATABASE_URL (same password), JWT_SECRET, GEMINI_API_KEY
npm install
npm run dev

# 3. Web on :3000 (new terminal)
cd apps/web
npm install
npm run dev
```

Open http://localhost:3000. The API creates its tables on startup.

Tests (needs the DB and a Gemini key): `cd apps/api; npm test`

## How it is deployed

- **Database:** Neon Postgres (pgvector). The API creates the extension and tables on startup.
- **API:** Render web service, root directory `apps/api`, build `npm install --include=dev`, start `npm start`.
  Env vars: `DATABASE_URL` (Neon, `sslmode=require`), `JWT_SECRET`, `GEMINI_API_KEY`, `CHAT_MODEL=gemini-3.5-flash-lite`, `NODE_ENV=production` (makes the session cookie `secure`).
- **Web:** Vercel, root directory `apps/web`, env var `API_URL` = the Render URL. The browser only talks to Vercel;
  `/api/*` is proxied to Render, so the session cookie stays first-party.

## How it works

```
Browser ──> Next.js (apps/web) ── /api/* rewrite ──> Express (apps/api) ──> Postgres + pgvector
                                                           │
                                                           └──> Gemini (gemini-embedding-001 @ 1536 dims, gemini-3.5-flash-lite, minimal thinking)

Upload:  file (memory only) → pdf-parse per page → page-aware chunker → embeddings
         → chunks(user_id, page, content, embedding, tsvector) → status = ready
         → older versions with the same file name are hard-deleted in the same transaction

Ask:     question → hybrid search over THIS user's READY chunks
           ├─ vector: exact cosine distance (top 30)
           └─ keyword: Postgres full-text OR-query (top 30)
         → reciprocal rank fusion → top 8
         → Gate 1: weak evidence (low similarity and no keyword hit) → refuse, no LLM call
         → LLM with sources in <source> tags, JSON schema output {answerable, answer, citations[]}
         → Gate 2: model says not answerable → refuse
         → Gate 3: keep only citations whose quote is verbatim in the cited chunk; none left → refuse
```

## How each user concern is handled

| What users said | What I built |
|---|---|
| "A wrong answer is worse than no answer… show where it came from" | Three refusal gates (above). Every answer shows `document · page` and the exact quote. Quotes are checked against the stored chunk text in code; the model's word is not trusted. |
| "My documents are private" | Every query filters by the `user_id` from the signed session cookie, never from the request. Search filters by user **before** ranking. Another user's document id returns 404. Chat is not stored on the server. Test: `privacy.test.ts` "another user cannot list, delete, or retrieve my documents". |
| "Newer versions… no answers from the old one" | Uploading a file with the same name creates version n+1. Search only uses `ready` documents, and when v2 becomes ready, v1 and its chunks are deleted in the same transaction. If v2 fails, v1 keeps answering. Test: "a new version replaces the old one in answers". |
| "Long PDFs full of tables" | Text is extracted page by page, so every chunk has an exact page number. The chunker never splits a line or crosses a page, and when a table continues into a new chunk it repeats the table's header row so the rows keep their meaning. Processing is asynchronous with a `processing → ready / failed` status in the UI. |
| "Written by other people" (prompt injection) | Document text is data: it only appears inside escaped `<source>` tags, the system prompt says to ignore instructions in sources, the model has no tools, the output must match a JSON schema, and every quote is verified. Test: "instructions inside a document are ignored". |
| "When I delete something, it's gone" | Hard delete: the document row, chunks and embeddings go in one statement (`ON DELETE CASCADE`). The original file is never stored (it's parsed in memory). No caches. Test: "deleting a document removes it and its chunks completely". |

## Decisions and trade-offs

The principle behind every decision: for someone who acts on these answers, a confident wrong answer is the worst possible outcome. So the system is built to prove each answer or decline to give one.


- **Refusing beats guessing.** This costs some answerable questions (false refusals) in exchange for never showing an unsupported answer. The similarity threshold is configurable (`MIN_SIMILARITY`).
- **Exact vector search, no HNSW index.** An approximate index filters *after* the nearest-neighbour scan, so a user with few documents in a big table can get zero results. An exact scan over one user's chunks is fast at this scale and keeps "filter by user first" true.
- **Full-text search uses an OR of keywords.** `websearch_to_tsquery` ANDs every word, so a natural question rarely matches.
- **Reciprocal rank fusion isn't used as a confidence score.** RRF is rank-based, so the refusal gate uses the raw cosine similarity and keyword hits instead.
- **The original file is not kept.** Less to leak and less to delete. The trade-off: users can't re-download originals and the app can't re-process without a re-upload.
- **Chat history isn't stored on the server (client-only by design).** It lives in the browser tab's sessionStorage, keyed by user, survives a refresh, and is wiped on logout. Nothing derived from a deleted document can linger in old answers. The trade-off: each question is answered on its own (no follow-ups like "what about the second one?").
- **Same-origin API via a Next.js rewrite.** The session cookie is first-party (httpOnly, SameSite=Lax), so it works in browsers that block third-party cookies.
- **Background processing runs in the API process.** Simple, but a crash mid-processing marks the document `failed` on restart and the user has to upload again.

## What I chose not to build (and why)

- **Postgres row-level security.** App-level scoping plus a cross-user test was the priority in 48 hours. RLS is the next defence-in-depth step (needs a separate non-owner DB role).
- **A formal eval set.** Four behaviour tests cover privacy, delete, versioning and injection. A 15-question eval on table-heavy PDFs is the next step to tune `MIN_SIMILARITY`.
- **OCR for scanned PDFs.** Files with no text layer fail with a clear message.
- **DOCX, spreadsheets, multi-turn chat, streaming answers.** Streaming conflicts with verifying citations before showing the answer.
- **Rate limiting and per-user cost caps** beyond a 15 MB file limit and 25 documents per user.

## Biggest risks

1. **Third-party processing.** Document text is sent to Google's Gemini API for embeddings and answers. On the free tier, Google may use inputs to improve its products, so a real launch needs a paid tier (or a self-hosted model) for private documents.
2. **Table extraction quality.** PDF text extraction loses layout on complex tables (merged cells, multi-line cells, rotated pages). Answers can then be refused, or less often be subtly wrong while still quoting real text.
3. **A quote can be real but the answer still wrong.** Verification proves the quote exists, not that the model reasoned correctly from it. Showing the quote next to the answer is the mitigation.
4. **Version matching by file name.** A renamed new version is treated as a separate document, so both answer. An explicit "upload new version" action would fix this.
5. **Backups.** Hard delete removes data from the live database, but database backups or snapshots (e.g. a managed provider's point-in-time restore) keep it until they expire.
6. **Concurrent re-uploads.** Two uploads of the same file name at the same moment can get the same version number (there is no unique constraint on name + version yet), so neither replaces the other and both can answer.
7. **Account enumeration and brute force.** Signup says "an account with this email already exists", which reveals registered emails, and login has no rate limiting yet.
8. **Abuse and cost.** Open sign-up spends the Gemini quota; free-tier rate limits also slow ingestion of long PDFs (the API backs off and retries on 429). It needs rate limits and quotas before a public launch.

## Repo notes

- No secrets are committed: see `.env.example` and `apps/api/.env.example`. The very first commit contained a local-only placeholder DB password (`docchat:docchat`) for the Docker database. It was never a real credential and was moved to `.env` in the next commit.
- AI setup, prompts and the place the AI was wrong: [docs/ai-setup.md](docs/ai-setup.md).
