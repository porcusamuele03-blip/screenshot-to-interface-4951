CREATE TABLE public.businesses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 owner_id uuid NOT NULL DEFAULT auth.uid(),
 name text NOT NULL DEFAULT 'La mia azienda',
 state jsonb NOT NULL DEFAULT '{}'::jsonb,
 revision integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_id)
);
GRANT SELECT, INSERT, UPDATE ON public.businesses TO authenticated;
GRANT ALL ON public.businesses TO service_role;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
CREATE POLICY owner_select ON public.businesses FOR SELECT TO authenticated USING (owner_id = auth.uid());
CREATE POLICY owner_insert ON public.businesses FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
CREATE POLICY owner_update ON public.businesses FOR UPDATE TO authenticated USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
CREATE FUNCTION public.touch_business() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$ BEGIN NEW.updated_at = now(); NEW.revision = OLD.revision + 1; RETURN NEW; END $$;
CREATE TRIGGER touch_business BEFORE UPDATE ON public.businesses FOR EACH ROW EXECUTE FUNCTION public.touch_business();
COMMENT ON TABLE public.businesses IS 'Owner-scoped MVP aggregate. State contains versioned domain records for products, suppliers, customers, orders, ledger, budgets, agents, tasks, decisions, approvals, workflows and activity. External execution is not enabled.';