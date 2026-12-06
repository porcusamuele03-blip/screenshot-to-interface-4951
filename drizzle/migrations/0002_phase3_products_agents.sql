ALTER TABLE public.market_research ADD COLUMN agent text NOT NULL DEFAULT 'market';
ALTER TABLE public.market_research ADD COLUMN parent_id uuid;
CREATE INDEX market_research_owner_agent_idx ON public.market_research(owner_id, agent, status, created_at DESC);
ALTER TABLE public.api_usage ADD COLUMN model text;
ALTER TABLE public.api_usage ADD COLUMN input_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE public.api_usage ADD COLUMN output_tokens integer NOT NULL DEFAULT 0;
CREATE INDEX api_usage_provider_created_idx ON public.api_usage(provider, created_at);

CREATE TABLE public.suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  research_id uuid REFERENCES public.market_research(id),
  name text NOT NULL,
  url text NOT NULL,
  domain text NOT NULL,
  kind text NOT NULL DEFAULT 'sconosciuto',
  verification text NOT NULL DEFAULT 'non verificato',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, domain)
);
CREATE TABLE public.product_opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  research_id uuid NOT NULL REFERENCES public.market_research(id),
  name text NOT NULL,
  category text NOT NULL DEFAULT '',
  business_model text NOT NULL DEFAULT 'dropshipping',
  facts jsonb NOT NULL DEFAULT '{}'::jsonb,
  economics jsonb NOT NULL DEFAULT '{}'::jsonb,
  potential_score integer NOT NULL DEFAULT 0,
  reliability_score integer NOT NULL DEFAULT 0,
  reliability_class text NOT NULL DEFAULT 'dati insufficienti',
  classification text NOT NULL DEFAULT 'da approfondire',
  blockers text[] NOT NULL DEFAULT '{}',
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  risks text[] NOT NULL DEFAULT '{}',
  alternatives text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'proposta',
  prices_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (research_id, name)
);
CREATE INDEX product_opportunities_owner_idx ON public.product_opportunities(owner_id, created_at DESC);
CREATE TABLE public.opportunity_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  opportunity_id uuid NOT NULL REFERENCES public.product_opportunities(id) ON DELETE CASCADE,
  supplier_id uuid REFERENCES public.suppliers(id),
  kind text NOT NULL DEFAULT 'fornitore',
  facts jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_url text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX opportunity_offers_opp_idx ON public.opportunity_offers(opportunity_id);
CREATE TABLE public.channel_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  opportunity_id uuid NOT NULL REFERENCES public.product_opportunities(id) ON DELETE CASCADE,
  channel text NOT NULL,
  status text NOT NULL,
  reason text NOT NULL DEFAULT '',
  technical_status text NOT NULL DEFAULT 'non disponibile',
  economics jsonb NOT NULL DEFAULT '{}'::jsonb,
  rule_source text,
  rule_checked_at date,
  UNIQUE (opportunity_id, channel)
);

GRANT SELECT ON public.suppliers, public.product_opportunities, public.opportunity_offers, public.channel_assessments TO authenticated;
GRANT ALL ON public.suppliers, public.product_opportunities, public.opportunity_offers, public.channel_assessments TO service_role;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.channel_assessments ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_select ON public.suppliers FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY owner_select ON public.product_opportunities FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY owner_select ON public.opportunity_offers FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY owner_select ON public.channel_assessments FOR SELECT TO authenticated USING (owner_id = auth.uid());

CREATE OR REPLACE FUNCTION public.start_agent_research(p_owner uuid, p_business uuid, p_agent text, p_parent uuid, p_question text, p_queries text[], p_reserve_eur numeric, p_daily_limit integer, p_monthly_cap_eur numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_day integer; v_month numeric; v_id uuid; v_n integer := coalesce(array_length(p_queries,1),0);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('exa_budget'));
  UPDATE market_research SET status='failed', error='Interrotta', completed_at=now()
    WHERE owner_id=p_owner AND status='running' AND created_at < now() - interval '5 minutes';
  UPDATE api_usage SET status='failed' WHERE owner_id=p_owner AND status='reserved' AND created_at < now() - interval '5 minutes';
  IF EXISTS (SELECT 1 FROM market_research WHERE owner_id=p_owner AND status='running' AND (p_parent IS NULL OR parent_id IS DISTINCT FROM p_parent)) THEN
    RETURN jsonb_build_object('ok',false,'code','running');
  END IF;
  IF EXISTS (SELECT 1 FROM market_research WHERE owner_id=p_owner AND agent=p_agent AND lower(question)=lower(p_question) AND created_at > now() - interval '60 seconds') THEN
    RETURN jsonb_build_object('ok',false,'code','duplicate');
  END IF;
  SELECT coalesce(sum(queries),0) INTO v_day FROM api_usage
    WHERE owner_id=p_owner AND provider='exa' AND status IN ('reserved','ok') AND created_at >= date_trunc('day', now());
  IF v_day + v_n > p_daily_limit THEN RETURN jsonb_build_object('ok',false,'code','daily_limit','used',v_day); END IF;
  SELECT coalesce(sum(cost_eur),0) INTO v_month FROM api_usage
    WHERE provider='exa' AND status IN ('reserved','ok','failed') AND created_at >= date_trunc('month', now());
  IF v_month + p_reserve_eur > p_monthly_cap_eur THEN RETURN jsonb_build_object('ok',false,'code','monthly_cap','spent',v_month); END IF;
  INSERT INTO market_research(owner_id,business_id,question,queries,agent,parent_id) VALUES (p_owner,p_business,p_question,p_queries,p_agent,p_parent) RETURNING id INTO v_id;
  INSERT INTO api_usage(owner_id,research_id,provider,kind,queries,cost_eur,status)
    VALUES (p_owner,v_id,'exa','search',v_n,p_reserve_eur,'reserved');
  RETURN jsonb_build_object('ok',true,'id',v_id);
END $$;

CREATE OR REPLACE FUNCTION public.reserve_ai_call(p_owner uuid, p_kind text, p_model text, p_daily integer, p_monthly integer, p_global_monthly integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_day integer; v_month integer; v_global integer; v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ai_budget'));
  SELECT count(*) INTO v_global FROM api_usage WHERE provider='ai_gateway' AND created_at >= date_trunc('month', now());
  IF v_global >= p_global_monthly THEN RETURN jsonb_build_object('ok',false,'code','ai_global'); END IF;
  SELECT count(*) INTO v_month FROM api_usage WHERE owner_id=p_owner AND provider='ai_gateway' AND created_at >= date_trunc('month', now());
  IF v_month >= p_monthly THEN RETURN jsonb_build_object('ok',false,'code','ai_monthly'); END IF;
  SELECT count(*) INTO v_day FROM api_usage WHERE owner_id=p_owner AND provider='ai_gateway' AND created_at >= date_trunc('day', now());
  IF v_day >= p_daily THEN RETURN jsonb_build_object('ok',false,'code','ai_daily'); END IF;
  INSERT INTO api_usage(owner_id,provider,kind,model,status) VALUES (p_owner,'ai_gateway',p_kind,p_model,'reserved') RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok',true,'id',v_id);
END $$;

REVOKE EXECUTE ON FUNCTION public.start_agent_research(uuid,uuid,text,uuid,text,text[],numeric,integer,numeric) FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reserve_ai_call(uuid,text,text,integer,integer,integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_agent_research(uuid,uuid,text,uuid,text,text[],numeric,integer,numeric) TO service_role;
GRANT EXECUTE ON FUNCTION public.reserve_ai_call(uuid,text,text,integer,integer,integer) TO service_role;