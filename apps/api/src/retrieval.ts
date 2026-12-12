import { pool } from "./db";
import { embed, toPgVector } from "./llm";

export type Hit = { id: string; title: string; page: number; content: string; sim: number | null; ftsRank: number | null };

const STOPWORDS = new Set(
  "a an and are as at be by can do does for from has have how i in is it its me my of on or that the this to was what when where which who why will with you your".split(" "),
);

/** OR-query of keywords. websearch_to_tsquery ANDs every word, so full questions rarely match. */
export function keywordQuery(q: string) {
  const words = q.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return [...new Set(words.filter((w) => w.length > 1 && !STOPWORDS.has(w)))].join(" | ");
}

/**
 * Hybrid search over ONE user's READY documents. The user filter is applied before ranking,
 * and only ready documents count, so a version still processing is never used.
 * Vector + full-text results are merged with reciprocal rank fusion (k = 60).
 */
export async function search(userId: string, question: string, limit = 8): Promise<Hit[]> {
  const [qvec] = await embed([question], "RETRIEVAL_QUERY");
  const kw = keywordQuery(question);
  const r = await pool.query(
    `WITH scope AS (
       SELECT c.id, c.page, c.content, c.embedding, c.tsv, d.title
       FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.user_id = $1 AND d.user_id = $1 AND d.status = 'ready'
     ),
     vec AS (
       SELECT id, 1 - (embedding <=> $2::vector) AS sim,
              row_number() OVER (ORDER BY embedding <=> $2::vector) AS r
       FROM scope ORDER BY embedding <=> $2::vector LIMIT 30
     ),
     fts AS (
       SELECT id, ts_rank_cd(tsv, q) AS rank, row_number() OVER (ORDER BY ts_rank_cd(tsv, q) DESC) AS r
       FROM scope, to_tsquery('english', $3) q
       WHERE $3 <> '' AND tsv @@ q ORDER BY rank DESC LIMIT 30
     )
     SELECT s.id, s.title, s.page, s.content, vec.sim, fts.rank AS "ftsRank",
            coalesce(1.0 / (60 + vec.r), 0) + coalesce(1.0 / (60 + fts.r), 0) AS rrf
     FROM vec FULL OUTER JOIN fts USING (id) JOIN scope s USING (id)
     ORDER BY rrf DESC LIMIT $4`,
    [userId, toPgVector(qvec), kw, limit],
  );
  return r.rows.map((x) => ({ ...x, sim: x.sim === null ? null : Number(x.sim), ftsRank: x.ftsRank === null ? null : Number(x.ftsRank) }));
}
