-- Search uses the published generation and takes its scope/version from the same statement.
-- Private helpers are owned by postgres. Only the server calls the named public RPCs.
create function private.chat_snapshot(p_workspace uuid, p_firm uuid, p_document uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'version', w.index_version::text,
    'scope', coalesce((
      select md5(string_agg(d.id::text || ':' || d.status::text || ':' || d.index_generation::text ||
        ':' || d.refreshing::int::text, ',' order by d.id))
      from public.documents d
      where d.firm_id = p_firm and d.workspace_id = p_workspace and (p_document is null or d.id = p_document)
    ), md5('')),
    'ready', count(*) filter (where d.status = 'ready'),
    'processing', count(*) filter (where d.status in ('queued', 'processing') or d.refreshing),
    'failed', count(*) filter (where d.status = 'failed')
  )
  from public.workspaces w
  left join public.documents d on d.firm_id = w.firm_id and d.workspace_id = w.id
    and (p_document is null or d.id = p_document)
  where w.id = p_workspace and w.firm_id = p_firm
    and (p_document is null or d.id is not null)
  group by w.id
$$;

create function private.chat_scope(p_actor uuid, p_workspace uuid, p_document uuid, out firm uuid, out snapshot jsonb)
language plpgsql set search_path = '' as $$
begin
  select a.firm_id into firm from private.require_workspace(p_actor, p_workspace) a;
  snapshot := private.chat_snapshot(p_workspace, firm, p_document);
  if snapshot is null then raise exception 'not_found' using errcode = 'PD404'; end if;
end $$;

