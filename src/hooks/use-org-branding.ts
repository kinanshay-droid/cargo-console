import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyOrganization } from "@/lib/admin.functions";
import { supabase } from "@/integrations/supabase/client";

/**
 * The signed-in user's organization name and logo URL, for customer-facing
 * documents (quotes, reports) that must carry the issuing organization's
 * identity rather than the platform's.
 */
export function useOrgBranding(): { name: string; logoUrl: string | null } {
  const getOrgFn = useServerFn(getMyOrganization);
  const { data } = useQuery({
    queryKey: ["my-organization"],
    queryFn: () => getOrgFn(),
    staleTime: 5 * 60 * 1000,
  });
  const logoUrl = data?.logoPath
    ? supabase.storage.from("org-logos").getPublicUrl(data.logoPath).data.publicUrl
    : null;
  return { name: data?.name ?? "", logoUrl };
}
