-- Per-organization external file storage (S3-compatible: AWS S3, Cloudflare
-- R2, MinIO, Backblaze B2...). The secret key is stored encrypted (AES-GCM,
-- key from the STORAGE_SECRET_KEY Worker secret). The table has RLS enabled
-- and NO policies/grants for app users: only server functions (service role)
-- read or write it, so credentials never reach the browser.
CREATE TABLE public.organization_storage (
  organization_id UUID NOT NULL PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  endpoint TEXT,
  region TEXT NOT NULL DEFAULT 'us-east-1',
  bucket TEXT NOT NULL,
  access_key_id TEXT NOT NULL,
  secret_enc TEXT NOT NULL,
  path_prefix TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.organization_storage ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.organization_storage TO service_role;

-- Which backend holds each shipment document, so switching providers later
-- never orphans files uploaded earlier.
ALTER TABLE public.case_documents
  ADD COLUMN storage TEXT NOT NULL DEFAULT 'supabase' CHECK (storage IN ('supabase', 's3'));
