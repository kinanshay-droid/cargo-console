-- Automatic audit trail: row-level triggers write to public.audit_log on
-- INSERT / UPDATE / DELETE of the main business tables. Writes are done by the
-- trigger (SECURITY DEFINER), so the client-side INSERT policy is removed to
-- keep the log tamper-resistant. Sensitive columns (tokens, secrets, hashes,
-- encrypted keys) are never recorded, long text is truncated, and large JSONB
-- columns (e.g. payload) are summarized as the list of changed top-level keys.
-- An audit failure never blocks the business operation.

CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_j jsonb;
  old_j jsonb;
  base_j jsonb;
  org uuid;
  ent uuid;
  k text;
  v jsonb;
  nv jsonb;
  ov jsonb;
  ch jsonb;
  diff jsonb := '{}'::jsonb;
  scalars jsonb := '{}'::jsonb;
  ref text;
  chg jsonb;
  act text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    old_j := to_jsonb(OLD);
    base_j := old_j;
  ELSIF TG_OP = 'INSERT' THEN
    new_j := to_jsonb(NEW);
    base_j := new_j;
  ELSE
    new_j := to_jsonb(NEW);
    old_j := to_jsonb(OLD);
    base_j := new_j;
  END IF;

  IF TG_TABLE_NAME = 'organizations' THEN
    IF TG_OP = 'DELETE' THEN
      RETURN OLD;
    END IF;
    org := NULLIF(base_j ->> 'id', '')::uuid;
  ELSE
    org := NULLIF(base_j ->> 'organization_id', '')::uuid;
  END IF;
  IF org IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  ent := NULLIF(base_j ->> 'id', '')::uuid;

  FOR k IN SELECT jsonb_object_keys(base_j) LOOP
    IF k IN ('updated_at', 'created_at')
       OR k ~* '(token|secret|hash|password|_enc$|api_key|access_key)' THEN
      CONTINUE;
    END IF;
    nv := new_j -> k;
    ov := old_j -> k;

    IF jsonb_typeof(base_j -> k) IN ('object', 'array') THEN
      -- Large JSONB columns: only on UPDATE, and only which keys changed.
      IF TG_OP = 'UPDATE' AND nv IS DISTINCT FROM ov THEN
        IF jsonb_typeof(nv) = 'object' AND jsonb_typeof(ov) = 'object' THEN
          SELECT jsonb_agg(DISTINCT kk) INTO ch
          FROM (
            SELECT jsonb_object_keys(nv) AS kk
            UNION
            SELECT jsonb_object_keys(ov)
          ) s
          WHERE (nv -> kk) IS DISTINCT FROM (ov -> kk);
          diff := diff || jsonb_build_object(k, jsonb_build_object('changedKeys', COALESCE(ch, '[]'::jsonb)));
        ELSE
          diff := diff || jsonb_build_object(k, jsonb_build_object('changed', true));
        END IF;
        IF TG_TABLE_NAME = 'operations_cases' AND k = 'payload'
           AND (nv -> 'pipelineStatus') IS DISTINCT FROM (ov -> 'pipelineStatus') THEN
          diff := diff || jsonb_build_object(
            'pipelineStatus',
            jsonb_build_object('old', ov -> 'pipelineStatus', 'new', nv -> 'pipelineStatus')
          );
        END IF;
      END IF;
      CONTINUE;
    END IF;

    v := base_j -> k;
    IF jsonb_typeof(v) = 'string' THEN
      v := to_jsonb(left(v #>> '{}', 300));
    END IF;
    scalars := scalars || jsonb_build_object(k, v);

    IF TG_OP = 'UPDATE' AND nv IS DISTINCT FROM ov THEN
      IF jsonb_typeof(nv) = 'string' THEN nv := to_jsonb(left(nv #>> '{}', 300)); END IF;
      IF jsonb_typeof(ov) = 'string' THEN ov := to_jsonb(left(ov #>> '{}', 300)); END IF;
      diff := diff || jsonb_build_object(k, jsonb_build_object('old', ov, 'new', nv));
    END IF;
  END LOOP;

  ref := COALESCE(
    base_j ->> 'case_code', base_j ->> 'quote_code', base_j ->> 'customer_code',
    base_j ->> 'company_name', base_j ->> 'name', base_j ->> 'email'
  );

  IF TG_OP = 'UPDATE' THEN
    IF diff = '{}'::jsonb THEN
      RETURN NEW;
    END IF;
    chg := diff;
    act := 'update';
  ELSIF TG_OP = 'INSERT' THEN
    chg := jsonb_build_object('new', scalars);
    act := 'create';
  ELSE
    chg := jsonb_build_object('old', scalars);
    act := 'delete';
  END IF;
  IF ref IS NOT NULL THEN
    chg := chg || jsonb_build_object('ref', left(ref, 200));
  END IF;

  BEGIN
    INSERT INTO public.audit_log (organization_id, user_id, action, entity_type, entity_id, changes)
    VALUES (org, auth.uid(), act, TG_TABLE_NAME, ent, chg);
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- Attach to the main tables (only those that exist and carry organization_id
-- or are the organizations table itself).
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'customers', 'quotes', 'operations_cases', 'warehouse_items', 'user_roles',
    'profiles', 'custom_roles', 'couriers', 'api_partners', 'case_documents',
    'pricing_rules', 'organizations', 'organization_storage', 'organization_email',
    'qa_templates', 'qa_settings', 'qa_capa'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS audit_row_change ON public.%I', t);
      EXECUTE format(
        'CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE ON public.%I
           FOR EACH ROW EXECUTE FUNCTION public.audit_row_change()', t);
    END IF;
  END LOOP;
END $$;

-- The log is written only by triggers now.
DROP POLICY IF EXISTS "Authenticated users insert audit entries for their org" ON public.audit_log;
REVOKE INSERT ON public.audit_log FROM authenticated;
