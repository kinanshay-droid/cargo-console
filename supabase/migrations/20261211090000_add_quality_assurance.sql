-- Quality assurance: per-organization checklist templates, filled-in checks
-- (one per case/quote and stage), saved insights and a gate setting.

CREATE TABLE public.qa_templates (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, stage)
);

CREATE TABLE public.qa_checks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  case_id UUID REFERENCES public.operations_cases(id) ON DELETE CASCADE,
  quote_id UUID REFERENCES public.quotes(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  completed_at TIMESTAMPTZ,
  completed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  completed_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (case_id IS NOT NULL OR quote_id IS NOT NULL)
);
CREATE UNIQUE INDEX qa_checks_case_stage_idx ON public.qa_checks (case_id, stage) WHERE case_id IS NOT NULL;
CREATE UNIQUE INDEX qa_checks_quote_stage_idx ON public.qa_checks (quote_id, stage) WHERE quote_id IS NOT NULL;
CREATE INDEX qa_checks_org_idx ON public.qa_checks (organization_id, created_at DESC);

CREATE TABLE public.qa_insights (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'ai',
  severity TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.qa_settings (
  organization_id UUID NOT NULL PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enforce_gates BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.qa_templates, public.qa_checks, public.qa_insights, public.qa_settings TO authenticated;
GRANT ALL ON public.qa_templates, public.qa_checks, public.qa_insights, public.qa_settings TO service_role;

ALTER TABLE public.qa_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_insights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.qa_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members read org qa templates" ON public.qa_templates FOR SELECT TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()));
CREATE POLICY "Admins write org qa templates" ON public.qa_templates FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), organization_id))
  WITH CHECK (public.is_org_admin(auth.uid(), organization_id));

CREATE POLICY "Members manage org qa checks" ON public.qa_checks FOR ALL TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()))
  WITH CHECK (organization_id = public.get_user_org(auth.uid()));

CREATE POLICY "Members manage org qa insights" ON public.qa_insights FOR ALL TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()))
  WITH CHECK (organization_id = public.get_user_org(auth.uid()));

CREATE POLICY "Members read org qa settings" ON public.qa_settings FOR SELECT TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()));
CREATE POLICY "Admins write org qa settings" ON public.qa_settings FOR ALL TO authenticated
  USING (public.is_org_admin(auth.uid(), organization_id))
  WITH CHECK (public.is_org_admin(auth.uid(), organization_id));
