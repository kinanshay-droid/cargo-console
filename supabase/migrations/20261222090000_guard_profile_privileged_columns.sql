-- SECURITY FIX: the "Users update their own profile" RLS policy allows a
-- signed-in user to update ANY column of their own profiles row from the
-- browser, including is_platform_admin and organization_id. This trigger
-- blocks those changes for end users. Server functions (service role) and the
-- SQL editor have no end-user JWT (auth.uid() IS NULL) and are unaffected.
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.role() = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.is_platform_admin IS TRUE OR NEW.organization_id IS NOT NULL THEN
      RAISE EXCEPTION 'Not allowed to set privileged profile fields';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.is_platform_admin IS DISTINCT FROM OLD.is_platform_admin
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'Not allowed to change organization or platform admin status';
  END IF;

  -- Role assignment and activation stay available to organization admins only.
  IF (NEW.custom_role_id IS DISTINCT FROM OLD.custom_role_id
      OR NEW.is_active IS DISTINCT FROM OLD.is_active)
     AND NOT public.is_org_admin(auth.uid(), OLD.organization_id) THEN
    RAISE EXCEPTION 'Only organization admins can change roles or activation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER guard_profile_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();
