import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";

// Real Supabase-backed replacement for the dead src/lib/api.ts client (a
// leftover from the original Lovable scaffold that called a generic REST API
// which was never built — see dashboard.account/users/roles/organization/
// audit-log.tsx). Everything here talks directly to the real tables created
// in the very first migration (organizations, profiles, user_roles,
// audit_log), the same tables get_user_org()/is_org_admin() already gate
// via RLS everywhere else in the app.

export type OrgUserRole = "admin" | "member";

export type OrgUser = {
  id: string;
  email: string;
  fullName: string;
  isActive: boolean;
  role: OrgUserRole | null;
  customRoleId: string | null;
  customRoleName: string | null;
  createdAt: string;
};

// Custom roles are a second, softer permission layer — see the comment at
// the top of the 20260830090000_add_custom_roles.sql migration. The real
// admin/member split above still governs actual data access; these are
// purely organizational (which sidebar modules a member sees).
export const CUSTOM_ROLE_PERMISSION_KEYS = [
  "commercial",
  "operations",
  "shipments",
  "pickup_distribution",
  "warehouse",
] as const;
export type CustomRolePermissionKey = (typeof CUSTOM_ROLE_PERMISSION_KEYS)[number];
// `admin: true` is not a sidebar module — it makes everyone holding the role an
// organization admin (real admin access, same as the "מנהל" base role), scoped
// to that organization only. See syncAdminForRoleHolders / assignCustomRole.
export type CustomRolePermissions = Partial<Record<CustomRolePermissionKey, boolean>> & {
  admin?: boolean;
};
export type CustomRoleColor =
  "primary" | "accent" | "success" | "warning" | "destructive" | "muted";
const CUSTOM_ROLE_COLORS: CustomRoleColor[] = [
  "primary",
  "accent",
  "success",
  "warning",
  "destructive",
  "muted",
];

export type CustomRole = {
  id: string;
  name: string;
  description: string | null;
  color: CustomRoleColor;
  permissions: CustomRolePermissions;
  createdAt: string;
  updatedAt: string;
};

function normalizeCustomRoleColor(value: string): CustomRoleColor {
  return (CUSTOM_ROLE_COLORS as string[]).includes(value) ? (value as CustomRoleColor) : "primary";
}

function normalizeCustomRolePermissions(value: unknown): CustomRolePermissions {
  if (typeof value !== "object" || value === null) return {};
  const out: CustomRolePermissions = {};
  for (const key of CUSTOM_ROLE_PERMISSION_KEYS) {
    const v = (value as Record<string, unknown>)[key];
    if (v === true) out[key] = true;
  }
  if ((value as Record<string, unknown>).admin === true) out.admin = true;
  return out;
}

