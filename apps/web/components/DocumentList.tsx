"use client";

import { useRef, useState } from "react";
import { api, type Doc } from "@/lib/api";

const badge: Record<Doc["status"], string> = {
  processing: "bg-amber-100 text-amber-800",
  ready: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
};

export function DocumentList({
  docs,
  onChange,
  onRemoved,
}: {
  docs: Doc[];
  onChange: () => void;
  onRemoved: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files)) {
        const form = new FormData();
        form.append("file", file);
        await api("/documents", { method: "POST", body: form });
      }
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(doc: Doc) {
    if (!window.confirm(`Delete "${doc.title}" permanently? This removes the file text and all its search data.`)) return;
    try {
      await api(`/documents/${doc.id}`, { method: "DELETE" });
      onRemoved(doc.id); // drop it from the list immediately
      onChange(); // then refetch to confirm
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <label
        className="flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-zinc-300 p-5 text-center text-sm text-zinc-600 hover:border-zinc-500"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          upload(e.dataTransfer.files);
        }}
      >
        <span className="font-medium text-zinc-900">{uploading ? "Uploading…" : "Upload documents"}</span>
        <span>PDF, TXT or MD, up to 15 MB. Same file name = new version.</span>
        <input
          ref={input}
          type="file"
          multiple
          accept=".pdf,.txt,.md"
          className="hidden"
          disabled={uploading}
          onChange={(e) => upload(e.target.files)}
        />
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {docs.length === 0 ? (
        <p className="text-sm text-zinc-500">No documents yet.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {docs.map((d) => (
            <li key={d.id} className="rounded-md border border-zinc-200 p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="break-all font-medium text-zinc-900">{d.title}</span>
                <button onClick={() => remove(d)} className="shrink-0 text-xs text-zinc-500 hover:text-red-600">
                  Delete
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <span className={`rounded px-1.5 py-0.5 ${badge[d.status]}`}>{d.status}</span>
                <span>v{d.version}</span>
                {d.pageCount != null && <span>{d.pageCount} pages</span>}
              </div>
              {d.error && <p className="mt-1 text-xs text-red-600">{d.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
