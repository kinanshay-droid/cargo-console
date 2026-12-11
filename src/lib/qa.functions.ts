import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CASE_PIPELINE_STATUS_ORDER } from "@/lib/operations.functions";
import { QA_TRACK_FROM, fieldGaps, scoreFile, type FileKind } from "@/lib/qa-completeness";
import {
  DEFAULT_QA_TEMPLATES,
  QA_STAGE_BY_KEY,
  QA_STAGES,
  blockingItems,
  buildRuleInsights,
  itemsFromTemplate,
  type QaCheckItem,
  type QaItemStatus,
  type QaStageKey,
  type QaStageStats,
  type QaTemplateItem,
} from "@/lib/qa-stages";

type Ctx = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any;
  userId: string;
};

async function getOrgId({ supabase, userId }: Ctx): Promise<string> {
  const { data, error } = await supabase
    .from("profiles")
    .select("organization_id")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  if (!data?.organization_id) throw new Error("User has no organization");
  return data.organization_id as string;
}

function assertStage(stage: unknown): QaStageKey {
  if (typeof stage !== "string" || !QA_STAGE_BY_KEY[stage]) throw new Error("שלב לא חוקי");
  return stage as QaStageKey;
}

function cleanItems(items: unknown): QaTemplateItem[] {
  if (!Array.isArray(items)) throw new Error("items is required");
  const seen = new Set<string>();
  const out: QaTemplateItem[] = [];
  for (const raw of items) {
    const r = raw as Partial<QaTemplateItem>;
    const label = String(r.label ?? "")
      .trim()
      .slice(0, 200);
    if (!label) continue;
    let key = String(r.key ?? "").trim() || `i_${Math.random().toString(36).slice(2, 8)}`;
    while (seen.has(key)) key = `${key}_${Math.random().toString(36).slice(2, 4)}`;
    seen.add(key);
    out.push({ key, label, required: r.required !== false });
  }
  if (out.length === 0) throw new Error("יש להגדיר לפחות סעיף אחד");
  return out;
}

type TemplateRow = { stage: string; title: string; items: QaTemplateItem[] };

async function loadTemplates(supabase: Ctx["supabase"]) {
  const { data, error } = await supabase.from("qa_templates").select("stage, title, items");
  if (error) throw error;
  const custom = new Map<string, TemplateRow>((data ?? []).map((r: TemplateRow) => [r.stage, r]));
  return QA_STAGES.map((s) => {
    const c = custom.get(s.key);
    return {
      stage: s.key,
      title: c?.title || DEFAULT_QA_TEMPLATES[s.key].title,
      items: (c?.items?.length ? c.items : DEFAULT_QA_TEMPLATES[s.key].items) as QaTemplateItem[],
      isCustom: !!c,
    };
  });
}

export const listQaTemplates = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => loadTemplates(context.supabase));

export const saveQaTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { stage: QaStageKey; title: string; items: QaTemplateItem[] }) => ({
    stage: assertStage(input?.stage),
    title: String(input?.title ?? "")
      .trim()
      .slice(0, 120),
    items: cleanItems(input?.items),
  }))
  .handler(async ({ data, context }) => {
    const organization_id = await getOrgId(context);
    const { error } = await context.supabase.from("qa_templates").upsert(
      {
        organization_id,
        stage: data.stage,
        title: data.title,
        items: data.items,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "organization_id,stage" },
    );
    if (error) throw new Error("השמירה נכשלה. רק מנהל ארגון יכול לערוך תבניות.");
    return { ok: true };
  });

export const resetQaTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { stage: QaStageKey }) => ({ stage: assertStage(input?.stage) }))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("qa_templates").delete().eq("stage", data.stage);
    if (error) throw new Error("האיפוס נכשל. רק מנהל ארגון יכול לערוך תבניות.");
    return { ok: true };
  });

export const getQaSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("qa_settings")
      .select("enforce_gates")
      .maybeSingle();
    return { enforceGates: data ? data.enforce_gates !== false : true };
  });

