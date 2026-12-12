"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, type Doc, type User } from "@/lib/api";
import { DocumentList } from "@/components/DocumentList";
import { ChatPanel, chatStorageKey } from "@/components/ChatPanel";

export default function Home() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);

  const loadDocs = useCallback(async () => {
    try {
      const { documents } = await api<{ documents: Doc[] }>("/documents");
      setDocs(documents);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) router.replace("/login");
    }
  }, [router]);

  useEffect(() => {
    api<{ user: User }>("/auth/me")
      .then(({ user }) => {
        setUser(user);
        loadDocs();
      })
      .catch(() => router.replace("/login"));
  }, [router, loadDocs]);

  // Poll while anything is still processing.
  const processing = docs.some((d) => d.status === "processing");
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(loadDocs, 2000);
    return () => clearInterval(t);
  }, [processing, loadDocs]);

  async function logout() {
    await api("/auth/logout", { method: "POST" }).catch(() => {});
    if (user) sessionStorage.removeItem(chatStorageKey(user.id));
    // Full page load, not client navigation: guarantees no previous user's state survives in memory.
    window.location.replace("/login");
  }

  if (!user) return <div className="p-8 text-sm text-zinc-500">Loading…</div>;

  return (
    <div className="flex h-screen flex-col bg-white text-zinc-900">
      <header className="flex items-center justify-between border-b border-zinc-200 px-6 py-3">
        <h1 className="font-semibold">DocChat</h1>
        <div className="flex items-center gap-4 text-sm text-zinc-600">
          <span>{user.email}</span>
          <button onClick={logout} className="hover:text-zinc-900">
            Log out
          </button>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-80 shrink-0 overflow-y-auto border-r border-zinc-200 p-4">
          <DocumentList docs={docs} onChange={loadDocs} onRemoved={(id) => setDocs((d) => d.filter((x) => x.id !== id))} />
        </aside>
        <main className="min-w-0 flex-1">
          <ChatPanel key={user.id} userId={user.id} hasReadyDocs={docs.some((d) => d.status === "ready")} />
        </main>
      </div>
    </div>
  );
}
