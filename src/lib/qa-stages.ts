// Quality-assurance stages, default checklist templates and pure analytics
// helpers shared by the server functions and the UI.
import type { CasePipelineStatus } from "@/lib/operations.functions";

export type QaStageKey = "quote" | "intake" | "packing" | "pickup" | "departure" | "delivery";

export type QaTemplateItem = { key: string; label: string; required: boolean };

export type QaStage = {
  key: QaStageKey;
  label: string;
  description: string;
  /** Pipeline status that cannot be reached until this stage's checklist is complete. */
  gateBefore: CasePipelineStatus | null;
  appliesTo: "quote" | "case";
};

export const QA_STAGES: QaStage[] = [
  {
    key: "quote",
    label: "הצעת מחיר",
    description: "לפני שליחת ההצעה ללקוח",
    gateBefore: null,
    appliesTo: "quote",
  },
  {
    key: "intake",
    label: "קליטה ובדיקת נתונים",
    description: "לפני ביצוע Booking",
    gateBefore: "booked",
    appliesTo: "case",
  },
  {
    key: "packing",
    label: "אריזה והכנת משלוח",
    description: "לפני שהמשלוח מוכן לאיסוף",
    gateBefore: "ready_for_pickup",
    appliesTo: "case",
  },
  {
    key: "pickup",
    label: "איסוף והעברה למסוף",
    description: "לפני קבלה במסוף",
    gateBefore: "received_at_terminal",
    appliesTo: "case",
  },
  {
    key: "departure",
    label: "מסוף ויציאה",
    description: "לפני יציאת הטיסה",
    gateBefore: "departed",
    appliesTo: "case",
  },
  {
    key: "delivery",
    label: "הגעה ומסירה",
    description: "לפני סגירת התיק",
    gateBefore: "completed",
    appliesTo: "case",
  },
];

export const QA_STAGE_BY_KEY: Record<string, QaStage> = Object.fromEntries(
  QA_STAGES.map((s) => [s.key, s]),
);

const it = (key: string, label: string, required = true): QaTemplateItem => ({
  key,
  label,
  required,
});

export const DEFAULT_QA_TEMPLATES: Record<QaStageKey, { title: string; items: QaTemplateItem[] }> =
  {
    quote: {
      title: "בקרת הצעת מחיר",
      items: [
        it("customer_details", "פרטי הלקוח ואיש הקשר נכונים"),
        it("route", "מסלול, מוצא ויעד נכונים"),
        it("cargo", "תיאור המטען, משקל ונפח תואמים לבקשת הלקוח"),
        it("packaging", "סוג המארז ומרווח הטמפרטורה מתאימים למוצר"),
        it("pricing", 'מחירים, מטבע ומע"מ נבדקו'),
        it("validity", "תוקף ההצעה ותנאי התשלום מופיעים"),
        it("extras", "חיובים נוספים והערות מיוחדות נבדקו", false),
      ],
    },
    intake: {
      title: "בקרת קליטה ובדיקת נתונים",
      items: [
        it("details_match", "נתוני המשלוח תואמים להצעה שאושרה"),
        it("customer_approval", "אישור לקוח התקבל"),
        it("documents", "המסמכים הנדרשים התקבלו (חשבונית, רשימת אריזה ועוד)"),
        it("temp_range", "טווח הטמפרטורה ואורך השינוע אושרו"),
        it("hazmat", "נבדקה הצהרת חומרים מסוכנים / קרח יבש"),
        it("credit", "אושר אשראי ללקוח"),
        it("airline_space", "אושר מקום אצל חברת התעופה / הסוכן", false),
      ],
    },
    packing: {
      title: "בקרת אריזה והכנת משלוח",
      items: [
        it("box_type", "סוג המארז ומידותיו נכונים"),
        it("box_condition", "המארז נקי, יבש ותקין"),
        it("coolant", "חומר הקירור הוכן וכמותו נכונה"),
        it("logger", "לוגר הטמפרטורה הופעל ומספרו נרשם"),
        it("sealing", "המארז אטום ונושא תוויות נכונות"),
        it("photos", "צולמו תמונות של האריזה הסופית", false),
        it("weight", "משקל ומידות בפועל נרשמו"),
      ],
    },
    pickup: {
      title: "בקרת איסוף והעברה",
      items: [
        it("courier", "הבלדר ופרטי הרכב אומתו"),
        it("pickup_time", "זמן האיסוף נרשם"),
        it("package_count", "מספר החבילות שנאספו תואם"),
        it("condition_pickup", "מצב החבילות באיסוף תקין"),
        it("proof", "צולמה תעודת איסוף / חתימה", false),
        it("terminal_handover", "החבילות נמסרו למסוף בזמן"),
      ],
    },
    departure: {
      title: "בקרת מסוף ויציאה",
      items: [
        it("awb", "מספר AWB ופרטי הטיסה נכונים"),
        it("terminal_receipt", "התקבל אישור קבלה במסוף"),
        it("export_clear", "השחרור ליצוא הושלם"),
        it("temp_terminal", "הטמפרטורה במסוף בטווח המותר"),
        it("customer_notice", "הלקוח עודכן על יציאת הטיסה"),
      ],
    },
    delivery: {
      title: "בקרת הגעה ומסירה",
      items: [
        it("arrival", "הגעה ליעד אומתה"),
        it("customs", "שחרור המכס הושלם"),
        it("temp_data", "נתוני הלוגר נבדקו ובטווח הטמפרטורה"),
        it("pod", "התקבל אישור מסירה (POD)"),
        it("consignee", "הנמען אישר קבלה במצב תקין"),
        it("feedback", "נאסף משוב מהלקוח", false),
      ],
    },
  };

