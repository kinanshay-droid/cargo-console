// Minimal AWS Signature V4 for S3-compatible storage (AWS S3, Cloudflare R2,
// MinIO, Backblaze B2, ...), built on Web Crypto so it runs on Cloudflare
// Workers with no extra dependency. Supports header-signed PUT/DELETE and
// presigned GET URLs.

const enc = new TextEncoder();

export type S3Config = {
  /** Custom endpoint (R2/MinIO/...), e.g. https://<account>.r2.cloudflarestorage.com. Empty for AWS. */
  endpoint?: string | null;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  return toHex(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const k = await crypto.subtle.importKey(
    "raw",
    key as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", k, enc.encode(data));
}

// RFC 3986 encoding as AWS requires: only A-Z a-z 0-9 - _ . ~ stay literal.
function uriEncode(s: string, encodeSlash = true): string {
  let out = "";
  for (const byte of enc.encode(s)) {
    const c = String.fromCharCode(byte);
    if (/[A-Za-z0-9\-_.~]/.test(c)) out += c;
    else if (c === "/" && !encodeSlash) out += c;
    else out += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return out;
}

function amzDates(now: Date) {
  const iso = now.toISOString().replace(/[:-]|\.\d{3}/g, ""); // 20130524T000000Z
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

async function signingKey(secret: string, dateStamp: string, region: string) {
  const kDate = await hmac(enc.encode(`AWS4${secret}`), dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, "s3");
  return hmac(kService, "aws4_request");
}

/** Path-style when a custom endpoint is set; virtual-hosted style on AWS. */
export function s3Target(cfg: S3Config, key: string) {
  const encodedKey = key
    .split("/")
    .map((seg) => uriEncode(seg))
    .join("/");
  if (cfg.endpoint) {
    const base = new URL(cfg.endpoint.replace(/\/+$/, ""));
    return {
      origin: base.origin,
      host: base.host,
      path: `${base.pathname.replace(/\/+$/, "")}/${uriEncode(cfg.bucket)}/${encodedKey}`,
    };
  }
  const host = `${cfg.bucket}.s3.${cfg.region}.amazonaws.com`;
  return { origin: `https://${host}`, host, path: `/${encodedKey}` };
}

type SignOpts = {
  method: string;
  key: string;
  payloadHash: string;
  extraHeaders?: Record<string, string>;
  now?: Date;
};

/** Headers (incl. Authorization) for a header-signed request. */
export async function signS3Headers(cfg: S3Config, opts: SignOpts) {
  const { amzDate, dateStamp } = amzDates(opts.now ?? new Date());
  const t = s3Target(cfg, opts.key);
  const headers: Record<string, string> = {
    ...(opts.extraHeaders ?? {}),
    host: t.host,
    "x-amz-content-sha256": opts.payloadHash,
    "x-amz-date": amzDate,
  };
  const names = Object.keys(headers)
    .map((h) => h.toLowerCase())
    .sort();
  const canonicalHeaders = names
    .map((n) => {
      const orig = Object.keys(headers).find((h) => h.toLowerCase() === n)!;
      return `${n}:${headers[orig].trim()}\n`;
    })
    .join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [
    opts.method,
    t.path,
    "",
    canonicalHeaders,
    signedHeaders,
    opts.payloadHash,
  ].join("\n");
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join(
    "\n",
  );
  const signature = toHex(
    await hmac(await signingKey(cfg.secretAccessKey, dateStamp, cfg.region), stringToSign),
  );
  return {
    url: `${t.origin}${t.path}`,
    headers: {
      ...headers,
      authorization: `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    } as Record<string, string>,
  };
}

/** Presigned GET URL (query-string auth), valid for `expiresSeconds`. */
export async function s3PresignGet(
  cfg: S3Config,
  key: string,
  expiresSeconds = 600,
  now: Date = new Date(),
): Promise<string> {
  const { amzDate, dateStamp } = amzDates(now);
  const t = s3Target(cfg, key);
  const scope = `${dateStamp}/${cfg.region}/s3/aws4_request`;
  const params: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${cfg.accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresSeconds)],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const canonicalQuery = params
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonicalRequest = [
    "GET",
    t.path,
    canonicalQuery,
    `host:${t.host}\n`,
    "host",
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256Hex(canonicalRequest)].join(
    "\n",
  );
  const signature = toHex(
    await hmac(await signingKey(cfg.secretAccessKey, dateStamp, cfg.region), stringToSign),
  );
  return `${t.origin}${t.path}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export async function s3Put(
  cfg: S3Config,
  key: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  const payloadHash = await sha256Hex(bytes);
  const { url, headers } = await signS3Headers(cfg, {
    method: "PUT",
    key,
    payloadHash,
    extraHeaders: { "content-type": contentType },
  });
  const res = await fetch(url, {
    method: "PUT",
    headers,
    body: bytes as BodyInit,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(await s3ErrorMessage(res));
}

export async function s3Delete(cfg: S3Config, key: string): Promise<void> {
  const { url, headers } = await signS3Headers(cfg, {
    method: "DELETE",
    key,
    payloadHash: await sha256Hex(""),
  });
  const res = await fetch(url, { method: "DELETE", headers, signal: AbortSignal.timeout(30_000) });
  // 204 on success; 404 means it's already gone.
  if (!res.ok && res.status !== 404) throw new Error(await s3ErrorMessage(res));
}

async function s3ErrorMessage(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1];
  const msg = /<Message>([^<]+)<\/Message>/.exec(text)?.[1];
  if (code === "SignatureDoesNotMatch" || code === "InvalidAccessKeyId")
    return "פרטי הגישה לאחסון שגויים (Access key / Secret).";
  if (code === "NoSuchBucket") return "ה-Bucket לא נמצא באחסון.";
  if (code === "AccessDenied") return "אין הרשאה לכתוב ל-Bucket (בדקו את הרשאות המפתח).";
  return `שגיאת אחסון ${res.status}${code ? ` (${code})` : ""}${msg ? `: ${msg}` : ""}`;
}
