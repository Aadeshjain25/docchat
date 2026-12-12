"use client";

import { useEffect, useState } from "react";
import { api, type ChatAnswer } from "@/lib/api";

type Turn = { question: string; answer?: ChatAnswer; error?: string };

export const chatStorageKey = (userId: string) => `docchat:chat:${userId}`;

function loadTurns(userId: string): Turn[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(chatStorageKey(userId)) ?? "[]") as Turn[];
    // A question that was in flight when the page reloaded will never get its answer.
    return saved.map((t) => (t.answer || t.error ? t : { ...t, error: "Interrupted by a page reload. Please ask again." }));
  } catch {
    return [];
  }
}

export function ChatPanel({ userId, hasReadyDocs }: { userId: string; hasReadyDocs: boolean }) {
  // History is client-only by design: kept in this tab's sessionStorage, per user, and never stored on the server.
  const [turns, setTurns] = useState<Turn[]>(() => (typeof window === "undefined" ? [] : loadTurns(userId)));
  useEffect(() => {
    sessionStorage.setItem(chatStorageKey(userId), JSON.stringify(turns));
  }, [userId, turns]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    setQuestion("");
    setBusy(true);
    setTurns((t) => [...t, { question: q }]);
    let result: Partial<Turn>;
    try {
      result = { answer: await api<ChatAnswer>("/chat", { method: "POST", body: JSON.stringify({ question: q }) }) };
    } catch (err) {
      result = { error: err instanceof Error ? err.message : "Something went wrong" };
    }
    setTurns((t) => t.map((turn, i) => (i === t.length - 1 ? { ...turn, ...result } : turn)));
    setBusy(false);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto p-6">
        {turns.length === 0 && (
          <p className="text-sm text-zinc-500">
            {hasReadyDocs
              ? "Ask a question about your documents. Every answer cites the document and page it came from."
              : "Upload a document to start asking questions."}
          </p>
        )}
        {turns.map((t, i) => (
          <div key={i} className="space-y-3">
            <div className="ml-auto w-fit max-w-[80%] rounded-lg bg-zinc-900 px-4 py-2 text-sm text-white">{t.question}</div>
            {t.error && <div className="text-sm text-red-600">{t.error}</div>}
            {!t.answer && !t.error && <div className="text-sm text-zinc-500">Searching your documents…</div>}
            {t.answer && <AnswerCard answer={t.answer} />}
          </div>
        ))}
      </div>
      <form onSubmit={ask} className="flex gap-2 border-t border-zinc-200 p-4">
        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder={hasReadyDocs ? "Ask about your documents…" : "Upload a document first"}
          disabled={!hasReadyDocs || busy}
          className="flex-1 rounded-md border border-zinc-300 px-3 py-2 text-sm outline-none focus:border-zinc-600 disabled:bg-zinc-100"
        />
        <button
          disabled={!hasReadyDocs || busy || !question.trim()}
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
        >
          Ask
        </button>
      </form>
    </div>
  );
}

function AnswerCard({ answer }: { answer: ChatAnswer }) {
  if (!answer.answered) {
    return (
      <div className="max-w-[80%] rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p className="font-medium">{answer.answer}</p>
        <p className="mt-1 text-xs">
          The app only answers when it finds supporting text in your current documents, so it does not guess.
        </p>
      </div>
    );
  }
  return (
    <div className="max-w-[80%] space-y-3 rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm">
      <p className="whitespace-pre-wrap text-zinc-900">{answer.answer}</p>
      <div className="space-y-2">
        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">Sources</p>
        {answer.citations.map((c, i) => (
          <details key={i} className="rounded-md bg-zinc-50 px-3 py-2">
            <summary className="cursor-pointer text-xs font-medium text-zinc-700">
              {c.title} · p.{c.page}
            </summary>
            <blockquote className="mt-2 border-l-2 border-zinc-300 pl-3 text-xs italic text-zinc-600">“{c.quote}”</blockquote>
          </details>
        ))}
      </div>
    </div>
  );
}