function toCustomRole(row: {
  id: string;
  name: string;
  description: string | null;
  color: string;
  permissions: unknown;
  created_at: string;
  updated_at: string;
}): CustomRole {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: normalizeCustomRoleColor(row.color),
    permissions: normalizeCustomRolePermissions(row.permissions),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// Throws a friendly error (instead of an opaque RLS-denied Postgres error)
// if the caller isn't an admin of their own organization. Returns the
// organization id for convenience, since almost every admin action needs it
// right after checking.
async function requireOrgAdmin(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<string> {
  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("organization_id")
    .eq("id", userId)
    .maybeSingle();
  if (profileErr) throw new Error(profileErr.message);
  if (!profile?.organization_id) throw new Error("User has no organization");

  const { data: roles, error: rolesErr } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", profile.organization_id);
  if (rolesErr) throw new Error(rolesErr.message);
  if (!(roles ?? []).some((r) => r.role === "admin")) {
    throw new Error("Admins only");
  }
  return profile.organization_id;
}

async function requireOrgId(supabase: SupabaseClient<Database>, userId: string): Promise<string> {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("organization_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile?.organization_id) throw new Error("User has no organization");
  return profile.organization_id;
}

// Admin-granting custom roles (permissions.admin) drive the real
// user_roles table. user_roles has no write policy for regular users, so
// this runs with the service-role client; every caller has already passed
// requireOrgAdmin for `organizationId`.
async function setOrgUsersAdmin(
  organizationId: string,
  callerId: string,
  userIds: string[],
  makeAdmin: boolean,
): Promise<void> {
  if (userIds.length === 0) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

  if (!makeAdmin) {
    if (userIds.includes(callerId)) {
      throw new Error("אי אפשר להסיר את הרשאת המנהל של עצמך.");
    }
    const { data: admins, error } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("organization_id", organizationId)
      .eq("role", "admin");
    if (error) throw new Error(error.message);
    const remaining = (admins ?? []).filter((a) => !userIds.includes(a.user_id));
    if (remaining.length === 0) {
      throw new Error("חייב להישאר לפחות מנהל אחד בארגון.");
    }
  }

  const role: OrgUserRole = makeAdmin ? "admin" : "member";
  for (const uid of userIds) {
    const { error: delErr } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", uid)
      .eq("organization_id", organizationId);
    if (delErr) throw new Error(delErr.message);
    const { error: insErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: uid, role, organization_id: organizationId });
    if (insErr) throw new Error(insErr.message);
  }
}

function roleGrantsAdmin(permissions: unknown): boolean {
  return normalizeCustomRolePermissions(permissions).admin === true;
}

export const listOrgUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);

    const [{ data: profiles, error: profilesErr }, { data: roles, error: rolesErr }] =
      await Promise.all([
        supabase
          .from("profiles")
          .select("id, email, full_name, is_active, created_at, custom_role_id")
          .eq("organization_id", organizationId)
          .order("created_at", { ascending: true }),
        supabase.from("user_roles").select("user_id, role").eq("organization_id", organizationId),
      ]);
    if (profilesErr) throw new Error(profilesErr.message);
    if (rolesErr) throw new Error(rolesErr.message);

    const customRoleIds = Array.from(
      new Set((profiles ?? []).map((p) => p.custom_role_id).filter((v): v is string => !!v)),
    );
    const customRoleNameById = new Map<string, string>();
    if (customRoleIds.length > 0) {
      const { data: customRoles, error: customRolesErr } = await supabase
        .from("custom_roles")
        .select("id, name")
        .in("id", customRoleIds);
      if (customRolesErr) throw new Error(customRolesErr.message);
      for (const r of customRoles ?? []) customRoleNameById.set(r.id, r.name);
    }

    const roleByUser = new Map<string, OrgUserRole>();
    for (const r of roles ?? []) roleByUser.set(r.user_id, r.role);

    return (profiles ?? []).map<OrgUser>((p) => ({
      id: p.id,
      email: p.email,
      fullName: p.full_name,
      isActive: p.is_active,
      role: roleByUser.get(p.id) ?? null,
      customRoleId: p.custom_role_id,
      customRoleName: p.custom_role_id ? (customRoleNameById.get(p.custom_role_id) ?? null) : null,
      createdAt: p.created_at,
    }));
  });

export const listCustomRoles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgId(supabase, userId);
    const { data, error } = await supabase
      .from("custom_roles")
      .select("id, name, description, color, permissions, created_at, updated_at")
      .eq("organization_id", organizationId)
      .order("name", { ascending: true });
    if (error) throw new Error(error.message);
    return (data ?? []).map(toCustomRole);
  });

export const createCustomRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      name: string;
      description?: string | null;
      color?: CustomRoleColor;
      permissions: CustomRolePermissions;
    }) => {
      if (!input?.name?.trim()) throw new Error("name is required");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { data: row, error } = await context.supabase
      .from("custom_roles")
      .insert({
        organization_id: organizationId,
        name: data.name.trim(),
        description: data.description?.trim() || null,
        color: data.color ?? "primary",
        permissions: data.permissions,
        created_by: context.userId,
      })
      .select("id, name, description, color, permissions, created_at, updated_at")
      .single();
    if (error) throw new Error(error.message);
    return toCustomRole(row);
  });