export const saveQaSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { enforceGates: boolean }) => ({ enforceGates: !!input?.enforceGates }))
  .handler(async ({ data, context }) => {
    const organization_id = await getOrgId(context);
    const { error } = await context.supabase.from("qa_settings").upsert({
      organization_id,
      enforce_gates: data.enforceGates,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error("השמירה נכשלה. רק מנהל ארגון יכול לשנות הגדרות.");
    return { ok: true };
  });

type CheckRow = {
  id: string;
  case_id: string | null;
  quote_id: string | null;
  stage: string;
  items: QaCheckItem[];
  completed_at: string | null;
  completed_by_name: string | null;
  created_at: string;
};

type Target = { caseId?: string; quoteId?: string };

function targetOf(input: Target): { column: "case_id" | "quote_id"; id: string } {
  if (input?.caseId) return { column: "case_id", id: String(input.caseId) };
  if (input?.quoteId) return { column: "quote_id", id: String(input.quoteId) };
  throw new Error("caseId or quoteId is required");
}

/** Returns every applicable stage for a case/quote with its filled-in check (null if not started). */
export const getQaForTarget = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: Target) => {
    targetOf(input);
    return input;
  })
  .handler(async ({ data, context }) => {
    const t = targetOf(data);
    const [templates, checksRes, settings] = await Promise.all([
      loadTemplates(context.supabase),
      context.supabase
        .from("qa_checks")
        .select("id, case_id, quote_id, stage, items, completed_at, completed_by_name, created_at")
        .eq(t.column, t.id),
      context.supabase.from("qa_settings").select("enforce_gates").maybeSingle(),
    ]);
    if (checksRes.error) throw checksRes.error;
    const checks = (checksRes.data ?? []) as CheckRow[];
    const wanted = t.column === "case_id" ? "case" : "quote";
    return {
      enforceGates: settings.data ? settings.data.enforce_gates !== false : true,
      stages: QA_STAGES.filter((s) => s.appliesTo === wanted).map((s) => ({
        stage: s.key,
        label: s.label,
        description: s.description,
        gateBefore: s.gateBefore,
        template: templates.find((x) => x.stage === s.key)!,
        check: checks.find((c) => c.stage === s.key) ?? null,
      })),
    };
  });

export const saveQaCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      caseId?: string;
      quoteId?: string;
      stage: QaStageKey;
      items: { key: string; status: QaItemStatus; note?: string }[];
      complete?: boolean;
    }) => {
      targetOf(input);
      assertStage(input?.stage);
      if (!Array.isArray(input?.items)) throw new Error("items is required");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const organization_id = await getOrgId(context);
    const t = targetOf(data);

    const templates = await loadTemplates(supabase);
    const template = templates.find((x) => x.stage === data.stage)!;

    const { data: existingRow, error: exErr } = await supabase
      .from("qa_checks")
      .select("id, items, completed_at")
      .eq(t.column, t.id)
      .eq("stage", data.stage)
      .maybeSingle();
    if (exErr) throw exErr;

    // The items snapshot is created once from the template; later edits to
    // the template do not rewrite an existing check.
    const base: QaCheckItem[] =
      (existingRow?.items as QaCheckItem[] | undefined) ?? itemsFromTemplate(template.items);
    const { data: profile } = await supabase
      .from("profiles")
      .select("full_name")
      .eq("id", userId)
      .maybeSingle();
    const who = (profile?.full_name as string | undefined) || "";
    const now = new Date().toISOString();
    const incoming = new Map(data.items.map((i) => [i.key, i]));
    const merged: QaCheckItem[] = base.map((b) => {
      const n = incoming.get(b.key);
      if (!n) return b;
      const status: QaItemStatus = ["unset", "ok", "not_ok", "na"].includes(n.status)
        ? n.status
        : "unset";
      const note = (n.note ?? "").toString().slice(0, 500);
      const changed = status !== b.status || note !== (b.note ?? "");
      return { ...b, status, note, at: changed ? now : b.at, by: changed ? who : b.by };
    });

    let completed_at: string | null = null;
    let completed_by: string | null = null;
    let completed_by_name: string | null = null;
    if (data.complete) {
      const open = blockingItems(merged);
      if (open.length > 0) {
        throw new Error(
          `לא ניתן להשלים: ${open.length} סעיפי חובה עדיין פתוחים או מסומנים כלא תקינים.`,
        );
      }
      completed_at = now;
      completed_by = userId;
      completed_by_name = who;
    }

    const row = {
      organization_id,
      [t.column]: t.id,
      stage: data.stage,
      items: merged,
      completed_at,
      completed_by,
      completed_by_name,
      updated_at: now,
    };
    if (existingRow) {
      const { error } = await supabase
        .from("qa_checks")
        .update(row as never)
        .eq("id", existingRow.id);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("qa_checks").insert(row as never);
      if (error) throw error;
    }
    return { ok: true, completed: !!completed_at };
  });

