import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMyOrganization } from "@/lib/admin.functions";
import { useOrgLogo } from "@/hooks/use-org-logo";

// ============================================================
// Mayan Worldwide Logistics (MAYAN TTC) quotation layout.
// Mirrors the PDF quotations Mayan issues today: a branded header,
// dark title bar (number / date / validity / customer reference),
// "quote for" + "prepared by" cards, route strip, proposed-solution
// and shipment-detail cards, charges tables per currency (foreign
// charges up to the destination airport with 0% VAT, local Israeli
// charges with 18% VAT), numbered terms, approval box and footer.
// Used only for the organization whose name contains "mayan".
// ============================================================

const BRAND_ORANGE = "#e8751a";
const BRAND_INK = "#222222";
const VALUE_BLUE = "#1f3a93";
const ISRAEL_VAT_RATE = 0.18;

const MAYAN_PROFILE = {
  title: "MAYAN TTC · Mayan Worldwide Logistics",
  codePrefix: "MAYAN-TTC-Q",
  legalName: "Mayan Logistics (1977) Ltd. · MAYAN TTC",
  headOffice: "2 HaYarkon St., Allied Tower, Bnei Brak",
  warehouse: "11 HaLahav St., Unit A26, Holon",
  phone: "053-5464161",
  contactName: "Yaniv Abitan",
  contactEmail: "yaniva@mayan.co.il",
  terms: [
    "ההצעה מבוססת על הכמות, המשקל, המידות ודרישות הטמפרטורה שצוינו במסמך זה. שינוי בפרטי המשלוח עשוי לשנות את התמחור.",
    "ההובלה האווירית בתעריף קבוע למשלוח, בכפוף למקום פנוי ולאישור חברת התעופה בעת ההזמנה.",
    "התעריפים עשויים להשתנות עד לאישור ההזמנה. נדרש אישור הזמנה מראש לתיאום האיסוף והאריזה.",
    "אריזת קרח יבש היא הגנה פסיבית. שמירת הטמפרטורה תלויה בתנאי השינוע ובזמן המעבר שיאושר בעת ההזמנה.",
    "לא כלול אלא אם צוין: אחסנה במוצא מעבר ליומיים; מכסים, מע״מ ומסים ביבוא; אישורי משרד הבריאות והיתרי יבוא אחרים (באחריות היבואן); בדיקות; ביטוח מטען; זמני המתנה. שירותים נוספים טעונים אישור מראש ויחויבו לפי עלות בתוספת דמי טיפול.",
    "השולח והיבואן אחראים למסמכים מסחריים מדויקים ולאישור שהסחורה אינה מכילה גורמים מזיקים.",
    "האחריות מוגבלת בהתאם לתנאי הסחר הסטנדרטיים של מאיין ולאמנות הבינלאומיות החלות (אמנת מונטריאול להובלה אווירית). מומלץ ביטוח מטען, וניתן לקבלו לפי בקשה.",
    "ההובלה הבינלאומית וחיובי המוצא מתומחרים במטבע הצוין, ללא מע״מ. החיובים המקומיים בישראל מתומחרים בשקלים ובתוספת מע״מ (18%). חיובים במטבע חוץ ישולמו בשקלים לפי השער היציג של בנק ישראל המצוין בחשבונית, אלא אם סוכם אחרת בכתב.",
    "זמני המעבר הם הערכה בלבד; תנאים אזוריים עלולים לגרום לעיכובים.",
    "כל השירותים ניתנים על ידי Mayan Logistics (1977) Ltd. בהתאם לתנאי הסחר הסטנדרטיים שלה.",
  ],
};

/** True when the signed-in user's organization should use the Mayan layout. */
export function useIsMayanTemplate(): boolean {
  const getOrgFn = useServerFn(getMyOrganization);
  const { data } = useQuery({
    queryKey: ["my-organization"],
    queryFn: () => getOrgFn(),
    staleTime: 5 * 60 * 1000,
  });
  return !!data && /mayan/i.test(data.name);
}

export type MayanChargeRow = {
  id: string;
  group: string;
  label: string;
  note: string;
  basis: string;
  qty: number;
  unitPrice: number;
  total: number;
  currency: string;
};

export type MayanQuoteData = {
  quoteCode: string;
  revision: string;
  createdAt: string;
  validUntil: string;
  customerRef: string;
  customerName: string;
  customerContact: { name: string; phone: string; email: string } | null;
  accountManager: { name: string; email: string } | null;
  origin: string;
  destination: string;
  destPortCode: string;
  solution: { label: string; value: string }[];
  shipment: { label: string; value: string }[];
  charges: MayanChargeRow[];
  showRoute: boolean;
  showShipment: boolean;
  showCosts: boolean;
  showTerms: boolean;
};

