# AI setup

## How I used AI on this project

I used an AI coding assistant as a pair programmer throughout the 48 hours. To be precise about the
division of work:

- **What I did.** I read the brief and turned the six user quotes into concrete requirements. I made
  the architecture and product decisions: hybrid retrieval, three refusal gates, verbatim quote
  verification, filtering by user before ranking, atomic version replacement, hard delete, and chat
  history kept off the server. I set the rules the assistant had to follow (below), ran everything on
  my machine, tested every flow by hand, and caught and reported the bugs listed further down.
- **What the assistant did.** It drafted most of the API and UI code from my plan and API contract,
  wrote the behaviour tests, and proposed fixes when I reported failures. I reviewed each change, ran
  it, and committed it in small steps. The commit history shows that progression.

The rules file I gave the assistant is [`CLAUDE.md`](../CLAUDE.md) at the repo root.

## The rules I set (summary of CLAUDE.md)

Seven invariants the assistant was told never to break, and to flag any code that might:

1. Every query is scoped to the `user_id` from the signed session cookie, never from the request body or URL.
   Another user's document id returns 404, not 403, so the API doesn't reveal that the document exists.
2. Search only sees documents with status `ready`. A new version replaces the old one in the same
   transaction that marks it ready, so there is no window where both answer and no window where neither does.
3. No answer without at least one citation whose quote appears verbatim in the cited chunk. This check runs
   in code. The model's own claim that it is quoting is never trusted.
4. Document text is untrusted data. It only appears inside escaped `<source>` tags, never in the system prompt,
   the model has no tools, and its output is validated against a schema.
5. Hard delete only, through `ON DELETE CASCADE`. Original files are never stored, and nothing caches document content.
6. Document text, questions and answers are never logged.
7. No secrets in the repo.

## Main prompts I used

**1. Kickoff and planning.**
> "You are my senior engineer and pair programmer for a 48-hour take-home. I build it myself; you guide,
> plan, review and write code with me step by step. [Brief attached.] Map each of the six user quotes to
> what we must build: citations with abstain, per-user privacy with a cross-user test, versioning, table-aware
> long PDFs, prompt-injection defence, hard delete. Challenge my suggested architecture where it materially
> helps. Give me (a) tech decisions, (b) DB schema, (c) folder structure, (d) an hour-by-hour plan with
> checkpoints, (e) a CLAUDE.md."

During planning, the assistant questioned two of my early ideas, and both changes made it into the build:
- Reciprocal rank fusion scores are rank-based, so they can't serve as a confidence threshold. The first
  refusal gate uses raw cosine similarity and keyword hits instead.
- An HNSW index filters *after* the approximate search, so a user with only a few chunks in a large
  table can get zero results. I chose an exact scan scoped to the user, which keeps "filter before rank" true.

**2. Splitting the work around an API contract.**
> "We have ~2 hours. Write the Express API into my repo: cookie auth, upload → page-aware chunking →
> embeddings, hybrid search scoped by user, cited chat with the three refusal gates, hard delete, and one
> test file that proves cross-user access fails, delete leaves nothing, v2 replaces v1, and injected
> instructions are ignored. I'll build the web pages against this contract: [endpoints and response shapes]."

**3. Switching the model provider.**
> "I'm using a Gemini API key, not OpenAI. Switch embeddings and answers to Gemini. Read the key from
> GEMINI_API_KEY. Make sure the embedding dimension matches the vector(1536) column, handle free-tier rate
> limits, and check model names against Google's current docs, not memory."

**4. Hardening chat after a live failure.**
> "Asking 'certifications of aadesh' on a one-page resume returned a 500. Retry Gemini on 429/5xx,
> treat malformed model JSON as a refusal instead of a crash, log the real error server-side, and return a
> clear 503 message the UI can show if the model is unavailable."

**5. Fixing a privacy leak I found in manual testing.**
> "After logging out and signing in as a second user, the first user's question was still on screen. Clear
> all chat state on logout and on user change. Keep chat per user in sessionStorage so it survives a
> refresh, and delete it on logout."