-- BM25 term frequency comes from the lexeme positions retained by PostgreSQL's language parser.
-- Rows are ranked individually; synthetic Phase 3 fact chunks are represented by the real fact rows instead.
create function public.chat_retrieve(p_actor uuid, p_workspace uuid, p_document uuid, p_snapshot jsonb,
  p_direct text[], p_expanded text[], p_exact text[], p_roles text[], p_temporal boolean, p_identifiers boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_firm uuid;
  v_snapshot jsonb;
  v_candidates jsonb;
begin
  select s.firm, s.snapshot into v_firm, v_snapshot from private.chat_scope(p_actor, p_workspace, p_document) s;
  if v_snapshot <> p_snapshot then return null; end if;

  with documents as materialized (
    select d.id, d.filename, d.index_generation from public.documents d
    where d.firm_id = v_firm and d.workspace_id = p_workspace and d.status = 'ready'
      and (p_document is null or d.id = p_document)
  ), page_bounds as materialized (
    select p.document_id, p.generation, p.page_no, p.content->'blocks' as blocks
    from documents d join public.document_pages p on p.document_id = d.id and p.generation = d.index_generation
  ), raw as materialized (
    select d.id as document_id, d.filename, c.generation, c.seq, c.page_no, c.kind, c.section,
      split.first_line as line_start, split.last_line as line_end,
      c.kind || ':' || d.id::text || ':' || c.generation::text || ':' || c.seq::text || ':' || split.position::text as id,
      split.body, case when c.kind = 'rows' and cardinality(parts.lines) > 1 then parts.lines[1] end as header,
      case when split.body = c.text then c.search else
        to_tsvector('english', split.body || ' ' || coalesce(c.section, '') ||
          case when c.kind = 'rows' then ' ' || coalesce(parts.lines[1], '') else '' end) end as words,
      null::text as fact_kind, null::text as role, null::text as name, null::text as value, null::jsonb as box, false as review
    from documents d join public.chunks c on c.document_id = d.id and c.generation = d.index_generation
    left join page_bounds p on (p.document_id, p.generation, p.page_no) = (c.document_id, c.generation, c.page_no) and c.kind = 'text'
    cross join lateral (select string_to_array(c.text, E'\n') as lines) parts
    cross join lateral (
      with matched_blocks as materialized (
        select greatest(c.line_start, b."from") as first_line, least(c.line_end, b."to") as last_line
        from jsonb_to_recordset(p.blocks) b(kind text, "from" integer, "to" integer)
        where b.kind in ('text', 'heading', 'title') and c.kind = 'text'
          and c.line_end - c.line_start + 1 = cardinality(parts.lines)
          and b."from" <= c.line_end and b."to" >= c.line_start
      )
      select r.body, r.ordinality::int as position,
        case when c.line_end - c.line_start + 1 = cardinality(parts.lines) - 1
          then c.line_start + r.ordinality::int - 1 else c.line_start end as first_line,
        case when c.line_end - c.line_start + 1 = cardinality(parts.lines) - 1
          then c.line_start + r.ordinality::int - 1 else c.line_end end as last_line
      from unnest(parts.lines[2:]) with ordinality as r(body, ordinality)
      where c.kind = 'rows' and cardinality(parts.lines) > 1
      union all
      select array_to_string(parts.lines[(b.first_line - c.line_start + 1):(b.last_line - c.line_start + 1)], E'\n'),
        b.first_line, b.first_line, b.last_line from matched_blocks b
      where (select sum(last_line - first_line + 1) from matched_blocks) = cardinality(parts.lines)
      union all
      select c.text, 0, c.line_start, c.line_end
      where (c.kind <> 'rows' or cardinality(parts.lines) <= 1)
        and coalesce((select sum(last_line - first_line + 1) from matched_blocks), 0) <> cardinality(parts.lines)
    ) split
    where c.kind <> 'fact' and btrim(split.body) <> ''
    union all
    select d.id, d.filename, f.generation, f.seq, f.page_no, 'fact', null, f.line_no, f.line_no,
      'fact:' || d.id::text || ':' || f.generation::text || ':' || f.seq::text, f.value, null,
      to_tsvector('english', concat_ws(' ', f.role, f.name, f.value, case when f.kind = 'identifier' then 'GSTIN registration' end)),
      f.kind, f.role, f.name, f.value, f.box, f.review
    from documents d join public.facts f on f.document_id = d.id and f.generation = d.index_generation
  ), terms as materialized (
    select lexeme, max(weight) as weight from (
      select unnest(tsvector_to_array(to_tsvector('english', array_to_string(p_direct[1:35], ' ')))) as lexeme, 1.0 as weight
      union all
      select unnest(tsvector_to_array(to_tsvector('english', array_to_string(p_expanded[1:40], ' ')))), 0.36
    ) t group by lexeme
  ), vectors as materialized (
    -- Last PostgreSQL position approximates length including stopwords. No chunks leave the database here.
    select r.id, greatest(1, coalesce((select max(positions[cardinality(positions)]) from unnest(r.words)), 0)) as length
    from raw r
  ), stats as (
    select count(*)::float8 as total, greatest(1, avg(length)::float8) as mean from vectors
  ), matches as materialized (
    select r.id, t.lexeme, t.weight, cardinality(w.positions) as tf,
      count(*) over (partition by t.lexeme) as frequency
    from raw r cross join lateral unnest(r.words) w join terms t on w.lexeme = t.lexeme
  ), scored as (
    select m.id, sum(m.weight * ln(1 + (s.total - m.frequency + 0.5) / (m.frequency + 0.5))
      * (m.tf * 2.2) / (m.tf + 1.2 * (0.25 + 0.75 * v.length / s.mean))) as bm25
    from matches m join vectors v on v.id = m.id cross join stats s group by m.id
  ), exact as (
    select r.id, count(*)::float8 as hits
    from raw r cross join lateral unnest(p_exact[1:12]) term
    where lower(r.body) = term or lower(r.section) = term
      or strpos(' ' || regexp_replace(lower(concat_ws(' ', r.body, r.section)), '[^[:alnum:]./_-]+', ' ', 'g') || ' ', ' ' || term || ' ') > 0
      or strpos(' ' || regexp_replace(lower(concat_ws(' ', r.body, r.section)), '[^[:alnum:]./_-]+|[.](?=[[:space:]]|$)', ' ', 'g') || ' ', ' ' || term || ' ') > 0
    group by r.id
  ), filename_match as (
    select d.id, count(*) filter (where terms.weight = 1) as hits from documents d
    cross join lateral unnest(tsvector_to_array(to_tsvector('english', regexp_replace(d.filename, '[^[:alnum:]]+', ' ', 'g')))) token
    join terms on terms.lexeme = token group by d.id
  ), weighted as (
    select r.*, (coalesce(s.bm25, 0) + 8 * coalesce(e.hits, 0) + least(coalesce(n.hits, 0), 3) * 0.7
      + case when r.fact_kind = 'party' and r.role = any(p_roles[1:4]) then 2.8 else 0 end
      + case when p_temporal and r.kind = 'clause' and r.body ~* '\m[0-9]+[[:space:]-]+((business|working|calendar)[[:space:]]+)?(days?|hours?|weeks?|months?)\M'
          then 2.5 else 0 end
      + case when p_identifiers and r.fact_kind = 'identifier' and r.name is not null
          and length(to_tsvector('english', r.name)) > 0
          and tsvector_to_array(to_tsvector('english', r.name)) <@ array(select lexeme from terms where weight = 1)
          then 4.5 else 0 end) as score
    from raw r left join scored s using (id) left join exact e using (id)
    left join filename_match n on n.id = r.document_id
    where s.id is not null or e.id is not null or (coalesce(n.hits, 0) > 0 and r.fact_kind = 'party' and r.role = any(p_roles[1:4]))
  ), ranked as materialized (
    select r.*, row_number() over (partition by r.document_id, r.page_no order by r.score desc, r.id) as page_rank
    from weighted r
  ), best as materialized (
    select r.*, false as bridge from ranked r
    order by score / (1 + (page_rank - 1) * 0.14) desc, id limit 32
  ), names as materialized (
    select distinct on (lower(coalesce(r.name, r.value))) lower(coalesce(r.name, r.value)) as entity,
      r.document_id, r.role
    from (select * from best order by score desc, id limit 18) r
    where r.fact_kind in ('party', 'identifier') and r.role not in ('counterparty', 'buyer', 'consignee')
    order by lower(coalesce(r.name, r.value)), (r.role = 'manufacturer') desc, r.score desc, r.id
  ), linked as (
    select r.*, 0::float8 as score, 1::bigint as page_rank, true as bridge
    from raw r join names n on n.entity = lower(coalesce(r.name, r.value))
    where r.fact_kind = 'identifier' and (r.role = n.role or (n.role = 'manufacturer' and r.role = 'registrant'))
      and not exists (select 1 from best b where b.id = r.id)
    order by (n.role = 'manufacturer' and r.role = 'registrant') desc, r.document_id <> n.document_id desc, r.id limit 12
  ), all_hits as (
    select * from best union all select * from linked
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'documentId', r.document_id, 'filename', r.filename, 'generation', r.generation,
    'page', r.page_no, 'kind', r.kind, 'section', r.section, 'lineStart', coalesce(src.position, r.line_start),
    'lineEnd', coalesce(src.position, r.line_end), 'box', coalesce(r.box, bbox.box),
    'approx', case when r.box is not null then coalesce(src.approx, p.method = 'vision', false) else coalesce(bbox.approx, false) end,
    'text', left(case when r.kind = 'fact' then coalesce(src.text, '') else r.body end, 1100),
    'context', nullif(left(concat_ws(E'\n', r.header, ctx.text), 480), ''),
    'contextSource', case when ctx.text is not null then jsonb_build_object('page', ctx.page_no,
      'lineStart', ctx.line_start, 'lineEnd', ctx.line_end) end,
    'fact', case when r.kind = 'fact' then jsonb_build_object('kind', r.fact_kind, 'role', r.role,
      'name', r.name, 'value', r.value, 'review', r.review) end,
    'score', r.score, 'bridge', r.bridge
  ) order by r.bridge, r.score / (1 + (r.page_rank - 1) * 0.14) desc, r.id), '[]'::jsonb)
  into v_candidates from all_hits r
  left join public.document_pages p on p.document_id = r.document_id and p.generation = r.generation and p.page_no = r.page_no
  left join lateral (
    select s.item->>'text' as text, s.position::int as position, s.item->>'approx' = 'true' as approx
    from jsonb_array_elements(p.content->'lines') with ordinality as s(item, position)
    where r.kind = 'fact' and (s.position = r.line_start or
      (strpos(lower(s.item->>'text'), lower(r.value)) > 0 and (r.line_start is null or abs(s.position - r.line_start) <= 2)))
    order by (strpos(lower(s.item->>'text'), lower(r.value)) > 0) desc, (s.position = r.line_start) desc, s.position limit 1
  ) src on r.kind = 'fact'
  left join lateral (
    select jsonb_build_array(min(x), min(y), least(1, max(x + w) - min(x)), least(1, max(y + h) - min(y))) as box,
      bool_or(approx) as approx
    from (
      select (l.item->'box'->>0)::float8 as x, (l.item->'box'->>1)::float8 as y,
        (l.item->'box'->>2)::float8 as w, (l.item->'box'->>3)::float8 as h, l.item->>'approx' = 'true' as approx
      from jsonb_array_elements(p.content->'lines') with ordinality as l(item, position)
      where l.position between coalesce(src.position, r.line_start) and coalesce(src.position, r.line_end)
        and jsonb_typeof(l.item->'box') = 'array'
    ) boxes having count(*) > 0
  ) bbox on r.box is null
  left join lateral (
    select c.text, c.page_no, c.line_start, c.line_end from public.chunks c
    where c.document_id = r.document_id and c.generation = r.generation and c.page_no between r.page_no - 1 and r.page_no + 1
      and c.kind <> 'fact' and (
        (r.kind = 'fact' and c.page_no = r.page_no and coalesce(src.position, r.line_start) between c.line_start and c.line_end)
        or (r.kind = 'clause' and r.section is not null and c.section is not null and abs(c.seq - r.seq) between 1 and 2
          and (c.section = r.section or (strpos(r.section, ' › ') > 0
            and regexp_replace(c.section, ' › [^›]+$', '') = regexp_replace(r.section, ' › [^›]+$', '')))))
    order by abs(c.seq - r.seq), c.seq limit 1
  ) ctx on r.kind in ('fact', 'clause');

  return v_candidates;
end $$;

revoke all on function private.chat_snapshot(uuid, uuid, uuid), private.chat_scope(uuid, uuid, uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.chat_retrieve(uuid, uuid, uuid, jsonb, text[], text[], text[], text[], boolean, boolean) from public, anon, authenticated;
grant execute on function public.chat_retrieve(uuid, uuid, uuid, jsonb, text[], text[], text[], text[], boolean, boolean) to service_role;
