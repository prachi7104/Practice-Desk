-- Processing health for one practice, for its owners and admins. Counts and timings only: nothing returned names a
-- document, a person, a client or another practice, and the service-wide model budget is not shown.
--
-- Windows: document counts are as of now; activity is the last 24 hours; model calls "today" follow the provider's
-- day (midnight Pacific), the same day the practice's own limit is counted over.
create function public.practice_metrics(p_actor uuid, p_firm uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_since timestamptz := now() - interval '24 hours'; v_day timestamptz := private.model_day_start();
begin
  perform private.require_manager(p_actor, p_firm);
  return jsonb_build_object(
    'generatedAt', now(),
    'documents', (select jsonb_build_object(
        'queued', count(*) filter (where d.status = 'queued'),
        'processing', count(*) filter (where d.status = 'processing'),
        'ready', count(*) filter (where d.status = 'ready'),
        'failed', count(*) filter (where d.status = 'failed'),
        'waitingToRetry', count(*) filter (where d.status = 'queued' and d.error_code is not null),
        'oldestQueuedSeconds', floor(extract(epoch from now() - min(d.created_at) filter (where d.status = 'queued'))),
        'failedByStage', jsonb_build_object(
          'extraction', count(*) filter (where d.failed_stage = 'extraction'),
          'validation', count(*) filter (where d.failed_stage = 'validation'),
          'indexing', count(*) filter (where d.failed_stage = 'indexing')))
      from public.documents d where d.firm_id = p_firm),
    'last24h', (select jsonb_build_object(
        'readied', count(*) filter (where d.status = 'ready' and d.ready_at >= v_since),
        'failed', count(*) filter (where d.status = 'failed' and d.updated_at >= v_since),
        'neededRetry', count(*) filter (where d.ready_at >= v_since and d.attempts > 1),
        'medianUploadToReadySeconds', round(percentile_cont(0.5) within group (order by extract(epoch from d.ready_at - d.created_at))
          filter (where d.status = 'ready' and d.ready_at >= v_since)),
        'slowestUploadToReadySeconds', round(max(extract(epoch from d.ready_at - d.created_at))
          filter (where d.status = 'ready' and d.ready_at >= v_since)),
        'medianProcessingSeconds', round(percentile_cont(0.5) within group (order by extract(epoch from d.ready_at - d.started_at))
          filter (where d.status = 'ready' and d.ready_at >= v_since and d.started_at is not null)))
      from public.documents d where d.firm_id = p_firm),
    'modelCalls', (select jsonb_build_object(
        'today', count(*) filter (where c.created_at >= v_day),
        'todayLimit', private.limit_of('model_calls_per_firm_per_day', p_firm),
        'last24h', count(*) filter (where c.created_at >= v_since),
        'forDocuments', count(*) filter (where c.created_at >= v_since and c.purpose <> 'chat'),
        'forQuestions', count(*) filter (where c.created_at >= v_since and c.purpose = 'chat'),
        'unsuccessful', count(*) filter (where c.created_at >= v_since and c.outcome is distinct from 'ok' and c.outcome is not null),
        'medianMs', round(percentile_cont(0.5) within group (order by c.ms) filter (where c.created_at >= v_since and c.outcome = 'ok')))
      from private.model_calls c where c.firm_id = p_firm and c.created_at >= least(v_since, v_day)),
    'questions', (select jsonb_build_object(
        'asked', count(*),
        'evidenceReused', count(*) filter (where m.result ->> 'retrieval' = 'reused'),
        'answerReused', count(*) filter (where m.result ->> 'generation' = 'reused'),
        'answeredWithoutModel', count(*) filter (where m.result ->> 'generation' = 'deterministic'),
        'modelAnswers', count(*) filter (where m.result ->> 'generation' = 'fresh'),
        'medianMs', round(percentile_cont(0.5) within group (order by (m.result ->> 'elapsedMs')::numeric)),
        'p90Ms', round(percentile_cont(0.9) within group (order by (m.result ->> 'elapsedMs')::numeric)))
      from private.chat_messages m where m.firm_id = p_firm and m.created_at >= v_since
        and jsonb_typeof(m.result -> 'elapsedMs') = 'number'));
end $$;

revoke all on function public.practice_metrics(uuid, uuid) from public, anon, authenticated;
grant execute on function public.practice_metrics(uuid, uuid) to service_role;