/** Reopens a completed checklist (e.g. after a correction). */
export const reopenQaCheck = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: Target & { stage: QaStageKey }) => {
    targetOf(input);
    assertStage(input?.stage);
    return input;
  })
  .handler(async ({ data, context }) => {
    const t = targetOf(data);
    const { error } = await context.supabase
      .from("qa_checks")
      .update({
        completed_at: null,
        completed_by: null,
        completed_by_name: null,
        updated_at: new Date().toISOString(),
      })
      .eq(t.column, t.id)
      .eq("stage", data.stage);
    if (error) throw error;
    return { ok: true };
  });

const DAY = 86400000;

function computeStats(rows: CheckRow[]): QaStageStats[] {
  return QA_STAGES.map((s) => {
    const list = rows.filter((r) => r.stage === s.key);
    const done = list.filter((r) => r.completed_at);
    const hours = done.map(
      (r) => (new Date(r.completed_at!).getTime() - new Date(r.created_at).getTime()) / 3600000,
    );
    const failed = new Map<string, number>();
    const okCount = new Map<string, { ok: number; total: number; na: number }>();
    for (const r of list) {
      for (const i of r.items ?? []) {
        if (i.status === "not_ok") failed.set(i.label, (failed.get(i.label) ?? 0) + 1);
        if (i.status !== "unset") {
          const c = okCount.get(i.label) ?? { ok: 0, total: 0, na: 0 };
          c.total += 1;
          if (i.status === "ok") c.ok += 1;
          if (i.status === "na") c.na += 1;
          okCount.set(i.label, c);
        }
      }
    }
    return {
      stage: s.key,
      total: list.length,
      completed: done.length,
      avgHoursToComplete: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
      openOver48h: list.filter(
        (r) => !r.completed_at && Date.now() - new Date(r.created_at).getTime() > 2 * DAY,
      ).length,
      failedItems: [...failed.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5),
      alwaysOkItems: [...okCount.entries()]
        .filter(([, c]) => c.total >= 10 && c.ok === c.total)
        .map(([label, c]) => ({ label, samples: c.total })),
      naHeavyItems: [...okCount.entries()]
        .filter(([, c]) => c.total >= 8 && c.na / c.total >= 0.5)
        .map(([label, c]) => ({ label, rate: c.na / c.total })),
    };
  });
}

