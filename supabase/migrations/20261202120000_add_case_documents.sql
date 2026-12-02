-- Documents attached to a shipment case (description + file). Files live in
-- the private "case-documents" bucket under "<organization_id>/<case_id>/...";
-- access is limited to members of the owning organization.
CREATE TABLE public.case_documents (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  case_id UUID NOT NULL REFERENCES public.operations_cases(id) ON DELETE CASCADE,
  description TEXT NOT NULL DEFAULT '',
  file_path TEXT NOT NULL,
  file_name TEXT NOT NULL,
  file_size BIGINT,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, DELETE ON public.case_documents TO authenticated;
GRANT ALL ON public.case_documents TO service_role;

ALTER TABLE public.case_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Members can view org case documents" ON public.case_documents
  FOR SELECT TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()));
CREATE POLICY "Members can add org case documents" ON public.case_documents
  FOR INSERT TO authenticated
  WITH CHECK (organization_id = public.get_user_org(auth.uid()) AND created_by = auth.uid());
CREATE POLICY "Members can delete org case documents" ON public.case_documents
  FOR DELETE TO authenticated
  USING (organization_id = public.get_user_org(auth.uid()));

CREATE INDEX case_documents_case_idx ON public.case_documents (case_id);

INSERT INTO storage.buckets (id, name, public)
VALUES ('case-documents', 'case-documents', false)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Org members read case document files" ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'case-documents'
    AND (storage.foldername(name))[1] = public.get_user_org(auth.uid())::text
  );
CREATE POLICY "Org members upload case document files" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'case-documents'
    AND (storage.foldername(name))[1] = public.get_user_org(auth.uid())::text
  );
CREATE POLICY "Org members delete case document files" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'case-documents'
    AND (storage.foldername(name))[1] = public.get_user_org(auth.uid())::text
  );
