// Server-only helpers for per-organization external (S3-compatible) storage.
import { getRequest } from "@tanstack/react-start/server";
import { s3Delete, s3PresignGet, s3Put, type S3Config } from "@/lib/s3-sign.server";

const enc = new TextEncoder();
const dec = new TextDecoder();

function getEnv(): Record<string, string | undefined> {
  try {
    const request = getRequest() as
      | (Request & { runtime?: { cloudflare?: { env?: Record<string, string | undefined> } } })
      | undefined;
    const cf = request?.runtime?.cloudflare?.env;
    if (cf) return cf;
  } catch {
    /* no live request (local scripts) */
  }
  return typeof process !== "undefined" ? (process.env as Record<string, string | undefined>) : {};
}

export function isStorageEncryptionConfigured(): boolean {
  return (getEnv().STORAGE_SECRET_KEY ?? "").length >= 16;
}

async function aesKey(): Promise<CryptoKey> {
  const secret = getEnv().STORAGE_SECRET_KEY ?? "";
  if (secret.length < 16) {
    throw new Error(
      "לא הוגדר מפתח הצפנה לאחסון (STORAGE_SECRET_KEY) ב-Cloudflare. יש להגדיר אותו לפני שמירת פרטי גישה.",
    );
  }
  const hash = await crypto.subtle.digest("SHA-256", enc.encode(secret));
  return crypto.subtle.importKey("raw", hash, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function unb64(s: string): Uint8Array {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

export async function encryptSecret(plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await aesKey(),
    enc.encode(plain),
  );
  return `v1:${b64(iv)}:${b64(new Uint8Array(ct))}`;
}

export async function decryptSecret(stored: string): Promise<string> {
  const [v, iv, ct] = stored.split(":");
  if (v !== "v1" || !iv || !ct) throw new Error("פורמט סוד לא תקין");
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unb64(iv) as BufferSource },
    await aesKey(),
    unb64(ct) as BufferSource,
  );
  return dec.decode(pt);
}

export type OrgS3 = { cfg: S3Config; prefix: string };

/** The organization's enabled S3 settings (decrypted), or null when it uses the default storage. */
export async function getOrgS3(organizationId: string): Promise<OrgS3 | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("organization_storage")
    .select("enabled, endpoint, region, bucket, access_key_id, secret_enc, path_prefix")
    .eq("organization_id", organizationId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data || !data.enabled) return null;
  return {
    cfg: {
      endpoint: data.endpoint,
      region: data.region,
      bucket: data.bucket,
      accessKeyId: data.access_key_id,
      secretAccessKey: await decryptSecret(data.secret_enc),
    },
    prefix: data.path_prefix ? `${data.path_prefix.replace(/^\/+|\/+$/g, "")}/` : "",
  };
}

export const s3 = { put: s3Put, delete: s3Delete, presignGet: s3PresignGet };