async function loadRecentChecks(supabase: Ctx["supabase"]): Promise<CheckRow[]> {
  const since = new Date(Date.now() - 180 * DAY).toISOString();
  const { data, error } = await supabase
    .from("qa_checks")
    .select("id, case_id, quote_id, stage, items, completed_at, completed_by_name, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) throw error;
  return (data ?? []) as CheckRow[];
}

export const getQaOverview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const rows = await loadRecentChecks(context.supabase);
    const stats = computeStats(rows);

    const caseIds = [...new Set(rows.map((r) => r.case_id).filter((x): x is string => !!x))].slice(
      0,
      300,
    );
    const quoteIds = [
      ...new Set(rows.map((r) => r.quote_id).filter((x): x is string => !!x)),
    ].slice(0, 300);
    const [casesRes, quotesRes, insightsRes] = await Promise.all([
      caseIds.length
        ? context.supabase.from("operations_cases").select("id, case_code").in("id", caseIds)
        : Promise.resolve({ data: [] as { id: string; case_code: string }[] }),
      quoteIds.length
        ? context.supabase.from("quotes").select("id, quote_code").in("id", quoteIds)
        : Promise.resolve({ data: [] as { id: string; quote_code: string }[] }),
      context.supabase
        .from("qa_insights")
        .select("id, source, severity, title, body, status, created_at")
        .eq("status", "open")
        .order("created_at", { ascending: false })
        .limit(30),
    ]);
    const caseCode = new Map<string, string>(
      (casesRes.data ?? []).map((c: { id: string; case_code: string }) => [c.id, c.case_code]),
    );
    const quoteCode = new Map<string, string>(
      (quotesRes.data ?? []).map((c: { id: string; quote_code: string }) => [c.id, c.quote_code]),
    );

    const checks = rows.map((r) => {
      const failed = (r.items ?? []).filter((i) => i.status === "not_ok");
      const answered = (r.items ?? []).filter((i) => i.status !== "unset").length;
      return {
        id: r.id,
        stage: r.stage,
        caseId: r.case_id,
        quoteId: r.quote_id,
        code: r.case_id ? (caseCode.get(r.case_id) ?? "") : (quoteCode.get(r.quote_id ?? "") ?? ""),
        completedAt: r.completed_at,
        completedBy: r.completed_by_name,
        createdAt: r.created_at,
        total: (r.items ?? []).length,
        answered,
        failed: failed.map((i) => ({ key: i.key, label: i.label, note: i.note ?? "" })),
        openRequired: blockingItems(r.items ?? []).length,
      };
    });

    const weekMs = 7 * DAY;
    const trend = Array.from({ length: 8 }, (_, n) => {
      const end = Date.now() - (7 - n) * weekMs;
      const start = end - weekMs;
      const inWeek = rows.filter((r) => {
        const c = new Date(r.created_at).getTime();
        return c > start && c <= end;
      });
      return {
        weekStart: new Date(start).toISOString(),
        opened: inWeek.length,
        completed: inWeek.filter((r) => r.completed_at).length,
        withDeviations: inWeek.filter((r) => (r.items ?? []).some((i) => i.status === "not_ok"))
          .length,
      };
    });
    const { data: capaRows } = await context.supabase.from("qa_capa").select("status, due_date");
    const today = new Date().toISOString().slice(0, 10);
    const capaOpen = (capaRows ?? []).filter((c: { status: string }) => c.status !== "done");
    const capaOverdue = capaOpen.filter(
      (c: { due_date: string | null }) => c.due_date && c.due_date < today,
    ).length;

    return {
      trend,
      capa: { open: capaOpen.length, overdue: capaOverdue },
      stats,
      ruleInsights: buildRuleInsights(stats),
      savedInsights: (insightsRes.data ?? []) as {
        id: string;
        source: string;
        severity: string;
        title: string;
        body: string;
        status: string;
        created_at: string;
      }[],
      checks: checks.slice(0, 200),
    };
  });

export const generateQaAiInsights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const organization_id = await getOrgId(context);
    const rows = await loadRecentChecks(context.supabase);
    const stats = computeStats(rows).map((s) => ({
      ...s,
      stage: QA_STAGE_BY_KEY[s.stage]?.label ?? s.stage,
    }));
    const { requestQaSuggestions } = await import("@/lib/qa-ai.server");
    let fileGaps: unknown = [];
    try {
      const files = await loadTrackedFiles(context.supabase);
      const g = fieldGaps(files);
      fileGaps = {
        filesTracked: files.length,
        avgCompleteness: files.length
          ? Math.round(files.reduce((a, f) => a + f.dataScore, 0) / files.length)
          : null,
        mostMissingFields: g.gaps.slice(0, 12).map((x) => ({
          type: x.kind,
          field: x.label,
          missingIn: `${x.count}/${x.total}`,
        })),
      };
    } catch {
      /* file tracking is optional input */
    }
    if (rows.length < 3 && (fileGaps as { filesTracked?: number }).filesTracked === undefined) {
      throw new Error("אין עדיין מספיק נתונים. יש למלא לפחות כמה צ'קליסטים לפני הפקת הצעות.");
    }
    if (rows.length < 3 && ((fileGaps as { filesTracked?: number }).filesTracked ?? 0) < 3) {
      throw new Error("אין עדיין מספיק נתונים. יש לפתוח לפחות כמה תיקים או הצעות לפני הפקת הצעות.");
    }
    const suggestions = await requestQaSuggestions({
      checklistStats: stats,
      fileCompleteness: fileGaps,
    });
    if (suggestions.length) {
      const { error } = await context.supabase.from("qa_insights").insert(
        suggestions.map((s) => ({
          organization_id,
          source: "ai",
          severity: s.severity,
          title: s.title,
          body: s.body,
        })),
      );
      if (error) throw error;
    }
    return { count: suggestions.length };
  });