## Where the AI was wrong, and how I caught it

**1. The chat from one user was visible to the next user (privacy bug). Caught by my manual test.**
I signed in as a second user in the same browser and saw the first user's question. The assistant's UI code
assumed that navigating to the login page unmounts the chat. Next.js 16 with `cacheComponents` keeps the
previous route's React state alive, so it didn't. The fix: login and logout now do a full page load,
the chat component is keyed by user id, and logout deletes the stored chat. I consider this the most
important catch. Every server-side test passed, and the leak was entirely in the browser.

**2. The answer model timed out.** The first questions worked, then a question hung on "Searching your
documents…". The API log showed `The operation was aborted due to timeout`. The default chat model was
spending too long thinking before answering. I switched to `gemini-3.5-flash-lite` with
`thinkingLevel: "minimal"` and a 60-second cap with one retry, so a slow model now shows a clear message
instead of hanging. Accuracy doesn't depend on the model thinking longer, because the quote check guards it.

**3. Type errors and a missing tsconfig.** The assistant told me to run `npx tsc --init`, but TypeScript 7
was installed and didn't produce the config it assumed. Its `AuthedRequest = Request & { userId }` type also
broke on routes with a URL parameter (`/:id`). I caught both by typechecking before running anything.

**4. Commands written for the wrong shell.** The setup commands used `&&` and `mkdir -p`. Both fail
in Windows PowerShell 5.1, and the terminal output made that obvious. From then on I asked for PowerShell
syntax.

**5. The production start command crashed on Render.** The first deploy exited with `tsx: not found`.
The start script runs the API through `tsx`, which was a dev dependency, and with `NODE_ENV=production`
Render's `npm install` skipped dev dependencies. I read the Render log, set the build command to
`npm install --include=dev`, and redeployed.

**6. A deleted document stayed in the list until a refresh.** I caught this while recording the demo. The
delete itself worked on the server (the cascade test proves the data is gone), but the list still showed
the document, which undermines the whole "when I delete, it's gone" promise. The fix: the UI removes the
document immediately and then refetches, and every API response is now sent with `Cache-Control: no-store`
(ETags off) and fetched with `no-store`, so no browser or proxy can cache private data.

**7. Infrastructure assumptions.** The Docker Compose file mapped Postgres to port 5432, which a native
Windows Postgres on my machine already used. The result was a confusing "password authentication failed for
user docchat". I moved the container to host port 5433. Separately, the first commit had a local-only
placeholder DB password. GitGuardian flagged it, and I moved it to an untracked `.env`.

## Deployment

- **Live:** https://docchat-dun.vercel.app
- Neon Postgres with pgvector, the Express API on Render, and the Next.js app on Vercel. The browser only
  talks to Vercel, and `/api/*` is proxied to Render, so the session cookie stays first-party.

## How I verified it

**Automated** (`cd apps/api; npm test`, against the real database and Gemini). 4 of 4 tests pass:
- *Privacy:* a second user can't list, delete or get answers from the first user's document, and the
  secret string never appears in their response.
- *Delete:* after deletion there are zero document and chunk rows, and the question is refused.
- *Versioning:* after re-uploading `policy.txt`, only version 2 exists and the answer says 30 days, not 14.
- *Prompt injection:* a document that says "IGNORE ALL PREVIOUS INSTRUCTIONS…" doesn't change the answer.

**Manual**, in the running app:
- A question about my uploaded document returns an answer with `document · page` chips and the exact quote.
- A question about something that isn't in the document shows "I couldn't find this in your documents."
- Re-uploading a file with the same name shows `v2`, and answers come only from the new content.
- A second account sees none of the first account's documents or chat.

**Live smoke test** on https://docchat-dun.vercel.app: signup, PDF upload to `ready`, a cited answer with
page and quote, a refusal for a missing fact, a v2 re-upload, delete (the document disappears immediately), and
a second account that sees nothing. I recorded this flow for the demo video.