const CURRENCY_SYMBOL: Record<string, string> = { EUR: "€", USD: "$", GBP: "£" };

function fmtNum(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function rate(n: number, currency: string) {
  const sym = CURRENCY_SYMBOL[currency];
  return sym ? `${sym}${fmtNum(n)}` : `${currency} ${fmtNum(n)}`;
}
function fmtDateSlash(s: string) {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("en-GB");
}

function CardTitle({ children }: { children: ReactNode }) {
  return (
    <div
      className="mb-3 inline-block border-b-2 pb-1 text-sm font-bold"
      style={{ borderColor: BRAND_ORANGE }}
    >
      {children}
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-3 py-1 text-[12.5px]">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={mono ? "font-mono text-[12px]" : "font-medium"}
        style={{ color: VALUE_BLUE }}
        dir="auto"
      >
        {value}
      </span>
    </div>
  );
}

function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h2 className="mb-3 flex items-center gap-2 text-base font-bold">
      <span className="inline-block h-5 w-1.5 rounded-sm" style={{ background: BRAND_ORANGE }} />
      {children}
    </h2>
  );
}

function ChargesTable({
  title,
  rows,
  currency,
  vatRate,
  vatLabel,
  totalLabel,
  footnote,
}: {
  title: string;
  rows: MayanChargeRow[];
  currency: string;
  vatRate: number;
  vatLabel: string;
  totalLabel: string;
  footnote?: string;
}) {
  const subtotal = rows.reduce((s, r) => s + r.total, 0);
  const vat = subtotal * vatRate;
  const total = subtotal + vat;
  let lastGroup: string | null = null;
  return (
    <div className="mb-8" style={{ breakInside: "avoid" }}>
      <SectionHeading>{title}</SectionHeading>
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="text-white" style={{ background: BRAND_INK }}>
            <th className="px-3 py-2 text-right font-semibold">חיוב</th>
            <th className="px-3 py-2 text-right font-semibold">בסיס</th>
            <th className="px-3 py-2 text-right font-semibold">תעריף</th>
            <th className="px-3 py-2 text-right font-semibold">כמות</th>
            <th className="px-3 py-2 text-right font-semibold">סכום</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const showGroup = r.group && r.group !== lastGroup;
            lastGroup = r.group || lastGroup;
            return (
              <FragmentRow
                key={r.id}
                group={showGroup ? r.group : ""}
                row={r}
                currency={currency}
              />
            );
          })}
        </tbody>
      </table>
      <div className="mt-2 ms-auto w-full max-w-sm text-[12.5px]">
        <div className="flex justify-between border-b py-1.5">
          <span className="text-muted-foreground">מטבע</span>
          <span className="font-semibold" style={{ color: VALUE_BLUE }}>
            {currency}
          </span>
        </div>
        <div className="flex justify-between border-b py-1.5">
          <span className="text-muted-foreground">סכום ביניים</span>
          <span className="font-semibold" style={{ color: VALUE_BLUE }}>
            {fmtNum(subtotal)}
          </span>
        </div>
        <div className="flex justify-between border-b py-1.5">
          <span className="text-muted-foreground">{vatLabel}</span>
          <span className="font-semibold" style={{ color: VALUE_BLUE }}>
            {fmtNum(vat)}
          </span>
        </div>
        <div
          className="flex justify-between border-t-2 py-2 text-sm font-bold"
          style={{ borderColor: BRAND_INK }}
        >
          <span>{totalLabel}</span>
          <span className="font-mono">
            {currency} {fmtNum(total)}
          </span>
        </div>
      </div>
      {footnote ? <p className="mt-1 text-[11px] text-muted-foreground">{footnote}</p> : null}
    </div>
  );
}

function FragmentRow({
  group,
  row,
  currency,
}: {
  group: string;
  row: MayanChargeRow;
  currency: string;
}) {
  return (
    <>
      {group ? (
        <tr>
          <td
            colSpan={5}
            className="bg-muted/40 px-3 py-1.5 text-[12px] font-semibold text-muted-foreground"
          >
            {group}
          </td>
        </tr>
      ) : null}
      <tr className="border-b align-top">
        <td className="px-3 py-2.5">
          <div className="font-semibold" style={{ color: VALUE_BLUE }}>
            {row.label}
          </div>
          {row.note ? (
            <div className="mt-0.5 text-[11px] text-muted-foreground">{row.note}</div>
          ) : null}
        </td>
        <td className="px-3 py-2.5 font-medium" style={{ color: VALUE_BLUE }}>
          {row.basis || "למשלוח"}
        </td>
        <td className="px-3 py-2.5 font-mono font-semibold" style={{ color: VALUE_BLUE }}>
          {row.unitPrice ? rate(row.unitPrice, currency) : "—"}
        </td>
        <td className="px-3 py-2.5 font-mono font-semibold" style={{ color: VALUE_BLUE }}>
          {row.qty || "—"}
        </td>
        <td className="px-3 py-2.5 font-mono font-bold" style={{ color: VALUE_BLUE }}>
          {fmtNum(row.total)}
        </td>
      </tr>
    </>
  );
}

