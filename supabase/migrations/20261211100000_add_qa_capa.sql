-- Corrective/preventive actions (CAPA) opened from quality deviations.
CREATE TABLE public.qa_capa (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  case_id UUID REFERENCES public.operations_cases(id) ON DELETE SET NULL,
  quote_id UUID REFERENCES public.quotes(id) ON DELETE SET NULL,
  check_id UUID REFERENCES public.qa_checks(id) ON DELETE SET NULL,
  stage TEXT,
  item_label TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_name TEXT NOT NULL DEFAULT '',
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT NOT NULL DEFAULT '',
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);
CREATE INDEX qa_capa_org_idx ON public.qa_capa (organization_id, status, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.qa_capa TO authenticated;
GRANT ALL ON public.qa_capa TO service_role;
ALTER TABLE public.qa_capa ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members manage org capa" ON public.qa_capa FOR ALL TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()))
  WITH CHECK (organization_id = public.get_user_org(auth.uid()));