export const updateCustomRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      name: string;
      description?: string | null;
      color: CustomRoleColor;
      permissions: CustomRolePermissions;
    }) => {
      if (!input?.id) throw new Error("id is required");
      if (!input?.name?.trim()) throw new Error("name is required");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);

    const { data: before, error: beforeErr } = await context.supabase
      .from("custom_roles")
      .select("permissions")
      .eq("id", data.id)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (beforeErr) throw new Error(beforeErr.message);
    if (!before) throw new Error("Custom role not found in your organization");
    const wasAdmin = roleGrantsAdmin(before.permissions);
    const willBeAdmin = data.permissions.admin === true;

    // Sync admin access for current holders *before* saving, so a refused
    // change (e.g. would demote yourself / the last admin) leaves the role
    // untouched.
    if (wasAdmin !== willBeAdmin) {
      const { data: holders, error: holdersErr } = await context.supabase
        .from("profiles")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("custom_role_id", data.id);
      if (holdersErr) throw new Error(holdersErr.message);
      await setOrgUsersAdmin(
        organizationId,
        context.userId,
        (holders ?? []).map((h) => h.id),
        willBeAdmin,
      );
    }

    const { data: row, error } = await context.supabase
      .from("custom_roles")
      .update({
        name: data.name.trim(),
        description: data.description?.trim() || null,
        color: data.color,
        permissions: data.permissions,
      })
      .eq("id", data.id)
      .select("id, name, description, color, permissions, created_at, updated_at")
      .single();
    if (error) throw new Error(error.message);
    return toCustomRole(row);
  });

export const deleteCustomRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string }) => {
    if (!input?.id) throw new Error("id is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    // Holders of an admin-granting role lose that admin access with the role.
    const { data: existing, error: existingErr } = await context.supabase
      .from("custom_roles")
      .select("permissions")
      .eq("id", data.id)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (existingErr) throw new Error(existingErr.message);
    if (existing && roleGrantsAdmin(existing.permissions)) {
      const { data: holders, error: holdersErr } = await context.supabase
        .from("profiles")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("custom_role_id", data.id);
      if (holdersErr) throw new Error(holdersErr.message);
      await setOrgUsersAdmin(
        organizationId,
        context.userId,
        (holders ?? []).map((h) => h.id),
        false,
      );
    }
    // profiles.custom_role_id has ON DELETE SET NULL, so anyone holding this
    // role is simply unassigned rather than blocking the delete.
    const { error } = await context.supabase.from("custom_roles").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const assignCustomRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { targetUserId: string; customRoleId: string | null }) => {
    if (!input?.targetUserId) throw new Error("targetUserId is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);

    const { data: target, error: targetErr } = await supabase
      .from("profiles")
      .select("organization_id, custom_role_id")
      .eq("id", data.targetUserId)
      .maybeSingle();
    if (targetErr) throw new Error(targetErr.message);
    if (!target || target.organization_id !== organizationId) {
      throw new Error("User not found in your organization");
    }

    let newGrantsAdmin = false;
    if (data.customRoleId) {
      const { data: role, error: roleErr } = await supabase
        .from("custom_roles")
        .select("organization_id, permissions")
        .eq("id", data.customRoleId)
        .maybeSingle();
      if (roleErr) throw new Error(roleErr.message);
      if (!role || role.organization_id !== organizationId) {
        throw new Error("Custom role not found in your organization");
      }
      newGrantsAdmin = roleGrantsAdmin(role.permissions);
    }

    let prevGrantsAdmin = false;
    if (target.custom_role_id) {
      const { data: prev, error: prevErr } = await supabase
        .from("custom_roles")
        .select("permissions")
        .eq("id", target.custom_role_id)
        .maybeSingle();
      if (prevErr) throw new Error(prevErr.message);
      prevGrantsAdmin = !!prev && roleGrantsAdmin(prev.permissions);
    }

    // Only touch admin access when this assignment actually grants it or
    // takes away admin that the previous custom role had granted — a user
    // who is admin through the base role alone is left as-is.
    if (newGrantsAdmin) {
      await setOrgUsersAdmin(organizationId, userId, [data.targetUserId], true);
    } else if (prevGrantsAdmin) {
      await setOrgUsersAdmin(organizationId, userId, [data.targetUserId], false);
    }

    const { error } = await supabase
      .from("profiles")
      .update({ custom_role_id: data.customRoleId })
      .eq("id", data.targetUserId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const inviteOrgUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { fullName: string; email: string; password: string; role?: OrgUserRole }) => {
      if (!input?.fullName?.trim()) throw new Error("fullName is required");
      if (!input?.email?.trim()) throw new Error("email is required");
      if (!input?.password || input.password.length < 8) {
        throw new Error("password must be at least 8 characters");
      }
      if (input.role !== undefined && input.role !== "admin" && input.role !== "member") {
        throw new Error('role must be "admin" or "member"');
      }
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      email: data.email.trim(),
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.fullName.trim() },
    });
    if (createErr) {
      const msg = /already registered|already exists/i.test(createErr.message)
        ? "That email address is already in use."
        : createErr.message;
      throw new Error(msg);
    }
    const newUserId = created.user.id;

    // The on_auth_user_created trigger already inserted a blank profile row
    // (organization_id null) — fill it in now with service role, since the
    // new user has no session of their own yet for RLS to work with.
    const { error: profileErr } = await supabaseAdmin
      .from("profiles")
      .update({ organization_id: organizationId, full_name: data.fullName.trim() })
      .eq("id", newUserId);
    if (profileErr) throw new Error(profileErr.message);

    const { error: roleErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: newUserId, role: data.role ?? "member", organization_id: organizationId });
    if (roleErr) throw new Error(roleErr.message);

    return { id: newUserId };
  });