export function MayanQuoteDocument({ data }: { data: MayanQuoteData }) {
  const orgLogo = useOrgLogo();
  const P = MAYAN_PROFILE;
  const foreignCurrencies = Array.from(
    new Set(data.charges.filter((c) => c.currency !== "ILS").map((c) => c.currency)),
  );
  const ilsRows = data.charges.filter((c) => c.currency === "ILS");
  const contactName = data.accountManager?.name || P.contactName;
  const contactEmail = data.accountManager?.email || P.contactEmail;

  const header = (
    <div className="mb-5">
      <div
        className="flex items-center justify-between gap-4 border-b-2 pb-3"
        style={{ borderColor: BRAND_ORANGE }}
      >
        <div className="flex h-14 w-36 items-center">
          {orgLogo ? (
            <img src={orgLogo} alt="" className="max-h-14 max-w-full object-contain" />
          ) : null}
        </div>
        <div className="text-center">
          <div className="text-lg font-extrabold" dir="ltr">
            {P.title}
          </div>
          <div className="font-mono text-[11px] text-muted-foreground" dir="ltr">
            {P.codePrefix} · {data.quoteCode || "—"}
            {data.revision ? ` · Rev ${data.revision}` : ""} ·{" "}
            {fmtDateSlash(data.createdAt).replace(/\//g, ".")}
          </div>
        </div>
        <div className="text-end leading-tight" dir="ltr">
          <div className="text-xl font-black tracking-tight" style={{ color: BRAND_ORANGE }}>
            MAYAN TTC
          </div>
          <div className="text-[9px] font-bold tracking-wide text-muted-foreground">
            TEMP &amp; TIME CRITICAL
          </div>
        </div>
      </div>
    </div>
  );

  const footer = (
    <div className="mt-6 border-t pt-3 text-[11px] leading-relaxed text-muted-foreground" dir="ltr">
      <div>
        {P.legalName.split(" · ")[0]} ·{" "}
        <b className="text-foreground">MAYAN TTC – Temp &amp; Time Critical</b>
      </div>
      <div>
        Head office: {P.headOffice} · Warehouse: {P.warehouse}
      </div>
      <div>
        Contact: <b className="text-foreground">{contactName}</b> · {P.phone} · {contactEmail}
      </div>
    </div>
  );

  return (
    <div
      dir="rtl"
      className="mx-auto max-w-[820px] rounded-lg border bg-card p-8 text-[13px] shadow-sm print:border-0 print:p-0 print:shadow-none"
    >
      {/* ---------- Page 1 ---------- */}
      {header}

      <div
        className="mb-5 flex items-center justify-between rounded-lg px-6 py-4 text-white"
        style={{ background: BRAND_INK }}
      >
        <div>
          <div className="text-3xl font-extrabold leading-none">הצעת מחיר</div>
          <div className="mt-1 text-[11px]" style={{ color: BRAND_ORANGE }}>
            Quotation
          </div>
        </div>
        <div className="flex gap-8 text-end" dir="rtl">
          {[
            ["מס' הצעה", data.quoteCode || "—", true],
            ["תאריך", fmtDateSlash(data.createdAt), true],
            ["בתוקף עד", data.validUntil, true],
            ["האסמכתא שלכם", data.customerRef || "—", false],
          ].map(([label, value, mono]) => (
            <div key={String(label)}>
              <div className="text-[10px] text-white/60">{label}</div>
              <div
                className={`text-sm font-semibold ${mono ? "font-mono" : ""}`}
                style={String(label) === "האסמכתא שלכם" ? { color: BRAND_ORANGE } : undefined}
              >
                {value}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-4" style={{ breakInside: "avoid" }}>
        <div className="rounded-lg border p-4">
          <CardTitle>הצעה עבור</CardTitle>
          <InfoRow label="חברה" value={data.customerName || "—"} />
          {data.customerContact?.name ? (
            <InfoRow label="איש קשר" value={data.customerContact.name} />
          ) : null}
          {data.customerContact?.phone ? (
            <InfoRow label="טלפון" value={data.customerContact.phone} mono />
          ) : null}
          {data.customerContact?.email ? (
            <InfoRow label="דוא״ל" value={data.customerContact.email} mono />
          ) : null}
        </div>
        <div className="rounded-lg border p-4">
          <CardTitle>הוכן על ידי</CardTitle>
          <InfoRow label="חברה" value={P.legalName} />
          <InfoRow label="איש קשר" value={contactName} />
          <InfoRow label="דוא״ל / טלפון" value={`${contactEmail} · ${P.phone}`} mono />
        </div>
      </div>

      {data.showRoute && (
        <div
          className="mb-4 flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3"
          style={{ breakInside: "avoid" }}
        >
          <div>
            <div className="text-[10px] text-muted-foreground">מוצא</div>
            <div className="text-sm font-bold" style={{ color: VALUE_BLUE }}>
              {data.origin || "—"}
            </div>
          </div>
          <div className="flex-1 px-6 text-center text-xs tracking-[0.3em] text-muted-foreground">
            - - - - <span className="inline-block -scale-x-100">✈</span> - - - -
          </div>
          <div className="text-end">
            <div className="text-[10px] text-muted-foreground">יעד</div>
            <div className="text-sm font-bold" style={{ color: VALUE_BLUE }}>
              {data.destination || "—"}
            </div>
          </div>
        </div>
      )}

      {(data.solution.length > 0 || (data.showShipment && data.shipment.length > 0)) && (
        <div className="mb-2 grid grid-cols-2 gap-4" style={{ breakInside: "avoid" }}>
          {data.showShipment && data.shipment.length > 0 && (
            <div className="rounded-lg border p-4">
              <CardTitle>פרטי המשלוח</CardTitle>
              {data.shipment.map((r) => (
                <InfoRow key={r.label} label={r.label} value={r.value} />
              ))}
            </div>
          )}
          {data.solution.length > 0 && (
            <div
              className="rounded-lg border p-4"
              style={{ background: "#fff7ee", borderColor: "#f3d9bd" }}
            >
              <CardTitle>הפתרון המוצע</CardTitle>
              {data.solution.map((r) => (
                <InfoRow key={r.label} label={r.label} value={r.value} />
              ))}
            </div>
          )}
        </div>
      )}

      {footer}

      {/* ---------- Page 2 ---------- */}
      {data.showCosts && (
        <div style={{ breakBefore: "page" }} className="pt-6 print:pt-0">
          {header}
          {foreignCurrencies.map((cur) => (
            <ChargesTable
              key={cur}
              title={`חיובים · הובלה אווירית עד נמל התעופה ${data.destPortCode}`.trim()}
              rows={data.charges.filter((c) => c.currency === cur)}
              currency={cur}
              vatRate={0}
              vatLabel="0% מע״מ (הובלה בינלאומית)"
              totalLabel="סה״כ עד נמל התעופה"
            />
          ))}
          {ilsRows.length > 0 && (
            <ChargesTable
              title="חיובים מקומיים · ישראל"
              rows={ilsRows}
              currency="ILS"
              vatRate={ISRAEL_VAT_RATE}
              vatLabel="מע״מ 18%"
              totalLabel="סה״כ חיובים מקומיים"
            />
          )}
          {data.charges.length === 0 && (
            <div className="rounded-lg border p-4 text-sm text-muted-foreground">
              אין שורות תמחור להצעה זו.
            </div>
          )}
        </div>
      )}

      {data.showTerms && (
        <div className="mt-2 grid grid-cols-[1fr_260px] gap-4" style={{ breakInside: "avoid" }}>
          <div className="rounded-lg border p-4">
            <CardTitle>תנאים</CardTitle>
            <ol className="list-decimal space-y-1 ps-4 text-[11.5px] leading-relaxed text-muted-foreground">
              {P.terms.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ol>
            <p className="mt-2 text-[11.5px] font-medium">
              ההצעה בתוקף עד {data.validUntil}, בכפוף לאמור לעיל.
            </p>
          </div>
          <div className="rounded-lg border p-4">
            <CardTitle>אישור</CardTitle>
            {["שם", "חברה", "חתימה", "תאריך"].map((l) => (
              <div key={l} className="mb-4 grid grid-cols-[60px_1fr] items-end gap-2 text-[12.5px]">
                <span className="text-muted-foreground">{l}</span>
                <span className="h-6 border-b border-foreground/40" />
              </div>
            ))}
            <p className="text-[11px] text-muted-foreground">
              להזמנה, יש לחתום ולהחזיר הצעה זו או לאשר בדוא״ל.
            </p>
          </div>
        </div>
      )}

      {data.showCosts && footer}
    </div>
  );
}
