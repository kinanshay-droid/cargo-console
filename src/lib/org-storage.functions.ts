import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Per-organization external storage (S3-compatible) settings + the document
// endpoints that honor them. Credentials only ever live server-side:
// organization_storage has no app-user grants, and the secret is encrypted.

async function orgOf(supabase: SupabaseClient<Database>, userId: string) {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("organization_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!profile?.organization_id) throw new Error("User has no organization");
  return profile.organization_id;
}

async function requireOrgAdmin(supabase: SupabaseClient<Database>, userId: string) {
  const organizationId = await orgOf(supabase, userId);
  const { data: roles, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", organizationId);
  if (error) throw new Error(error.message);
  if (!(roles ?? []).some((r) => r.role === "admin"))
    throw new Error("רק מנהלי הארגון יכולים לשנות הגדרות אחסון");
  return organizationId;
}

export type OrgStorageSettings = {
  configured: boolean;
  enabled: boolean;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  pathPrefix: string;
  encryptionKeyConfigured: boolean;
};

export const getOrgStorageSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrgStorageSettings> => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { isStorageEncryptionConfigured } = await import("@/lib/org-storage.server");
    const { data, error } = await supabaseAdmin
      .from("organization_storage")
      .select("enabled, endpoint, region, bucket, access_key_id, path_prefix")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return {
      configured: !!data,
      enabled: data?.enabled ?? false,
      endpoint: data?.endpoint ?? "",
      region: data?.region ?? "us-east-1",
      bucket: data?.bucket ?? "",
      accessKeyId: data?.access_key_id ?? "",
      pathPrefix: data?.path_prefix ?? "",
      encryptionKeyConfigured: isStorageEncryptionConfigured(),
    };
  });

const saveSchema = z.object({
  enabled: z.boolean(),
  endpoint: z
    .string()
    .trim()
    .max(300)
    .transform((v) => v.replace(/\/+$/, ""))
    .refine((v) => v === "" || /^https:\/\/[^\s/]+(\/[^\s]*)?$/.test(v), {
      message: "ה-Endpoint חייב להתחיל ב-https://",
    }),
  region: z.string().trim().min(1).max(60),
  bucket: z.string().trim().min(3).max(120),
  accessKeyId: z.string().trim().min(8).max(200),
  // Blank = keep the stored secret.
  secretAccessKey: z.string().trim().max(400).optional(),
  pathPrefix: z.string().trim().max(120),
});

export const saveOrgStorageSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveSchema.parse(data))
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { encryptSecret } = await import("@/lib/org-storage.server");

    const { data: existing, error: exErr } = await supabaseAdmin
      .from("organization_storage")
      .select("secret_enc")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (exErr) throw new Error(exErr.message);

    let secretEnc = existing?.secret_enc;
    if (data.secretAccessKey) secretEnc = await encryptSecret(data.secretAccessKey);
    if (!secretEnc) throw new Error("יש להזין Secret Access Key");

    const { error } = await supabaseAdmin.from("organization_storage").upsert({
      organization_id: organizationId,
      enabled: data.enabled,
      endpoint: data.endpoint || null,
      region: data.region,
      bucket: data.bucket,
      access_key_id: data.accessKeyId,
      secret_enc: secretEnc,
      path_prefix: data.pathPrefix,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

// Writes and deletes a tiny test object using the saved settings.
export const testOrgStorage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { decryptSecret, s3 } = await import("@/lib/org-storage.server");
    const { data, error } = await supabaseAdmin
      .from("organization_storage")
      .select("endpoint, region, bucket, access_key_id, secret_enc, path_prefix")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error("יש לשמור את הגדרות האחסון לפני הבדיקה");
    const cfg = {
      endpoint: data.endpoint,
      region: data.region,
      bucket: data.bucket,
      accessKeyId: data.access_key_id,
      secretAccessKey: await decryptSecret(data.secret_enc),
    };
    const prefix = data.path_prefix ? `${data.path_prefix.replace(/^\/+|\/+$/g, "")}/` : "";
    const key = `${prefix}${organizationId}/_connection-test-${Date.now()}.txt`;
    await s3.put(cfg, key, new TextEncoder().encode("connection test"), "text/plain");
    await s3.delete(cfg, key);
    return { ok: true as const };
  });

// ---------------------------------------------------------------------------
// Shipment documents (description + file), stored in the organization's own
// S3 storage when enabled, otherwise in the default Supabase bucket.
// ---------------------------------------------------------------------------

const MAX_DOC_BYTES = 20 * 1024 * 1024;

const uploadSchema = z.object({
  caseId: z.string().uuid(),
  description: z.string().trim().max(200),
  fileName: z.string().trim().min(1).max(255),
  contentType: z.string().trim().max(150),
  dataBase64: z.string().min(1),
});

