import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

// Per-organization outgoing email through the Resend API. The API key is
// encrypted and only ever read server-side (organization_email has no
// app-user grants).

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
    throw new Error("רק מנהלי הארגון יכולים לשנות הגדרות מייל");
  return organizationId;
}

export type OrgEmailSettings = {
  configured: boolean;
  enabled: boolean;
  fromEmail: string;
  fromName: string;
  replyTo: string;
  encryptionKeyConfigured: boolean;
};

export const getOrgEmailSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<OrgEmailSettings> => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { isStorageEncryptionConfigured } = await import("@/lib/org-storage.server");
    const { data, error } = await supabaseAdmin
      .from("organization_email")
      .select("enabled, from_email, from_name, reply_to")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return {
      configured: !!data,
      enabled: data?.enabled ?? false,
      fromEmail: data?.from_email ?? "",
      fromName: data?.from_name ?? "",
      replyTo: data?.reply_to ?? "",
      encryptionKeyConfigured: isStorageEncryptionConfigured(),
    };
  });

/** Whether the caller's organization can send email from the site (any member). */
export const getOrgEmailStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const organizationId = await orgOf(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("organization_email")
      .select("enabled, from_email")
      .eq("organization_id", organizationId)
      .maybeSingle();
    return { enabled: !!data?.enabled, fromEmail: data?.from_email ?? "" };
  });

const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const saveSchema = z.object({
  enabled: z.boolean(),
  fromEmail: z.string().trim().max(200).regex(emailRe, "כתובת השולח אינה תקינה"),
  fromName: z.string().trim().max(120),
  replyTo: z
    .string()
    .trim()
    .max(200)
    .refine((v) => v === "" || emailRe.test(v), { message: "כתובת ההשבה אינה תקינה" }),
  // Blank = keep the stored key.
  apiKey: z.string().trim().max(400).optional(),
});

export const saveOrgEmailSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => saveSchema.parse(data))
  .handler(async ({ data, context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { encryptSecret } = await import("@/lib/org-storage.server");
    const { data: existing, error: exErr } = await supabaseAdmin
      .from("organization_email")
      .select("api_key_enc")
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (exErr) throw new Error(exErr.message);
    let enc = existing?.api_key_enc;
    if (data.apiKey) enc = await encryptSecret(data.apiKey);
    if (!enc) throw new Error("יש להזין מפתח API");
    const { error } = await supabaseAdmin.from("organization_email").upsert({
      organization_id: organizationId,
      enabled: data.enabled,
      provider: "resend",
      api_key_enc: enc,
      from_email: data.fromEmail,
      from_name: data.fromName,
      reply_to: data.replyTo,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true as const };
  });

type Attachment = { filename: string; content: string };

async function sendViaResend(
  organizationId: string,
  msg: { to: string[]; subject: string; text: string; attachments?: Attachment[] },
) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { decryptSecret } = await import("@/lib/org-storage.server");
  const { data, error } = await supabaseAdmin
    .from("organization_email")
    .select("enabled, api_key_enc, from_email, from_name, reply_to")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !data.enabled) throw new Error("שליחת מייל מהאתר אינה מוגדרת או אינה פעילה בארגון");
  const key = await decryptSecret(data.api_key_enc);
  const from = data.from_name ? `${data.from_name} <${data.from_email}>` : data.from_email;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      from,
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
      ...(data.reply_to ? { reply_to: data.reply_to } : {}),
      ...(msg.attachments?.length ? { attachments: msg.attachments } : {}),
    }),
  });
  if (!res.ok) {
    let detail = "";
    try {
      const j = (await res.json()) as { message?: string };
      detail = j.message ?? "";
    } catch {
      /* ignore */
    }
    throw new Error(`שירות המייל החזיר שגיאה (${res.status})${detail ? `: ${detail}` : ""}`);
  }
}

export const testOrgEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const organizationId = await requireOrgAdmin(context.supabase, context.userId);
    const { data: u } = await context.supabase.auth.getUser();
    const to = u.user?.email;
    if (!to) throw new Error("לא נמצאה כתובת מייל למשתמש");
    await sendViaResend(organizationId, {
      to: [to],
      subject: "בדיקת שליחת מייל מהאתר",
      text: "אם קיבלת הודעה זו, חיבור המייל של הארגון עובד תקין.",
    });
    return { to };
  });

const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

export const sendCaseDocumentsEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) =>
    z
      .object({
        docIds: z.array(z.string().uuid()).min(1).max(30),
        to: z.array(z.string().trim().regex(emailRe)).min(1).max(20),
        subject: z.string().trim().min(1).max(200),
        message: z.string().trim().max(5000),
      })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const organizationId = await orgOf(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const attachments: Attachment[] = [];
    let total = 0;
    for (const id of data.docIds) {
      // RLS restricts this to documents of the caller's organization.
      const { data: doc, error } = await context.supabase
        .from("case_documents")
        .select("id, organization_id, file_path, file_name, storage")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!doc) throw new Error("המסמך לא נמצא");
      let bytes: Uint8Array;
      if (doc.storage === "s3") {
        const { getOrgS3, s3 } = await import("@/lib/org-storage.server");
        const ext = await getOrgS3(doc.organization_id);
        if (!ext) throw new Error("האחסון החיצוני של הארגון אינו פעיל כרגע");
        const url = await s3.presignGet(ext.cfg, doc.file_path, 300);
        const r = await fetch(url);
        if (!r.ok) throw new Error(`הורדת הקובץ ${doc.file_name} נכשלה`);
        bytes = new Uint8Array(await r.arrayBuffer());
      } else {
        const { data: blob, error: dErr } = await supabaseAdmin.storage
          .from("case-documents")
          .download(doc.file_path);
        if (dErr || !blob) throw new Error(`הורדת הקובץ ${doc.file_name} נכשלה`);
        bytes = new Uint8Array(await blob.arrayBuffer());
      }
      total += bytes.length;
      if (total > MAX_TOTAL_BYTES) throw new Error("סך הקבצים גדול מ-20MB. יש לבחור פחות קבצים.");
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      attachments.push({ filename: doc.file_name, content: btoa(bin) });
    }

    await sendViaResend(organizationId, {
      to: data.to,
      subject: data.subject,
      text: data.message,
      attachments,
    });
    return { sent: data.to.length, files: attachments.length };
  });
