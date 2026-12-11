// Pure completeness scoring for customers, quotes and shipment cases.
// Used by the quality page to show how much of each file is filled in, and
// which fields are most often left empty (input for form/process tuning).

// Files created from this moment on are tracked.
export const QA_TRACK_FROM = "2026-12-11T00:00:00Z";

export type FileKind = "customer" | "quote" | "case";
export type MissingField = { key: string; label: string };
export type Scored = { score: number; missing: MissingField[]; total: number };

type Row = Record<string, unknown>;
type Check = { key: string; label: string; ok: (r: Row, p: Row) => boolean };

const str = (v: unknown) => typeof v === "string" && v.trim().length > 0;
const num = (v: unknown) => typeof v === "number" && v > 0;
const arr = (v: unknown) => Array.isArray(v) && v.length > 0;
const obj = (v: unknown): Row =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Row) : {};

const CUSTOMER_CHECKS: Check[] = [
  { key: "company_id", label: "ח.פ / ע.מ", ok: (r) => str(r.company_id) },
  { key: "trade_name", label: "שם מסחרי", ok: (r) => str(r.trade_name) },
  { key: "company_type", label: "סוג חברה", ok: (r) => str(r.company_type) },
  { key: "industry", label: "תעשייה / ענף", ok: (r) => str(r.industry) || str(r.sector) },
  { key: "website", label: "אתר אינטרנט", ok: (r) => str(r.website) },
  { key: "sales_rep", label: "נציג מכירות", ok: (r) => str(r.sales_rep) },
  { key: "account_manager", label: "מנהל חשבון", ok: (r) => str(r.account_manager) },
  { key: "service_rep", label: "נציג שירות", ok: (r) => str(r.service_rep) },
  { key: "ops_manager", label: "מנהל תפעול", ok: (r) => str(r.ops_manager) },
  { key: "finance_manager", label: "מנהל כספים", ok: (r) => str(r.finance_manager) },
];

const SHIPMENT_CHECKS: Check[] = [
  { key: "customer", label: "לקוח", ok: (r) => str(r.customer_name) },
  { key: "shipment_kind", label: "סוג משלוח", ok: (r) => str(r.shipment_kind) },
  { key: "origin_port", label: "נמל מוצא", ok: (r) => str(r.origin_port) },
  { key: "dest_port", label: "נמל יעד", ok: (r) => str(r.dest_port) },
  { key: "airline", label: "חברת תעופה", ok: (r) => str(r.airline) },
  { key: "agent", label: "סוכן", ok: (r) => str(r.agent) },
  { key: "incoterm", label: "Incoterm", ok: (r) => str(r.incoterm) },
  { key: "depart_date", label: "תאריך יציאה / איסוף", ok: (r) => str(r.depart_date) },
  { key: "arrive_date", label: "תאריך הגעה / מסירה", ok: (r) => str(r.arrive_date) },
  { key: "total", label: "מחיר כולל", ok: (r) => num(r.total) },
  { key: "pickupAddress", label: "כתובת איסוף", ok: (_r, p) => str(p.pickupAddress) },
  { key: "deliveryAddress", label: "כתובת מסירה", ok: (_r, p) => str(p.deliveryAddress) },
  { key: "pickupContacts", label: "איש קשר באיסוף", ok: (_r, p) => arr(p.pickupContacts) },
  { key: "deliveryContacts", label: "איש קשר במסירה", ok: (_r, p) => arr(p.deliveryContacts) },
  { key: "cargoType", label: "סוג מטען", ok: (_r, p) => str(p.cargoType) },
  {
    key: "packaging",
    label: "אריזה / משטחים",
    ok: (_r, p) => arr(p.packages) || arr(p.packSelections),
  },
  {
    key: "weight",
    label: "משקל",
    ok: (_r, p) => num(Number(obj(p.weightSummary).grossWeight)),
  },
  {
    key: "pricing",
    label: "מחירים בטבלת התמחור",
    ok: (_r, p) =>
      Array.isArray(p.pricingItems) && (p.pricingItems as Row[]).some((i) => num(Number(i.price))),
  },
];

const QUOTE_CHECKS: Check[] = [
  ...SHIPMENT_CHECKS,
  { key: "routeApproved", label: "מסלול אושר", ok: (_r, p) => p.routeApproved === true },
];

const CASE_CHECKS: Check[] = [
  ...SHIPMENT_CHECKS,
  { key: "awb", label: "מספר AWB / BL", ok: (_r, p) => str(p.blNumber) || str(p.houseBlNumber) },
  { key: "courier", label: "בלדר משובץ", ok: (_r, p) => str(obj(p.critilog).courierId) },
  {
    key: "pickupIsrael",
    label: "מועד איסוף בישראל",
    ok: (_r, p) => str(obj(p.critilog).pickupIsrael),
  },
  { key: "reference", label: "אסמכתא / הפניה", ok: (_r, p) => str(p.reference) },
];

function run(checks: Check[], r: Row, extra?: Check[]): Scored {
  const all = extra ? [...checks, ...extra] : checks;
  const p = obj(r.payload);
  const missing = all.filter((c) => !c.ok(r, p)).map((c) => ({ key: c.key, label: c.label }));
  return {
    score: Math.round(((all.length - missing.length) / all.length) * 100),
    missing,
    total: all.length,
  };
}

export function scoreFile(kind: FileKind, r: Row, extra?: { hasDocuments?: boolean }): Scored {
  if (kind === "customer") return run(CUSTOMER_CHECKS, r);
  if (kind === "quote") return run(QUOTE_CHECKS, r);
  return run(CASE_CHECKS, r, [
    { key: "documents", label: "מסמכים מצורפים", ok: () => !!extra?.hasDocuments },
  ]);
}

export type FieldGap = { kind: FileKind; key: string; label: string; count: number; total: number };

export function fieldGaps(files: { kind: FileKind; missing: MissingField[] }[]): {
  gaps: FieldGap[];
  insights: { severity: "high" | "medium" | "info"; title: string; body: string }[];
} {
  const totals: Record<string, number> = {};
  const counts = new Map<string, FieldGap>();
  for (const f of files) {
    totals[f.kind] = (totals[f.kind] ?? 0) + 1;
    for (const m of f.missing) {
      const id = `${f.kind}:${m.key}`;
      const g = counts.get(id) ?? { kind: f.kind, key: m.key, label: m.label, count: 0, total: 0 };
      g.count += 1;
      counts.set(id, g);
    }
  }
  const gaps = [...counts.values()]
    .map((g) => ({ ...g, total: totals[g.kind] }))
    .sort((a, b) => b.count / b.total - a.count / a.total);
  const KIND: Record<FileKind, string> = {
    customer: "בכרטיסי לקוח",
    quote: "בהצעות מחיר",
    case: "בתיקי משלוח",
  };
  const insights = gaps
    .filter((g) => g.total >= 3 && g.count / g.total >= 0.6)
    .slice(0, 8)
    .map((g) => {
      const pct = Math.round((g.count / g.total) * 100);
      return {
        severity: (pct >= 85 ? "high" : "medium") as "high" | "medium",
        title: `"${g.label}" חסר ב-${pct}% ${KIND[g.kind]}`,
        body: `השדה ריק ב-${g.count} מתוך ${g.total}. כדאי לבדוק אם השדה לא ברור או מוסתר בטופס, להפוך אותו לשדה חובה, למלא אותו אוטומטית ממקור קיים, או להסיר אותו אם הוא לא נדרש בפועל.`,
      };
    });
  return { gaps, insights };
}
