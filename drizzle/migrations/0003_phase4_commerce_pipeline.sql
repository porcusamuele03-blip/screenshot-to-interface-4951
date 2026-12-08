CREATE TABLE public.workflows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  opportunity_id uuid REFERENCES public.product_opportunities(id),
  title text NOT NULL,
  status text NOT NULL DEFAULT 'attivo',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX workflows_owner_idx ON public.workflows(owner_id, created_at DESC);
CREATE INDEX workflows_business_idx ON public.workflows(business_id);
CREATE UNIQUE INDEX workflows_active_opportunity_idx ON public.workflows(owner_id, opportunity_id) WHERE status <> 'interrotto';
GRANT SELECT ON public.workflows TO authenticated;
GRANT ALL ON public.workflows TO service_role;
ALTER TABLE public.workflows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own workflows" ON public.workflows FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE TABLE public.agent_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  workflow_id uuid REFERENCES public.workflows(id),
  step text NOT NULL,
  agent text NOT NULL,
  title text NOT NULL,
  priority integer NOT NULL DEFAULT 5,
  depends_on uuid[] NOT NULL DEFAULT '{}',
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'in coda',
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 2,
  dedupe_key text NOT NULL,
  input jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  error text,
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX agent_tasks_queue_idx ON public.agent_tasks(owner_id, status, priority, created_at);
CREATE INDEX agent_tasks_workflow_idx ON public.agent_tasks(workflow_id);
CREATE INDEX agent_tasks_business_idx ON public.agent_tasks(business_id);
CREATE UNIQUE INDEX agent_tasks_dedupe_idx ON public.agent_tasks(owner_id, dedupe_key) WHERE status NOT IN ('annullata', 'non riuscita');
GRANT SELECT ON public.agent_tasks TO authenticated;
GRANT ALL ON public.agent_tasks TO service_role;
ALTER TABLE public.agent_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own agent tasks" ON public.agent_tasks FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE TABLE public.operation_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  task_id uuid REFERENCES public.agent_tasks(id),
  workflow_id uuid REFERENCES public.workflows(id),
  kind text NOT NULL CHECK (kind IN ('acquisto','pubblicazione','prezzo','campagna','comunicazione','rimborso')),
  title text NOT NULL,
  payload jsonb NOT NULL,
  payload_hash text NOT NULL,
  amount numeric,
  status text NOT NULL DEFAULT 'in attesa' CHECK (status IN ('in attesa','approvata','rifiutata','utilizzata')),
  decided_at timestamptz,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, kind, payload_hash)
);
CREATE INDEX operation_approvals_owner_idx ON public.operation_approvals(owner_id, status, created_at DESC);
CREATE INDEX operation_approvals_workflow_idx ON public.operation_approvals(workflow_id);
CREATE INDEX operation_approvals_business_idx ON public.operation_approvals(business_id);
GRANT SELECT ON public.operation_approvals TO authenticated;
GRANT ALL ON public.operation_approvals TO service_role;
ALTER TABLE public.operation_approvals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own operation approvals" ON public.operation_approvals FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE TABLE public.operation_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  kind text NOT NULL,
  ref uuid,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operation_log_owner_idx ON public.operation_log(owner_id, created_at DESC);
GRANT SELECT ON public.operation_log TO authenticated;
GRANT ALL ON public.operation_log TO service_role;
ALTER TABLE public.operation_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own operation log" ON public.operation_log FOR SELECT TO authenticated USING (auth.uid() = owner_id);

-- Atomically claims the next eligible task of one owner; recovers interrupted ones first.
CREATE OR REPLACE FUNCTION public.claim_agent_task(p_owner uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t public.agent_tasks;
BEGIN
  PERFORM 1 FROM public.businesses WHERE owner_id = p_owner FOR UPDATE;
  UPDATE public.agent_tasks
     SET status = CASE WHEN attempts >= max_attempts THEN 'non riuscita' ELSE 'in coda' END,
         error = 'Esecuzione interrotta prima del completamento.',
         locked_at = NULL
   WHERE owner_id = p_owner AND status = 'in corso' AND locked_at < now() - interval '10 minutes';
  IF EXISTS (SELECT 1 FROM public.agent_tasks WHERE owner_id = p_owner AND status = 'in corso') THEN
    RETURN jsonb_build_object('ok', false, 'code', 'busy');
  END IF;
  SELECT * INTO t FROM public.agent_tasks q
   WHERE q.owner_id = p_owner AND q.status = 'in coda' AND q.scheduled_at <= now() AND q.attempts < q.max_attempts
     AND NOT EXISTS (SELECT 1 FROM public.agent_tasks d WHERE d.id = ANY(q.depends_on) AND d.status <> 'completata')
   ORDER BY q.priority, q.created_at
   LIMIT 1
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'empty');
  END IF;
  UPDATE public.agent_tasks SET status = 'in corso', attempts = attempts + 1, locked_at = now(), error = NULL
   WHERE id = t.id RETURNING * INTO t;
  RETURN jsonb_build_object('ok', true, 'task', to_jsonb(t));
END $$;
REVOKE EXECUTE ON FUNCTION public.claim_agent_task(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_agent_task(uuid) TO service_role;

-- An approval authorises exactly one operation, once: same owner, kind and payload hash.
CREATE OR REPLACE FUNCTION public.consume_operation_approval(p_owner uuid, p_id uuid, p_kind text, p_hash text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.operation_approvals SET status = 'utilizzata', used_at = now()
   WHERE id = p_id AND owner_id = p_owner AND kind = p_kind AND payload_hash = p_hash AND status = 'approvata';
  RETURN FOUND;
END $$;
REVOKE EXECUTE ON FUNCTION public.consume_operation_approval(uuid, uuid, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_operation_approval(uuid, uuid, text, text) TO service_role;