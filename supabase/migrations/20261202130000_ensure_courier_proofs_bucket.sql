-- The courier app uploads delivery photos/signatures through server
-- functions (service role) into the private "courier-proofs" bucket. No
-- earlier migration created it, so make sure it exists. Safe to re-run.
INSERT INTO storage.buckets (id, name, public)
VALUES ('courier-proofs', 'courier-proofs', false)
ON CONFLICT (id) DO NOTHING;