export const setQaInsightStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { id: string; status: "open" | "dismissed" | "done" }) => {
    if (!input?.id) throw new Error("id is required");
    if (!["open", "dismissed", "done"].includes(input.status)) throw new Error("invalid status");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("qa_insights")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });

type CapaRow = {
  id: string;
  case_id: string | null;
  quote_id: string | null;
  check_id: string | null;
  stage: string | null;
  item_label: string;
  title: string;
  description: string;
  owner_name: string;
  due_date: string | null;
  status: "open" | "in_progress" | "done";
  resolution: string;
  created_at: string;
  closed_at: string | null;
};

export const listQaCapa = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("qa_capa")
      .select(
        "id, case_id, quote_id, check_id, stage, item_label, title, description, owner_name, due_date, status, resolution, created_at, closed_at",
      )
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) throw error;
    const rows = (data ?? []) as CapaRow[];
    const caseIds = [...new Set(rows.map((r) => r.case_id).filter((x): x is string => !!x))];
    const quoteIds = [...new Set(rows.map((r) => r.quote_id).filter((x): x is string => !!x))];
    const [c, q] = await Promise.all([
      caseIds.length
        ? context.supabase.from("operations_cases").select("id, case_code").in("id", caseIds)
        : Promise.resolve({ data: [] as { id: string; case_code: string }[] }),
      quoteIds.length
        ? context.supabase.from("quotes").select("id, quote_code").in("id", quoteIds)
        : Promise.resolve({ data: [] as { id: string; quote_code: string }[] }),
    ]);
    const cm = new Map<string, string>(
      (c.data ?? []).map((x: { id: string; case_code: string }) => [x.id, x.case_code]),
    );
    const qm = new Map<string, string>(
      (q.data ?? []).map((x: { id: string; quote_code: string }) => [x.id, x.quote_code]),
    );
    return rows.map((r) => ({
      ...r,
      code: r.case_id ? (cm.get(r.case_id) ?? "") : r.quote_id ? (qm.get(r.quote_id) ?? "") : "",
    }));
  });

export const createQaCapa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      caseId?: string | null;
      quoteId?: string | null;
      checkId?: string | null;
      stage?: string | null;
      itemLabel?: string;
      title: string;
      description?: string;
      ownerName?: string;
      dueDate?: string | null;
    }) => {
      if (!input?.title?.trim()) throw new Error("יש להזין כותרת לפעולה");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const organization_id = await getOrgId(context);
    const { error } = await context.supabase.from("qa_capa").insert({
      organization_id,
      case_id: data.caseId || null,
      quote_id: data.quoteId || null,
      check_id: data.checkId || null,
      stage: data.stage || null,
      item_label: (data.itemLabel ?? "").slice(0, 200),
      title: data.title.trim().slice(0, 200),
      description: (data.description ?? "").slice(0, 2000),
      owner_name: (data.ownerName ?? "").slice(0, 120),
      due_date: data.dueDate || null,
      created_by: context.userId,
    } as never);
    if (error) throw error;
    return { ok: true };
  });

export const updateQaCapa = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      id: string;
      status?: "open" | "in_progress" | "done";
      ownerName?: string;
      dueDate?: string | null;
      resolution?: string;
    }) => {
      if (!input?.id) throw new Error("id is required");
      return input;
    },
  )
  .handler(async ({ data, context }) => {
    const patch: Record<string, unknown> = {};
    if (data.status) {
      patch.status = data.status;
      patch.closed_at = data.status === "done" ? new Date().toISOString() : null;
    }
    if (data.ownerName !== undefined) patch.owner_name = data.ownerName.slice(0, 120);
    if (data.dueDate !== undefined) patch.due_date = data.dueDate || null;
    if (data.resolution !== undefined) patch.resolution = data.resolution.slice(0, 2000);
    const { error } = await context.supabase
      .from("qa_capa")
      .update(patch as never)
      .eq("id", data.id);
    if (error) throw error;
    return { ok: true };
  });

