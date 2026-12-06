CREATE TABLE public.market_research (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  question text NOT NULL,
  queries text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
  report jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE UNIQUE INDEX market_research_one_running ON public.market_research(owner_id) WHERE status = 'running';
CREATE INDEX market_research_owner_idx ON public.market_research(owner_id, created_at DESC);

CREATE TABLE public.research_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  research_id uuid NOT NULL REFERENCES public.market_research(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL,
  position integer NOT NULL,
  url text NOT NULL,
  title text,
  published_at timestamptz,
  accessed_at timestamptz NOT NULL DEFAULT now(),
  excerpt text NOT NULL DEFAULT ''
);
CREATE INDEX research_sources_research_idx ON public.research_sources(research_id);

CREATE TABLE public.api_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  research_id uuid REFERENCES public.market_research(id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider IN ('exa','ai_gateway')),
  kind text NOT NULL,
  queries integer NOT NULL DEFAULT 0,
  cost_usd numeric(10,5) NOT NULL DEFAULT 0,
  cost_eur numeric(10,5) NOT NULL DEFAULT 0,
  tokens integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved','ok','failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_usage_owner_idx ON public.api_usage(owner_id, created_at DESC);
CREATE INDEX api_usage_provider_idx ON public.api_usage(provider, created_at DESC);

GRANT SELECT ON public.market_research, public.research_sources, public.api_usage TO authenticated;
GRANT ALL ON public.market_research, public.research_sources, public.api_usage TO service_role;

ALTER TABLE public.market_research ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.research_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_usage ENABLE ROW LEVEL SECURITY;

CREATE POLICY owner_select ON public.market_research FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY owner_select ON public.research_sources FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY owner_select ON public.api_usage FOR SELECT TO authenticated USING (owner_id = auth.uid());

-- Atomically reserve quota: one running research per owner, 30 queries/day per owner,
-- global monthly Exa cap in EUR. Reservation counts at its worst-case cost.
CREATE OR REPLACE FUNCTION public.start_market_research(
  p_owner uuid, p_business uuid, p_question text, p_queries text[],
  p_reserve_eur numeric, p_daily_limit integer, p_monthly_cap_eur numeric
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_day integer; v_month numeric; v_id uuid; v_n integer := coalesce(array_length(p_queries,1),0);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('exa_budget'));
  UPDATE market_research SET status='failed', error='Interrotta', completed_at=now()
    WHERE owner_id=p_owner AND status='running' AND created_at < now() - interval '5 minutes';
  UPDATE api_usage SET status='failed' WHERE owner_id=p_owner AND status='reserved' AND created_at < now() - interval '5 minutes';
  IF EXISTS (SELECT 1 FROM market_research WHERE owner_id=p_owner AND status='running') THEN
    RETURN jsonb_build_object('ok',false,'code','running');
  END IF;
  IF EXISTS (SELECT 1 FROM market_research WHERE owner_id=p_owner AND lower(question)=lower(p_question) AND created_at > now() - interval '60 seconds') THEN
    RETURN jsonb_build_object('ok',false,'code','duplicate');
  END IF;
  SELECT coalesce(sum(queries),0) INTO v_day FROM api_usage
    WHERE owner_id=p_owner AND provider='exa' AND status IN ('reserved','ok') AND created_at >= date_trunc('day', now());
  IF v_day + v_n > p_daily_limit THEN
    RETURN jsonb_build_object('ok',false,'code','daily_limit','used',v_day);
  END IF;
  SELECT coalesce(sum(cost_eur),0) INTO v_month FROM api_usage
    WHERE provider='exa' AND status IN ('reserved','ok','failed') AND created_at >= date_trunc('month', now());
  IF v_month + p_reserve_eur > p_monthly_cap_eur THEN
    RETURN jsonb_build_object('ok',false,'code','monthly_cap','spent',v_month);
  END IF;
  INSERT INTO market_research(owner_id,business_id,question,queries) VALUES (p_owner,p_business,p_question,p_queries) RETURNING id INTO v_id;
  INSERT INTO api_usage(owner_id,research_id,provider,kind,queries,cost_eur,status)
    VALUES (p_owner,v_id,'exa','search',v_n,p_reserve_eur,'reserved');
  RETURN jsonb_build_object('ok',true,'id',v_id);
END $$;
REVOKE EXECUTE ON FUNCTION public.start_market_research(uuid,uuid,text,text[],numeric,integer,numeric) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_market_research(uuid,uuid,text,text[],numeric,integer,numeric) TO service_role;