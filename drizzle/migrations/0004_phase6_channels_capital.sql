CREATE TABLE public.channel_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  workflow_id uuid REFERENCES public.workflows(id),
  approval_id uuid NOT NULL REFERENCES public.operation_approvals(id),
  channel text NOT NULL,
  idempotency_key text NOT NULL,
  external_id text,
  url text,
  title text NOT NULL,
  price numeric,
  status text NOT NULL DEFAULT 'in corso' CHECK (status IN ('in corso','pubblicata','da riconciliare','non riuscita')),
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (approval_id),
  UNIQUE (owner_id, idempotency_key)
);
CREATE INDEX channel_listings_owner_idx ON public.channel_listings(owner_id, created_at DESC);
CREATE INDEX channel_listings_business_idx ON public.channel_listings(business_id);
CREATE INDEX channel_listings_workflow_idx ON public.channel_listings(workflow_id);
GRANT SELECT ON public.channel_listings TO authenticated;
GRANT ALL ON public.channel_listings TO service_role;
ALTER TABLE public.channel_listings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own channel listings" ON public.channel_listings FOR SELECT TO authenticated USING (auth.uid() = owner_id);

CREATE TABLE public.channel_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  channel text NOT NULL,
  external_id text NOT NULL,
  reference text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT '',
  total numeric,
  currency text NOT NULL DEFAULT 'EUR',
  placed_at timestamptz,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, channel, external_id)
);
CREATE INDEX channel_orders_owner_idx ON public.channel_orders(owner_id, placed_at DESC);
GRANT SELECT ON public.channel_orders TO authenticated;
GRANT ALL ON public.channel_orders TO service_role;
ALTER TABLE public.channel_orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Owners read own channel orders" ON public.channel_orders FOR SELECT TO authenticated USING (auth.uid() = owner_id);

-- Atomic owner approval: the workspace row is locked, so concurrent approvals cannot commit more than the real liquidity.
CREATE OR REPLACE FUNCTION public.approve_operation(p_owner uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  a public.operation_approvals;
  st jsonb;
  liq numeric;
  bud numeric;
  com numeric;
  avail numeric;
BEGIN
  SELECT state INTO st FROM public.businesses WHERE owner_id = p_owner FOR UPDATE;
  IF st IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'no_workspace'); END IF;
  IF coalesce((st->'settings'->>'stopped')::boolean, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'stopped');
  END IF;
  SELECT * INTO a FROM public.operation_approvals WHERE id = p_id AND owner_id = p_owner FOR UPDATE;
  IF NOT FOUND OR a.status <> 'in attesa' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'decided');
  END IF;
  IF a.kind IN ('acquisto', 'rimborso') THEN
    SELECT coalesce(sum(CASE WHEN e->>'type' IN ('revenue', 'capital') THEN (e->>'amount')::numeric ELSE -(e->>'amount')::numeric END), 0)
      INTO liq FROM jsonb_array_elements(coalesce(st->'ledger', '[]'::jsonb)) e;
    bud := coalesce((st->'settings'->'commerce'->>'budget')::numeric, 0);
    SELECT coalesce(sum(amount), 0) INTO com FROM public.operation_approvals
     WHERE owner_id = p_owner AND status = 'approvata' AND kind IN ('acquisto', 'rimborso');
    avail := greatest(0, least(bud, liq) - com);
    IF coalesce(a.amount, 0) > avail THEN
      RETURN jsonb_build_object('ok', false, 'code', 'insufficient', 'available', avail);
    END IF;
  END IF;
  UPDATE public.operation_approvals SET status = 'approvata', decided_at = now() WHERE id = p_id;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE EXECUTE ON FUNCTION public.approve_operation(uuid, uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_operation(uuid, uuid) TO service_role;