export const uploadCaseDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => uploadSchema.parse(data))
  .handler(async ({ data, context }) => {
    const organizationId = await orgOf(context.supabase, context.userId);
    // RLS-scoped read proves the case belongs to the caller's organization.
    const { data: caseRow, error: caseErr } = await context.supabase
      .from("operations_cases")
      .select("id")
      .eq("id", data.caseId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (caseErr) throw new Error(caseErr.message);
    if (!caseRow) throw new Error("התיק לא נמצא");

    const bytes = Uint8Array.from(atob(data.dataBase64), (c) => c.charCodeAt(0));
    if (bytes.length > MAX_DOC_BYTES) throw new Error("הקובץ גדול מדי (עד 20MB)");

    const ext = data.fileName.includes(".") ? data.fileName.split(".").pop()!.slice(0, 10) : "bin";
    const safeExt = ext.replace(/[^A-Za-z0-9]/g, "") || "bin";
    const objectName = `${crypto.randomUUID()}.${safeExt}`;
    const contentType = data.contentType || "application/octet-stream";

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getOrgS3, s3 } = await import("@/lib/org-storage.server");
    const external = await getOrgS3(organizationId);

    let filePath: string;
    let storage: "s3" | "supabase";
    if (external) {
      filePath = `${external.prefix}${organizationId}/${data.caseId}/${objectName}`;
      storage = "s3";
      await s3.put(external.cfg, filePath, bytes, contentType);
    } else {
      filePath = `${organizationId}/${data.caseId}/${objectName}`;
      storage = "supabase";
      const { error } = await supabaseAdmin.storage
        .from("case-documents")
        .upload(filePath, bytes, { contentType, upsert: false });
      if (error) throw new Error(error.message);
    }

    const { error: insErr } = await supabaseAdmin.from("case_documents").insert({
      organization_id: organizationId,
      case_id: data.caseId,
      description: data.description,
      file_path: filePath,
      file_name: data.fileName,
      file_size: bytes.length,
      created_by: context.userId,
      storage,
    });
    if (insErr) {
      if (storage === "s3" && external) await s3.delete(external.cfg, filePath).catch(() => {});
      else await supabaseAdmin.storage.from("case-documents").remove([filePath]);
      throw new Error(insErr.message);
    }
    return { ok: true as const, storage };
  });

async function loadDoc(supabase: SupabaseClient<Database>, id: string) {
  // RLS limits this to documents of the caller's own organization.
  const { data, error } = await supabase
    .from("case_documents")
    .select("id, organization_id, file_path, file_name, description, storage")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("המסמך לא נמצא");
  return data;
}

export const getCaseDocumentUrl = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const doc = await loadDoc(context.supabase, data.id);
    if (doc.storage === "s3") {
      const { getOrgS3, s3 } = await import("@/lib/org-storage.server");
      const external = await getOrgS3(doc.organization_id);
      if (!external)
        throw new Error("האחסון החיצוני של הארגון אינו פעיל כרגע — לא ניתן לפתוח את הקובץ");
      return { url: await s3.presignGet(external.cfg, doc.file_path, 600) };
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: signed, error } = await supabaseAdmin.storage
      .from("case-documents")
      .createSignedUrl(doc.file_path, 600);
    if (error) throw new Error(error.message);
    return { url: signed.signedUrl };
  });

// Long-lived (7 day) download links for several documents at once, used when
// sending a selection of a case's files to an outside party such as a customs broker.
export const getCaseDocumentLinks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z.object({ ids: z.array(z.string().uuid()).min(1).max(30) }).parse(data),
  )
  .handler(async ({ data, context }) => {
    const WEEK = 7 * 24 * 3600;
    const out: { id: string; name: string; description: string; url: string }[] = [];
    for (const id of data.ids) {
      const doc = await loadDoc(context.supabase, id);
      let url: string;
      if (doc.storage === "s3") {
        const { getOrgS3, s3 } = await import("@/lib/org-storage.server");
        const external = await getOrgS3(doc.organization_id);
        if (!external) throw new Error("האחסון החיצוני של הארגון אינו פעיל כרגע");
        url = await s3.presignGet(external.cfg, doc.file_path, WEEK);
      } else {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { data: signed, error } = await supabaseAdmin.storage
          .from("case-documents")
          .createSignedUrl(doc.file_path, WEEK);
        if (error) throw new Error(error.message);
        url = signed.signedUrl;
      }
      out.push({ id, name: doc.file_name, description: doc.description ?? "", url });
    }
    return out;
  });

export const deleteCaseDocument = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data, context }) => {
    const doc = await loadDoc(context.supabase, data.id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (doc.storage === "s3") {
      const { getOrgS3, s3 } = await import("@/lib/org-storage.server");
      const external = await getOrgS3(doc.organization_id);
      if (!external)
        throw new Error("האחסון החיצוני של הארגון אינו פעיל כרגע — לא ניתן למחוק את הקובץ");
      await s3.delete(external.cfg, doc.file_path);
    } else {
      await supabaseAdmin.storage.from("case-documents").remove([doc.file_path]);
    }
    const { error } = await supabaseAdmin.from("case_documents").delete().eq("id", doc.id);
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });
