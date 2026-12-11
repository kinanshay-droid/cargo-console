// Allow-list based validation for user-uploaded files. The extension must be
// permitted AND the file's leading bytes must match that type, so a renamed
// executable or script cannot be stored as a "PDF". The stored content type is
// derived from the extension, never taken from the client.

type Rule = { mime: string; check: (b: Uint8Array) => boolean };

const startsWith = (b: Uint8Array, sig: number[], offset = 0) =>
  sig.every((v, i) => b[offset + i] === v);

const isPdf = (b: Uint8Array) => startsWith(b, [0x25, 0x50, 0x44, 0x46]); // %PDF
const isPng = (b: Uint8Array) => startsWith(b, [0x89, 0x50, 0x4e, 0x47]);
const isJpeg = (b: Uint8Array) => startsWith(b, [0xff, 0xd8, 0xff]);
const isGif = (b: Uint8Array) => startsWith(b, [0x47, 0x49, 0x46, 0x38]);
const isWebp = (b: Uint8Array) =>
  startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8);
const isHeic = (b: Uint8Array) => startsWith(b, [0x66, 0x74, 0x79, 0x70], 4); // "ftyp"
const isZip = (b: Uint8Array) => startsWith(b, [0x50, 0x4b, 0x03, 0x04]); // docx/xlsx/pptx/zip
const isOle = (b: Uint8Array) => startsWith(b, [0xd0, 0xcf, 0x11, 0xe0]); // doc/xls/ppt
const isText = (b: Uint8Array) => {
  const n = Math.min(b.length, 4096);
  for (let i = 0; i < n; i++) if (b[i] === 0) return false;
  return true;
};

const RULES: Record<string, Rule> = {
  pdf: { mime: "application/pdf", check: isPdf },
  png: { mime: "image/png", check: isPng },
  jpg: { mime: "image/jpeg", check: isJpeg },
  jpeg: { mime: "image/jpeg", check: isJpeg },
  gif: { mime: "image/gif", check: isGif },
  webp: { mime: "image/webp", check: isWebp },
  heic: { mime: "image/heic", check: isHeic },
  heif: { mime: "image/heif", check: isHeic },
  doc: { mime: "application/msword", check: isOle },
  xls: { mime: "application/vnd.ms-excel", check: isOle },
  ppt: { mime: "application/vnd.ms-powerpoint", check: isOle },
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    check: isZip,
  },
  xlsx: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    check: isZip,
  },
  pptx: {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    check: isZip,
  },
  zip: { mime: "application/zip", check: isZip },
  csv: { mime: "text/csv", check: isText },
  txt: { mime: "text/plain", check: isText },
};

/** Value for an <input type="file" accept="..."> matching the allow-list. */
export const DOCUMENT_ACCEPT = Object.keys(RULES)
  .map((e) => `.${e}`)
  .join(",");

export const ALLOWED_DOCUMENT_TYPES_LABEL = "PDF, תמונות, Word, Excel, PowerPoint, CSV, TXT, ZIP";

/** Throws a Hebrew error if the file is not an allowed type; returns the safe extension and content type. */
export function validateDocumentUpload(
  fileName: string,
  bytes: Uint8Array,
): { ext: string; contentType: string } {
  const dot = fileName.lastIndexOf(".");
  const ext = dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : "";
  const rule = RULES[ext];
  if (!rule) {
    throw new Error(`סוג הקובץ אינו מורשה. סוגים מותרים: ${ALLOWED_DOCUMENT_TYPES_LABEL}`);
  }
  if (bytes.length === 0) throw new Error("הקובץ ריק");
  if (!rule.check(bytes)) {
    throw new Error("תוכן הקובץ אינו תואם לסוג שלו (הסיומת לא מתאימה לקובץ)");
  }
  return { ext, contentType: rule.mime };
}

/** For images submitted as base64 data URLs (courier proofs). */
export function assertImageBytes(bytes: Uint8Array, mime: string) {
  const ok = mime === "image/png" ? isPng(bytes) : mime === "image/jpeg" ? isJpeg(bytes) : false;
  if (!ok) throw new Error("תוכן התמונה אינו תקין");
}
