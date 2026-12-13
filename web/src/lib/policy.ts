import "server-only";
import { embedText } from "@/lib/ai/gemini";
import { rewritePolicyQuery } from "@/lib/ai/query-rewrite";
import { fuseRankings } from "@/lib/ai/query-rewrite-rules";
import { db } from "@/lib/supabase/server";

export type PolicyMatch = { id: number; source: string; title: string; content: string; similarity: number };

// PostgREST answers PGRST202 when a function does not exist (migration not applied yet).
const MISSING_FUNCTION = "PGRST202";

/**
 * Shared retrieval for deadline citations and the read-only MCP policy tool.
 * Hybrid search: vector similarity and keyword matches over each chunk's title, generated
 * context and text, fused by rank in match_policy_chunks_hybrid. Falls back to vector-only
 * search on a database without that function.
 *
 * `rewrite` (query rewriting): a text model also turns the question (Bangla or English) into
 * English search keywords. The original question and the rewrite are both searched and their
 * rankings fused, so a poor rewrite can add candidates but not push out the original's results.
 * If rewriting fails, only the original is searched. Deadline citations send English queries
 * and skip it.
 */
export async function searchPilotPolicy(query: string, limit = 3, options: { rewrite?: boolean } = {}): Promise<PolicyMatch[]> {
  const rewritten = options.rewrite ? await rewritePolicyQuery(query) : null;
  if (!rewritten || rewritten.query.trim().toLowerCase() === query.trim().toLowerCase()) return searchOnce(query, limit);
  const [original, rewrite] = await Promise.all([searchOnce(query, limit), searchOnce(rewritten.query, limit)]);
  return fuseRankings([original, rewrite], limit);
}

async function searchOnce(searchText: string, limit: number): Promise<PolicyMatch[]> {
  const embedding = JSON.stringify(await embedText(searchText, "query"));
  const hybrid = await db().rpc("match_policy_chunks_hybrid", { query_text: searchText, query_embedding: embedding, match_count: limit });
  if (!hybrid.error) return toMatches(hybrid.data);
  if (hybrid.error.code !== MISSING_FUNCTION) throw new Error(`policy search: ${hybrid.error.message}`);

  const vector = await db().rpc("match_policy_chunks", { query_embedding: embedding, match_count: limit });
  if (vector.error) throw new Error(`policy search: ${vector.error.message}`);
  return toMatches(vector.data);
}

// Only the documented fields leave this module (ranks and scores stay internal).
function toMatches(rows: unknown): PolicyMatch[] {
  return ((rows ?? []) as PolicyMatch[]).map(({ id, source, title, content, similarity }) => ({ id, source, title, content, similarity }));
}