export const setUserActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { targetUserId: string; isActive: boolean }) => {
    if (!input?.targetUserId) throw new Error("targetUserId is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    await requireOrgAdmin(supabase, userId);
    if (data.targetUserId === userId) {
      throw new Error("You can't deactivate your own account here.");
    }
    // RLS's "Admins update profiles in their org" policy covers this —
    // no service role needed.
    const { error } = await supabase
      .from("profiles")
      .update({ is_active: data.isActive })
      .eq("id", data.targetUserId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const removeOrgUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { targetUserId: string }) => {
    if (!input?.targetUserId) throw new Error("targetUserId is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);
    if (data.targetUserId === userId) {
      throw new Error("You can't remove your own account here.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Confirm the target actually belongs to the caller's org before
    // deleting their whole auth account — deleteUser has no org scoping of
    // its own.
    const { data: target, error: targetErr } = await supabaseAdmin
      .from("profiles")
      .select("organization_id")
      .eq("id", data.targetUserId)
      .maybeSingle();
    if (targetErr) throw new Error(targetErr.message);
    if (!target || target.organization_id !== organizationId) {
      throw new Error("User not found in your organization");
    }

    // Deletes the auth user; profiles/user_roles rows cascade via FK.
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.targetUserId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const resetUserPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { targetUserId: string; newPassword: string }) => {
    if (!input?.targetUserId) throw new Error("targetUserId is required");
    if (!input?.newPassword || input.newPassword.length < 8) {
      throw new Error("newPassword must be at least 8 characters");
    }
    return input;
  })
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: target, error: targetErr } = await supabaseAdmin
      .from("profiles")
      .select("organization_id")
      .eq("id", data.targetUserId)
      .maybeSingle();
    if (targetErr) throw new Error(targetErr.message);
    if (!target || target.organization_id !== organizationId) {
      throw new Error("User not found in your organization");
    }

    const { error } = await supabaseAdmin.auth.admin.updateUserById(data.targetUserId, {
      password: data.newPassword,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const setUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { targetUserId: string; role: OrgUserRole }) => {
    if (!input?.targetUserId) throw new Error("targetUserId is required");
    if (input.role !== "admin" && input.role !== "member") {
      throw new Error('role must be "admin" or "member"');
    }
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);
    const { data: targetProfile, error: targetErr } = await supabase
      .from("profiles")
      .select("organization_id")
      .eq("id", data.targetUserId)
      .maybeSingle();
    if (targetErr) throw new Error(targetErr.message);
    if (!targetProfile || targetProfile.organization_id !== organizationId) {
      throw new Error("User not found in your organization");
    }
    if (data.targetUserId === userId && data.role === "member") {
      throw new Error("You can't remove your own admin access here.");
    }
    // user_roles has no INSERT/UPDATE/DELETE RLS policy for regular
    // members — by design, writes go through service role only.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { error: delErr } = await supabaseAdmin
      .from("user_roles")
      .delete()
      .eq("user_id", data.targetUserId)
      .eq("organization_id", organizationId);
    if (delErr) throw new Error(delErr.message);

    const { error: insErr } = await supabaseAdmin
      .from("user_roles")
      .insert({ user_id: data.targetUserId, role: data.role, organization_id: organizationId });
    if (insErr) throw new Error(insErr.message);

    return { ok: true };
  });

export type OrganizationInfo = {
  id: string;
  name: string;
  code: string;
  createdAt: string;
  logoPath: string | null;
};

export const getMyOrganization = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgId(supabase, userId);
    const { data, error } = await supabase
      .from("organizations")
      .select("id, name, code, created_at, logo_path")
      .eq("id", organizationId)
      .single();
    if (error) throw new Error(error.message);
    return {
      id: data.id,
      name: data.name,
      code: data.code,
      createdAt: data.created_at,
      logoPath: data.logo_path,
    } satisfies OrganizationInfo;
  });

