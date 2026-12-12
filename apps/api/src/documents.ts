import { Router } from "express";
import multer from "multer";
import { PDFParse } from "pdf-parse";
import { pool, tx } from "./db";
import { requireAuth, type AuthedRequest } from "./auth";
import { AppError } from "./errors";
import { chunkPages, type Page } from "./chunker";
import { embed, toPgVector } from "./llm";

const MAX_DOCS_PER_USER = 25;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

export const documentsRouter = Router();
documentsRouter.use(requireAuth);

documentsRouter.get("/", async (req, res) => {
  const { userId } = req as AuthedRequest;
  const r = await pool.query(
    `SELECT id, title, version, status, error, page_count AS "pageCount", chunk_count AS "chunkCount", created_at AS "createdAt"
     FROM documents WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
  res.json({ documents: r.rows });
});

documentsRouter.post("/", upload.single("file"), async (req, res) => {
  const { userId } = req as AuthedRequest;
  const file = req.file;
  if (!file) throw new AppError(400, "No file uploaded");
  const title = Buffer.from(file.originalname, "latin1").toString("utf8");
  const ext = title.toLowerCase().split(".").pop();
  if (!["pdf", "txt", "md"].includes(ext ?? "")) throw new AppError(400, "Only PDF, TXT and MD files are supported");

  const count = await pool.query(`SELECT count(*)::int AS n FROM documents WHERE user_id = $1`, [userId]);
  if (count.rows[0].n >= MAX_DOCS_PER_USER) throw new AppError(400, `Limit is ${MAX_DOCS_PER_USER} documents`);

  const prev = await pool.query(
    `SELECT coalesce(max(version), 0)::int AS v FROM documents WHERE user_id = $1 AND title = $2`,
    [userId, title],
  );
  const r = await pool.query(
    `INSERT INTO documents (user_id, title, version) VALUES ($1, $2, $3)
     RETURNING id, title, version, status`,
    [userId, title, prev.rows[0].v + 1],
  );
  const doc = r.rows[0];
  res.status(201).json({ document: doc });

  // Process after responding. The buffer lives only in memory; we never store the original file.
  void ingest(userId, doc.id, title, ext!, file.buffer).catch(async (err) => {
    console.error(`ingest failed doc=${doc.id}`, err instanceof Error ? err.message : err);
    const msg = err instanceof AppError ? err.message : "Could not process this file.";
    await pool.query(`UPDATE documents SET status = 'failed', error = $2 WHERE id = $1`, [doc.id, msg]).catch(() => {});
  });
});

documentsRouter.delete("/:id", async (req, res) => {
  const { userId } = req as AuthedRequest;
  // Hard delete. Chunks and embeddings go with it via ON DELETE CASCADE.
  const r = await pool.query(`DELETE FROM documents WHERE id = $1 AND user_id = $2 RETURNING id`, [req.params.id, userId]);
  if (!r.rowCount) throw new AppError(404, "Document not found");
  res.json({ ok: true });
});

async function extract(ext: string, buf: Buffer): Promise<Page[]> {
  if (ext === "pdf") {
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      const result = await parser.getText();
      return result.pages.map((p) => ({ page: p.num, text: p.text }));
    } finally {
      await parser.destroy();
    }
  }
  return [{ page: 1, text: buf.toString("utf8") }];
}

async function ingest(userId: string, docId: string, title: string, ext: string, buf: Buffer) {
  const pages = await extract(ext, buf);
  const chunks = chunkPages(pages);
  if (!chunks.length) {
    throw new AppError(422, "No text found. Scanned PDFs (images only) are not supported yet.");
  }
  const vectors = await embed(chunks.map((c) => `${title}\n${c.content}`));

  await tx(async (c) => {
    // If the user deleted the document while we were processing, stop here.
    const alive = await c.query(`SELECT 1 FROM documents WHERE id = $1 AND user_id = $2 FOR UPDATE`, [docId, userId]);
    if (!alive.rowCount) return;

    for (let i = 0; i < chunks.length; i++) {
      await c.query(
        `INSERT INTO chunks (document_id, user_id, ordinal, page, content, embedding)
         VALUES ($1, $2, $3, $4, $5, $6::vector)`,
        [docId, userId, i, chunks[i].page, chunks[i].content, toPgVector(vectors[i])],
      );
    }
    await c.query(
      `UPDATE documents SET status = 'ready', page_count = $2, chunk_count = $3 WHERE id = $1`,
      [docId, pages.length, chunks.length],
    );
    // Versioning: the new version is ready, so older versions of the same file are hard-deleted
    // in the same transaction. Answers can never come from an old version.
    await c.query(
      `DELETE FROM documents WHERE user_id = $1 AND title = $2 AND id <> $3 AND version < (SELECT version FROM documents WHERE id = $3)`,
      [userId, title, docId],
    );
  });
}