type TrackedFile = {
  kind: FileKind;
  id: string;
  code: string;
  name: string;
  createdAt: string;
  dataScore: number;
  missing: { key: string; label: string }[];
  qaDone: number;
  qaTotal: number;
  progress: number | null;
  overall: number;
};

async function loadTrackedFiles(supabase: Ctx["supabase"]): Promise<TrackedFile[]> {
  const [cust, quotes, cases] = await Promise.all([
    supabase
      .from("customers")
      .select("*")
      .gte("created_at", QA_TRACK_FROM)
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("quotes")
      .select("*")
      .gte("created_at", QA_TRACK_FROM)
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("operations_cases")
      .select("*")
      .gte("created_at", QA_TRACK_FROM)
      .order("created_at", { ascending: false })
      .limit(300),
  ]);
  for (const r of [cust, quotes, cases]) if (r.error) throw r.error;

  const caseIds = (cases.data ?? []).map((c: { id: string }) => c.id);
  const quoteIds = (quotes.data ?? []).map((c: { id: string }) => c.id);
  const [docs, checks] = await Promise.all([
    caseIds.length
      ? supabase.from("case_documents").select("case_id").in("case_id", caseIds)
      : Promise.resolve({ data: [] }),
    caseIds.length || quoteIds.length
      ? supabase
          .from("qa_checks")
          .select("case_id, quote_id, stage, completed_at")
          .or(
            [
              caseIds.length ? `case_id.in.(${caseIds.join(",")})` : "",
              quoteIds.length ? `quote_id.in.(${quoteIds.join(",")})` : "",
            ]
              .filter(Boolean)
              .join(","),
          )
      : Promise.resolve({ data: [] }),
  ]);
  const docSet = new Set<string>((docs.data ?? []).map((d: { case_id: string }) => d.case_id));
  const qaRows = (checks.data ?? []) as {
    case_id: string | null;
    quote_id: string | null;
    completed_at: string | null;
  }[];

  const caseStages = QA_STAGES.filter((s) => s.appliesTo === "case").length;
  const flow = CASE_PIPELINE_STATUS_ORDER.filter((x) => x !== "cancelled");
  const out: TrackedFile[] = [];

  for (const r of cust.data ?? []) {
    const sc = scoreFile("customer", r);
    out.push({
      kind: "customer",
      id: r.id,
      code: r.customer_code ?? "",
      name: r.company_name ?? "",
      createdAt: r.created_at,
      dataScore: sc.score,
      missing: sc.missing,
      qaDone: 0,
      qaTotal: 0,
      progress: null,
      overall: sc.score,
    });
  }
  for (const r of quotes.data ?? []) {
    const sc = scoreFile("quote", r);
    const mine = qaRows.filter((q) => q.quote_id === r.id);
    const qaDone = mine.filter((q) => q.completed_at).length;
    out.push({
      kind: "quote",
      id: r.id,
      code: r.quote_code ?? "",
      name: r.customer_name ?? "",
      createdAt: r.created_at,
      dataScore: sc.score,
      missing: sc.missing,
      qaDone,
      qaTotal: 1,
      progress: null,
      overall: Math.round((sc.score + (qaDone / 1) * 100) / 2),
    });
  }
  for (const r of cases.data ?? []) {
    const sc = scoreFile("case", r, { hasDocuments: docSet.has(r.id) });
    const mine = qaRows.filter((q) => q.case_id === r.id);
    const qaDone = mine.filter((q) => q.completed_at).length;
    const ps = (obj(r.payload).pipelineStatus as string | undefined) ?? "new";
    const idx = Math.max(0, flow.indexOf(ps as never));
    const progress = Math.round((idx / (flow.length - 1)) * 100);
    out.push({
      kind: "case",
      id: r.id,
      code: r.case_code ?? "",
      name: r.customer_name ?? "",
      createdAt: r.created_at,
      dataScore: sc.score,
      missing: sc.missing,
      qaDone,
      qaTotal: caseStages,
      progress,
      overall: Math.round((sc.score + (qaDone / caseStages) * 100) / 2),
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export const getQaFileTracking = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const files = await loadTrackedFiles(context.supabase);
    const { gaps, insights } = fieldGaps(files);
    return { since: QA_TRACK_FROM, files, gaps: gaps.slice(0, 40), insights };
  });
