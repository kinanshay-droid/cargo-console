-- Per-organization outgoing email (Resend API). The API key is stored
-- encrypted (same STORAGE_SECRET_KEY scheme as organization_storage). RLS is
-- enabled with no app-user policies: only server functions (service role)
-- read or write it, so the key never reaches the browser.
CREATE TABLE IF NOT EXISTS public.organization_email (
  organization_id UUID NOT NULL PRIMARY KEY REFERENCES public.organizations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT false,
  provider TEXT NOT NULL DEFAULT 'resend',
  api_key_enc TEXT NOT NULL,
  from_email TEXT NOT NULL,
  from_name TEXT NOT NULL DEFAULT '',
  reply_to TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.organization_email ENABLE ROW LEVEL SECURITY;
GRANT ALL ON public.organization_email TO service_role;
NOTIFY pgrst, 'reload schema';
