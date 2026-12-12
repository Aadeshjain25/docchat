export type User = { id: string; email: string };
export type DocStatus = "processing" | "ready" | "failed";
export type Doc = {
  id: string;
  title: string;
  version: number;
  status: DocStatus;
  error: string | null;
  pageCount: number | null;
  chunkCount: number | null;
};
export type Citation = { title: string; page: number; quote: string };
export type ChatAnswer = { answered: boolean; answer: string; citations: Citation[] };

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store", // private data: never serve a cached list or answer
    headers: isForm ? init.headers : { "content-type": "application/json", ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`);
  return data as T;
}
