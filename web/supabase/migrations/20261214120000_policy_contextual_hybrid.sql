-- Contextual RAG and hybrid search for the pilot policy knowledge base.
--
-- policy_chunks.context: a short, model-written description of where a chunk sits in the policy
-- and what it covers (scripts/embed-policy.ts). It is embedded with the chunk and searched by
-- keyword, but never returned: search results keep their existing fields.
--
-- match_policy_chunks_hybrid: vector search (pgvector, cosine) and keyword search (Postgres full
-- text over title, context and content) fused with reciprocal rank fusion (k = 60). Keyword terms
-- are OR-ed so a long question still matches; a query with no English terms (e.g. Bangla) simply
-- gets vector results. match_policy_chunks is unchanged, so older deployments keep working.
--
-- Additive only: existing rows, columns and functions are not modified.

alter table public.policy_chunks add column context text;
-- Provider and model that wrote the context, e.g. "groq:openai/gpt-oss-120b".
alter table public.policy_chunks add column context_model text;

alter table public.policy_chunks add column fts tsvector generated always as (
  setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
  setweight(to_tsvector('english', coalesce(context, '')), 'B') ||
  setweight(to_tsvector('english', coalesce(content, '')), 'C')
) stored;

create index policy_chunks_fts_idx on public.policy_chunks using gin (fts);

create function public.match_policy_chunks_hybrid(
  query_text text,
  query_embedding extensions.vector(768),
  match_count integer default 4
)
returns table (
  id bigint,
  source text,
  title text,
  content text,
  similarity double precision,
  vector_rank integer,
  keyword_rank integer,
  score double precision
)
language sql
stable
set search_path = public, extensions
as $$
  with params as (
    select
      greatest(coalesce(match_count, 4), 1) as wanted,
      greatest(coalesce(match_count, 4), 1) * 5 as pool,
      case when q.terms = '' then null else q.terms::tsquery end as tsq
    from (
      select replace(plainto_tsquery('english', coalesce(query_text, ''))::text, ' & ', ' | ') as terms
    ) q
  ),
  vector_hits as (
    select c.id, row_number() over (order by c.embedding <=> query_embedding, c.id) as r
    from policy_chunks c
    where c.embedding is not null
    order by c.embedding <=> query_embedding, c.id
    limit (select pool from params)
  ),
  keyword_hits as (
    select c.id, row_number() over (order by ts_rank_cd(c.fts, p.tsq) desc, c.id) as r
    from policy_chunks c
    cross join params p
    where p.tsq is not null and c.fts @@ p.tsq
    order by ts_rank_cd(c.fts, p.tsq) desc, c.id
    limit (select pool from params)
  ),
  fused as (
    select
      coalesce(v.id, k.id) as id,
      v.r as vr,
      k.r as kr,
      coalesce(1.0 / (60 + v.r), 0) + coalesce(1.0 / (60 + k.r), 0) as score
    from vector_hits v
    full join keyword_hits k on k.id = v.id
  )
  select
    c.id,
    c.source,
    c.title,
    c.content,
    coalesce(1 - (c.embedding <=> query_embedding), 0)::double precision as similarity,
    f.vr::integer as vector_rank,
    f.kr::integer as keyword_rank,
    f.score::double precision as score
  from fused f
  join policy_chunks c on c.id = f.id
  order by f.score desc, f.vr nulls last, c.id
  limit (select wanted from params);
$$;

revoke execute on function public.match_policy_chunks_hybrid(text, extensions.vector, integer) from public, anon, authenticated;
grant execute on function public.match_policy_chunks_hybrid(text, extensions.vector, integer) to service_role;
