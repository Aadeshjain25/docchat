# AI setup

## Tools
- Claude as a pair programmer for planning, code generation and review. The repo rules live in `CLAUDE.md`-style instructions summarised below.
- I wrote the brief interpretation, made the product decisions, ran everything locally and tested by hand.

## Rules I gave the AI (CLAUDE.md summary)
- TypeScript everywhere; Express API, Next.js + Tailwind web.
- Invariants it must never break: every query scoped by the session `user_id`; answers only from current
  (ready) versions; never return an answer without a verified verbatim quote; document text is untrusted data;
  hard delete with no leftovers; never log document text or questions; no secrets in the repo.
- No LangChain or LlamaIndex. Ask before adding dependencies.
- Work in small vertical slices, and after each slice give me a manual test plan and a commit message.

## Main prompts
TODO (Aadesh): paste your 3–5 main prompts here, for example:
1. The kickoff prompt (role, brief, the 6 user quotes mapped to requirements, "give me (a)–(e) first").
2. The prompt to split work and write the API.
3. …

## Where the AI was wrong, and how I caught it

**1. Type error and a missing tsconfig.** The AI told me to run `npx tsc --init`, but the project had
TypeScript 7 installed, and its `tsc --init` didn't produce the tsconfig the AI assumed. The AI then wrote
an `AuthedRequest = Request & { userId }` type that broke on routes with params (`/:id`), because Express's
`Request` generic didn't overlap. **Caught by:** running a typecheck before running the code. Fixed by
writing an explicit tsconfig and widening the request type.

**2. Placeholder credentials flagged as secrets.** The first commit had `docchat:docchat` in
`docker-compose.yml` / `.env.example` and a fixed test password. GitGuardian flagged it on push.
**Caught by:** the GitGuardian alert. Fixed by moving the password to an untracked `.env` (compose fails loudly if
it's missing) and generating random test passwords.

**3. Planning bugs the AI caught in my own plan.** Thresholding on RRF scores (they're rank-based, so not a
confidence measure) and using an HNSW index with a per-user filter (an approximate index can return zero
results for a small user). Both were changed before writing code.

TODO (Aadesh): add any moment during manual testing where an answer or behaviour was wrong.