export const updateMyOrganization = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { name?: string; logoPath?: string | null }) => {
    if (input?.name !== undefined && !input.name.trim()) throw new Error("name is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);
    // RLS's "Admins update their organization" policy covers this directly.
    const patch: { name?: string; logo_path?: string | null } = {};
    if (data.name !== undefined) patch.name = data.name.trim();
    if (data.logoPath !== undefined) patch.logo_path = data.logoPath;
    const { error } = await supabase.from("organizations").update(patch).eq("id", organizationId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Pull an organization logo from the company's website. The server fetches
// the site's HTML, looks for the most logo-like image (an <img> mentioning
// "logo", apple-touch-icon, icon links, /favicon.ico), then falls back to
// public logo services. The chosen image is copied into our own bucket so
// the dashboard never hot-links a third party.
// ---------------------------------------------------------------------------

const FETCH_TIMEOUT_MS = 8000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_HTML_BYTES = 1024 * 1024;

function parseWebsite(raw: string): URL {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("יש להזין כתובת אתר");
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    throw new Error("כתובת האתר אינה תקינה");
  }
  const host = url.hostname.toLowerCase();
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.startsWith("[");
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !host.includes(".") ||
    isIp ||
    host === "localhost" ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new Error("כתובת האתר אינה תקינה");
  }
  return url;
}

async function fetchLimited(url: string, maxBytes: number) {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { "user-agent": "Mozilla/5.0 (compatible; AFIK-LogoFetcher/1.0)" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const reader = res.body?.getReader();
  if (!reader) throw new Error("empty body");
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    bytes.set(c, off);
    off += c.length;
  }
  return { bytes, contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim() };
}

function logoCandidatesFromHtml(html: string, base: URL): string[] {
  const resolve = (href: string) => {
    try {
      return new URL(href.replace(/&amp;/g, "&"), base).toString();
    } catch {
      return null;
    }
  };
  const out: string[] = [];
  const add = (href: string | null | undefined) => {
    const u = href ? resolve(href) : null;
    if (u && !u.startsWith("data:") && !out.includes(u)) out.push(u);
  };
  // <img> tags that look like the site logo.
  for (const m of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/logo/i.test(tag)) continue;
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    add(src);
    if (out.length >= 3) break;
  }
  // <link rel="...icon...">, larger touch icons first.
  const links: { href: string; size: number; touch: boolean }[] = [];
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    if (!/rel\s*=\s*["'][^"']*icon[^"']*["']/i.test(tag)) continue;
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
    if (!href) continue;
    const size = Number(/sizes\s*=\s*["'](\d+)x/i.exec(tag)?.[1] ?? 0);
    links.push({ href, size, touch: /apple-touch/i.test(tag) });
  }
  links.sort((a, b) => Number(b.touch) - Number(a.touch) || b.size - a.size);
  for (const l of links) add(l.href);
  add(new URL("/favicon.ico", base).toString());
  const og = /<meta\b[^>]*property\s*=\s*["']og:image["'][^>]*content\s*=\s*["']([^"']+)["']/i.exec(
    html,
  )?.[1];
  add(og);
  return out;
}

const IMAGE_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/gif": "gif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

export const fetchOrganizationLogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { website: string }) => {
    if (!input?.website?.trim()) throw new Error("website is required");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);
    const site = parseWebsite(data.website);
    const domain = site.hostname.replace(/^www\./, "");

    let candidates: string[] = [];
    try {
      const page = await fetchLimited(site.toString(), MAX_HTML_BYTES);
      candidates = logoCandidatesFromHtml(new TextDecoder().decode(page.bytes), site);
    } catch {
      /* site unreachable or blocks bots — fall through to the logo services */
    }
    candidates.push(
      `https://logo.clearbit.com/${domain}?size=256`,
      `https://www.google.com/s2/favicons?sz=128&domain=${domain}`,
    );

    let found: { bytes: Uint8Array; ext: string; type: string } | null = null;
    for (const url of candidates) {
      try {
        const img = await fetchLimited(url, MAX_IMAGE_BYTES);
        const ext = IMAGE_EXT[img.contentType];
        if (!ext || img.bytes.length < 300) continue;
        found = { bytes: img.bytes, ext, type: img.contentType };
        break;
      } catch {
        /* try the next candidate */
      }
    }
    if (!found) throw new Error("לא נמצא לוגו באתר הזה. אפשר להעלות קובץ ידנית.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: current } = await supabaseAdmin
      .from("organizations")
      .select("logo_path")
      .eq("id", organizationId)
      .maybeSingle();

    const path = `${organizationId}/logo-${crypto.randomUUID()}.${found.ext}`;
    const { error: upErr } = await supabaseAdmin.storage
      .from("org-logos")
      .upload(path, found.bytes, { contentType: found.type, upsert: false });
    if (upErr) throw new Error(upErr.message);

    const { error: updErr } = await supabaseAdmin
      .from("organizations")
      .update({ logo_path: path })
      .eq("id", organizationId);
    if (updErr) {
      await supabaseAdmin.storage.from("org-logos").remove([path]);
      throw new Error(updErr.message);
    }
    if (current?.logo_path) {
      await supabaseAdmin.storage.from("org-logos").remove([current.logo_path]);
    }
    return { logoPath: path };
  });

export type AuditLogRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  changes: unknown;
  createdAt: string;
  actorName: string | null;
};

export const listAuditLog = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { entityType?: string; from?: string; to?: string } | undefined) => input ?? {},
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organizationId = await requireOrgAdmin(supabase, userId);

    let query = supabase
      .from("audit_log")
      .select("id, action, entity_type, entity_id, changes, created_at, user_id")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.entityType?.trim()) query = query.ilike("entity_type", `%${data.entityType.trim()}%`);
    if (data.from) query = query.gte("created_at", data.from);
    if (data.to) query = query.lte("created_at", data.to);

    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);

    const userIds = Array.from(
      new Set((rows ?? []).map((r) => r.user_id).filter((v): v is string => !!v)),
    );
    const namesById = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, email")
        .in("id", userIds);
      for (const p of profiles ?? []) namesById.set(p.id, p.full_name || p.email);
    }

    return (rows ?? []).map<AuditLogRow>((r) => ({
      id: r.id,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      changes: r.changes,
      createdAt: r.created_at,
      actorName: r.user_id ? (namesById.get(r.user_id) ?? null) : null,
    }));
  });
