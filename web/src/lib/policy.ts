import "server-only";
import { embedText } from "@/lib/ai/gemini";
import { db } from "@/lib/supabase/server";

export type PolicyMatch = { id: number; source: string; title: string; content: string; similarity: number };

// PostgREST answers PGRST202 when a function does not exist (migration not applied yet).
const MISSING_FUNCTION = "PGRST202";

/**
 * Shared retrieval for deadline citations and the read-only MCP policy tool.
 * Hybrid search: vector similarity and keyword matches over each chunk's title, generated
 * context and text, fused by rank in match_policy_chunks_hybrid. Falls back to vector-only
 * search on a database without that function.
 */
export async function searchPilotPolicy(query: string, limit = 3): Promise<PolicyMatch[]> {
  const embedding = JSON.stringify(await embedText(query, "query"));
  const hybrid = await db().rpc("match_policy_chunks_hybrid", { query_text: query, query_embedding: embedding, match_count: limit });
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