export type QaItemStatus = "unset" | "ok" | "not_ok" | "na";

export type QaCheckItem = QaTemplateItem & {
  status: QaItemStatus;
  note?: string;
  at?: string;
  by?: string;
};

export function itemsFromTemplate(items: QaTemplateItem[]): QaCheckItem[] {
  return items.map((i) => ({ ...i, status: "unset" as QaItemStatus }));
}

/** Items still blocking completion: required items that are not ok / n/a. */
export function blockingItems(items: QaCheckItem[]): QaCheckItem[] {
  return items.filter((i) => i.required && i.status !== "ok" && i.status !== "na");
}

/** Pipeline stages crossed by moving from `from` to `to` (forward moves only). */
export function crossedGates(
  order: CasePipelineStatus[],
  from: CasePipelineStatus,
  to: CasePipelineStatus,
): QaStage[] {
  const fi = order.indexOf(from);
  const ti = order.indexOf(to);
  if (to === "cancelled" || ti <= fi) return [];
  return QA_STAGES.filter((s) => {
    if (!s.gateBefore) return false;
    const gi = order.indexOf(s.gateBefore);
    return fi < gi && gi <= ti;
  });
}

export type QaStageStats = {
  stage: QaStageKey;
  total: number;
  completed: number;
  avgHoursToComplete: number | null;
  openOver48h: number;
  failedItems: { label: string; count: number }[];
  alwaysOkItems: { label: string; samples: number }[];
  naHeavyItems: { label: string; rate: number }[];
};

export type QaInsight = { severity: "high" | "medium" | "info"; title: string; body: string };

/** Deterministic findings from the stats; the AI pass builds on the same data. */
export function buildRuleInsights(stats: QaStageStats[]): QaInsight[] {
  const out: QaInsight[] = [];
  for (const s of stats) {
    const label = QA_STAGE_BY_KEY[s.stage]?.label ?? s.stage;
    if (s.total === 0) continue;
    const rate = s.completed / s.total;
    if (s.total >= 5 && rate < 0.7) {
      out.push({
        severity: "high",
        title: `שיעור השלמה נמוך בשלב "${label}"`,
        body: `רק ${Math.round(rate * 100)}% מהצ'קליסטים (${s.completed} מתוך ${s.total}) הושלמו. כדאי לבדוק אם הסעיפים ארוכים מדי או שהשלב מדולג.`,
      });
    }
    if (s.openOver48h > 0) {
      out.push({
        severity: "medium",
        title: `צ'קליסטים פתוחים מעל 48 שעות בשלב "${label}"`,
        body: `${s.openOver48h} צ'קליסטים נשארו פתוחים יותר מ-48 שעות ללא השלמה.`,
      });
    }
    const top = s.failedItems[0];
    if (top && top.count >= 2) {
      out.push({
        severity: "high",
        title: `ליקוי חוזר: ${top.label}`,
        body: `הסעיף סומן "לא תקין" ${top.count} פעמים בשלב "${label}". מומלץ לבדוק את שורש הבעיה ולשקול בקרה מונעת מוקדם יותר בתהליך.`,
      });
    }
    if (s.avgHoursToComplete !== null && s.avgHoursToComplete > 24) {
      out.push({
        severity: "info",
        title: `זמן השלמה ארוך בשלב "${label}"`,
        body: `משך ההשלמה הממוצע הוא ${s.avgHoursToComplete.toFixed(1)} שעות.`,
      });
    }
    for (const a of s.alwaysOkItems.slice(0, 2)) {
      out.push({
        severity: "info",
        title: `סעיף שתמיד תקין: ${a.label}`,
        body: `הסעיף סומן "תקין" בכל ${a.samples} הבדיקות בשלב "${label}". אפשר לשקול להפוך אותו לא-חובה או לאחד עם סעיף אחר כדי לקצר את התהליך.`,
      });
    }
    for (const n of s.naHeavyItems.slice(0, 2)) {
      out.push({
        severity: "info",
        title: `סעיף שלרוב לא רלוונטי: ${n.label}`,
        body: `הסעיף סומן "לא רלוונטי" ב-${Math.round(n.rate * 100)}% מהמקרים בשלב "${label}". כדאי להציג אותו רק לסוגי משלוח שבהם הוא נדרש.`,
      });
    }
  }
  return out;
}
