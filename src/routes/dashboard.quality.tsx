import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ClipboardCheck, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentUser } from "@/hooks/use-current-user";
import {
  createQaCapa,
  generateQaAiInsights,
  getQaFileTracking,
  getQaOverview,
  getQaSettings,
  listQaCapa,
  listQaTemplates,
  resetQaTemplate,
  saveQaSettings,
  saveQaTemplate,
  setQaInsightStatus,
  updateQaCapa,
} from "@/lib/qa.functions";
import { QA_STAGE_BY_KEY, QA_STAGES, type QaStageKey, type QaTemplateItem } from "@/lib/qa-stages";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/dashboard/quality")({
  head: () => ({
    meta: [
      { title: "אבטחת איכות — AFIK Logistics Platform" },
      { name: "description", content: "צ'קליסטים, בקרות והצעות ליעול התהליך." },
    ],
  }),
  component: QualityPage,
});

const SEV: Record<string, { label: string; cls: string }> = {
  high: { label: "דחוף", cls: "bg-destructive/15 text-destructive" },
  medium: { label: "בינוני", cls: "bg-warning/20 text-warning-foreground" },
  info: { label: "מידע", cls: "bg-accent/15 text-accent" },
};

function QualityPage() {
  const { isAdmin } = useCurrentUser();
  return (
    <div>
      <PageHeader
        title="אבטחת איכות"
        description="צ'קליסטים לכל שלב, בקרה על התקדמות המשלוחים והצעות ליעול התהליך."
        icon={ClipboardCheck}
      />
      <Tabs defaultValue="files" dir="rtl">
        <TabsList>
          <TabsTrigger value="files">מעקב תיקים</TabsTrigger>
          <TabsTrigger value="overview">סקירה</TabsTrigger>
          <TabsTrigger value="capa">ליקויים ו-CAPA</TabsTrigger>
          <TabsTrigger value="insights">תובנות והצעות</TabsTrigger>
          {isAdmin && <TabsTrigger value="templates">תבניות</TabsTrigger>}
          {isAdmin && <TabsTrigger value="settings">הגדרות</TabsTrigger>}
        </TabsList>
        <TabsContent value="files" className="mt-4">
          <FilesTab />
        </TabsContent>
        <TabsContent value="overview" className="mt-4">
          <OverviewTab />
        </TabsContent>
        <TabsContent value="capa" className="mt-4">
          <CapaTab />
        </TabsContent>
        <TabsContent value="insights" className="mt-4">
          <InsightsTab isAdmin={isAdmin} />
        </TabsContent>
        {isAdmin && (
          <TabsContent value="templates" className="mt-4">
            <TemplatesTab />
          </TabsContent>
        )}
        {isAdmin && (
          <TabsContent value="settings" className="mt-4">
            <SettingsTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function QueryState({ error }: { error: unknown }) {
  if (!error) return <Loader2 className="mx-auto h-5 w-5 animate-spin" />;
  return (
    <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
      <div className="font-semibold text-destructive">טעינת הנתונים נכשלה</div>
      <p className="mt-1 text-muted-foreground">
        ייתכן שמסד הנתונים עדיין לא עודכן (יש להריץ את מיגרציית אבטחת האיכות ב-Supabase). פרטים:{" "}
        {error instanceof Error ? error.message : String(error)}
      </p>
    </div>
  );
}

function useOverview() {
  const fn = useServerFn(getQaOverview);
  return useQuery({ queryKey: ["qa-overview"], queryFn: () => fn(), retry: false });
}

function OverviewTab() {
  const { data, error } = useOverview();
  const [filter, setFilter] = useState<"all" | "open" | "failed">("open");
  const [capaFor, setCapaFor] = useState<CapaSeed | null>(null);
  if (!data) return <QueryState error={error} />;

  const rows = data.checks.filter((c) =>
    filter === "all" ? true : filter === "open" ? !c.completedAt : c.failed.length > 0,
  );
  return (
    <div className="space-y-6">
      <KpiStrip data={data} />
      <TrendChart trend={data.trend} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.stats.map((s) => {
          const rate = s.total ? Math.round((s.completed / s.total) * 100) : 0;
          return (
            <div key={s.stage} className="rounded-xl border p-4">
              <div className="mb-1 flex items-center justify-between font-semibold">
                {QA_STAGE_BY_KEY[s.stage].label}
                <span className="text-lg">{s.total ? `${rate}%` : "—"}</span>
              </div>
              <div className="h-2 overflow-hidden rounded bg-muted">
                <div className="h-full bg-primary" style={{ width: `${rate}%` }} />
              </div>
              <div className="mt-2 text-xs text-muted-foreground">
                {s.completed} הושלמו מתוך {s.total}
                {s.avgHoursToComplete !== null &&
                  ` · ממוצע ${s.avgHoursToComplete.toFixed(1)} שעות`}
              </div>
              {s.openOver48h > 0 && (
                <div className="mt-1 text-xs text-destructive">
                  {s.openOver48h} פתוחים מעל 48 שעות
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div>
        <div className="mb-2 flex items-center gap-2">
          <h2 className="font-semibold">צ'קליסטים אחרונים</h2>
          {(["open", "failed", "all"] as const).map((f) => (
            <Button
              key={f}
              size="sm"
              variant={filter === f ? "default" : "outline"}
              onClick={() => setFilter(f)}
            >
              {f === "open" ? "פתוחים" : f === "failed" ? "עם ליקויים" : "הכל"}
            </Button>
          ))}
        </div>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-start">
              <tr>
                <th className="p-2 text-start">תיק / הצעה</th>
                <th className="p-2 text-start">שלב</th>
                <th className="p-2 text-start">התקדמות</th>
                <th className="p-2 text-start">ליקויים</th>
                <th className="p-2 text-start">סטטוס</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-muted-foreground">
                    אין נתונים להצגה. צ'קליסטים נוצרים כשפותחים "בקרת איכות" בתיק או בהצעה.
                  </td>
                </tr>
              )}
              {rows.map((c) => (
                <tr key={c.id} className="border-t">
                  <td className="p-2">
                    {c.caseId ? (
                      <Link
                        to="/dashboard/shipments/$id"
                        params={{ id: c.caseId }}
                        className="text-primary underline"
                      >
                        {c.code || "תיק"}
                      </Link>
                    ) : c.quoteId ? (
                      <Link
                        to="/dashboard/quotes/$id"
                        params={{ id: c.quoteId }}
                        className="text-primary underline"
                      >
                        {c.code || "הצעה"}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="p-2">{QA_STAGE_BY_KEY[c.stage]?.label ?? c.stage}</td>
                  <td className="p-2">
                    {c.answered}/{c.total}
                  </td>
                  <td className="p-2">
                    {c.failed.length === 0 ? (
                      "—"
                    ) : (
                      <div className="space-y-1">
                        {c.failed.map((f) => (
                          <div key={f.key} className="flex items-center gap-2 text-destructive">
                            <span>
                              {f.label}
                              {f.note ? ` (${f.note})` : ""}
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-xs"
                              onClick={() =>
                                setCapaFor({
                                  caseId: c.caseId,
                                  quoteId: c.quoteId,
                                  checkId: c.id,
                                  stage: c.stage,
                                  itemLabel: f.label,
                                  description: f.note,
                                })
                              }
                            >
                              פתח CAPA
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="p-2">
                    {c.completedAt ? (
                      <Badge>הושלם</Badge>
                    ) : (
                      <Badge variant="secondary">{c.openRequired} חובה פתוחים</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <CapaDialog seed={capaFor} onClose={() => setCapaFor(null)} />
    </div>
  );
}

function InsightsTab({ isAdmin }: { isAdmin: boolean }) {
  const qc = useQueryClient();
  const { data, error } = useOverview();
  const genFn = useServerFn(generateQaAiInsights);
  const statusFn = useServerFn(setQaInsightStatus);
  const gen = useMutation({
    mutationFn: () => genFn(),
    onSuccess: (r) => {
      toast.success(r.count ? `נוצרו ${r.count} הצעות` : "לא נוצרו הצעות");
      qc.invalidateQueries({ queryKey: ["qa-overview"] });
    },
    onError: (e: Error) => toast.error(e.message || "ההפקה נכשלה"),
  });
  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: "open" | "dismissed" | "done" }) => statusFn({ data: v }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["qa-overview"] }),
  });
  if (!data) return <QueryState error={error} />;

  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-2 font-semibold">ממצאים אוטומטיים</h2>
        {data.ruleInsights.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            עדיין אין ממצאים. ככל שיתווספו צ'קליסטים, המערכת תזהה ליקויים חוזרים, צווארי בקבוק
            וסעיפים מיותרים.
          </p>
        ) : (
          <div className="space-y-2">
            {data.ruleInsights.map((i, idx) => (
              <InsightCard key={idx} severity={i.severity} title={i.title} body={i.body} />
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold">הצעות ליעול (AI)</h2>
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => gen.mutate()}
            disabled={gen.isPending}
          >
            {gen.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            הפק הצעות חדשות
          </Button>
        </div>
        {data.savedInsights.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            אין הצעות פתוחות. לחצי על "הפק הצעות חדשות" לאחר שנצברו נתונים.
          </p>
        ) : (
          <div className="space-y-2">
            {data.savedInsights.map((i) => (
              <InsightCard
                key={i.id}
                severity={i.severity}
                title={i.title}
                body={i.body}
                actions={
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setStatus.mutate({ id: i.id, status: "done" })}
                    >
                      בוצע
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setStatus.mutate({ id: i.id, status: "dismissed" })}
                    >
                      התעלם
                    </Button>
                  </>
                }
              />
            ))}
          </div>
        )}
        {isAdmin && (
          <p className="mt-2 text-xs text-muted-foreground">
            הצעות ה-AI מבוססות על נתוני הצ'קליסטים של הארגון בלבד ודורשות הגדרת מפתח
            ANTHROPIC_API_KEY ב-Cloudflare.
          </p>
        )}
      </section>
    </div>
  );
}

function InsightCard({
  severity,
  title,
  body,
  actions,
}: {
  severity: string;
  title: string;
  body: string;
  actions?: React.ReactNode;
}) {
  const s = SEV[severity] ?? SEV.info;
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border p-3">
      <div>
        <div className="mb-1 flex items-center gap-2">
          <span className={cn("rounded px-1.5 py-0.5 text-[11px] font-medium", s.cls)}>
            {s.label}
          </span>
          <span className="text-sm font-semibold">{title}</span>
        </div>
        <p className="text-sm text-muted-foreground">{body}</p>
      </div>
      {actions && <div className="flex shrink-0 gap-1">{actions}</div>}
    </div>
  );
}

function TemplatesTab() {
  const qc = useQueryClient();
  const listFn = useServerFn(listQaTemplates);
  const { data = [], isLoading } = useQuery({
    queryKey: ["qa-templates"],
    queryFn: () => listFn(),
  });
  const [stage, setStage] = useState<QaStageKey>("intake");
  const current = data.find((t) => t.stage === stage);
  const [title, setTitle] = useState("");
  const [items, setItems] = useState<QaTemplateItem[]>([]);
  const saveFn = useServerFn(saveQaTemplate);
  const resetFn = useServerFn(resetQaTemplate);

  useEffect(() => {
    if (current) {
      setTitle(current.title);
      setItems(current.items.map((i) => ({ ...i })));
    }
  }, [current]);

  const save = useMutation({
    mutationFn: () => saveFn({ data: { stage, title, items } }),
    onSuccess: () => {
      toast.success("התבנית נשמרה");
      qc.invalidateQueries({ queryKey: ["qa-templates"] });
      qc.invalidateQueries({ queryKey: ["qa-target"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const reset = useMutation({
    mutationFn: () => resetFn({ data: { stage } }),
    onSuccess: () => {
      toast.success("הוחזרה תבנית ברירת המחדל");
      qc.invalidateQueries({ queryKey: ["qa-templates"] });
      qc.invalidateQueries({ queryKey: ["qa-target"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) return <Loader2 className="mx-auto h-5 w-5 animate-spin" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {QA_STAGES.map((s) => (
          <Button
            key={s.key}
            size="sm"
            variant={stage === s.key ? "default" : "outline"}
            onClick={() => setStage(s.key)}
          >
            {s.label}
          </Button>
        ))}
      </div>
      <div className="space-y-3 rounded-xl border p-4">
        <div className="flex items-center gap-2">
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="שם הצ'קליסט"
            className="max-w-sm"
          />
          {current?.isCustom ? (
            <Badge>מותאם לארגון</Badge>
          ) : (
            <Badge variant="secondary">ברירת מחדל</Badge>
          )}
        </div>
        {items.map((it, idx) => (
          <div key={it.key} className="flex items-center gap-2">
            <Input
              value={it.label}
              onChange={(e) =>
                setItems((arr) =>
                  arr.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                )
              }
            />
            <label className="flex shrink-0 items-center gap-1.5 text-xs">
              <Checkbox
                checked={it.required}
                onCheckedChange={(v) =>
                  setItems((arr) =>
                    arr.map((x, i) => (i === idx ? { ...x, required: v === true } : x)),
                  )
                }
              />
              חובה
            </label>
            <Button
              size="icon"
              variant="ghost"
              onClick={() => setItems((arr) => arr.filter((_, i) => i !== idx))}
              aria-label="מחק סעיף"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5"
          onClick={() =>
            setItems((arr) => [
              ...arr,
              { key: `i_${Math.random().toString(36).slice(2, 8)}`, label: "", required: true },
            ])
          }
        >
          <Plus className="h-4 w-4" />
          הוסף סעיף
        </Button>
        <div className="flex gap-2 border-t pt-3">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            שמור תבנית
          </Button>
          {current?.isCustom && (
            <Button variant="outline" onClick={() => reset.mutate()} disabled={reset.isPending}>
              חזור לברירת מחדל
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          שינוי תבנית חל על צ'קליסטים חדשים בלבד. צ'קליסטים שכבר נפתחו שומרים את הסעיפים שלהם.
        </p>
      </div>
    </div>
  );
}

function SettingsTab() {
  const qc = useQueryClient();
  const getFn = useServerFn(getQaSettings);
  const saveFn = useServerFn(saveQaSettings);
  const { data } = useQuery({ queryKey: ["qa-settings"], queryFn: () => getFn() });
  const save = useMutation({
    mutationFn: (v: boolean) => saveFn({ data: { enforceGates: v } }),
    onSuccess: () => {
      toast.success("ההגדרה נשמרה");
      qc.invalidateQueries({ queryKey: ["qa-settings"] });
      qc.invalidateQueries({ queryKey: ["qa-target"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="max-w-xl space-y-3 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-semibold">חסימת מעבר שלב עד השלמת צ'קליסט</div>
          <p className="text-sm text-muted-foreground">
            כשהאפשרות פעילה, לא ניתן לקדם תיק לשלב הבא לפני שכל סעיפי החובה של השלב הקודם סומנו
            כתקינים.
          </p>
        </div>
        <Switch checked={data?.enforceGates ?? true} onCheckedChange={(v) => save.mutate(v)} />
      </div>
      <ul className="list-inside list-disc text-sm text-muted-foreground">
        {QA_STAGES.filter((s) => s.gateBefore).map((s) => (
          <li key={s.key}>
            {s.label}: {s.description}
          </li>
        ))}
      </ul>
    </div>
  );
}

type CapaSeed = {
  caseId?: string | null;
  quoteId?: string | null;
  checkId?: string | null;
  stage?: string | null;
  itemLabel?: string;
  description?: string;
};

function KpiStrip({ data }: { data: NonNullable<ReturnType<typeof useOverview>["data"]> }) {
  const total = data.stats.reduce((a, s) => a + s.total, 0);
  const done = data.stats.reduce((a, s) => a + s.completed, 0);
  const open = total - done;
  const withDev = data.checks.filter((c) => c.failed.length > 0).length;
  const hrs = data.stats.filter((s) => s.avgHoursToComplete !== null);
  const avg = hrs.length
    ? hrs.reduce((a, s) => a + (s.avgHoursToComplete ?? 0), 0) / hrs.length
    : null;
  const overdue48 = data.stats.reduce((a, s) => a + s.openOver48h, 0);
  const cards: { label: string; value: string; hint: string; warn?: boolean }[] = [
    {
      label: "שיעור השלמה",
      value: total ? `${Math.round((done / total) * 100)}%` : "—",
      hint: `${done} מתוך ${total} צ'קליסטים`,
    },
    {
      label: "זמן השלמה ממוצע",
      value: avg === null ? "—" : `${avg.toFixed(1)} ש'`,
      hint: "מפתיחת הצ'קליסט ועד השלמתו",
    },
    {
      label: "פתוחים כעת",
      value: String(open),
      hint: `${overdue48} מעל 48 שעות`,
      warn: overdue48 > 0,
    },
    {
      label: "עם ליקויים",
      value: String(withDev),
      hint: "צ'קליסטים עם סעיף לא תקין",
      warn: withDev > 0,
    },
    {
      label: "פעולות CAPA פתוחות",
      value: String(data.capa.open),
      hint: `${data.capa.overdue} באיחור`,
      warn: data.capa.overdue > 0,
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      {cards.map((c) => (
        <div key={c.label} className="rounded-xl border bg-card p-4">
          <div className="text-xs text-muted-foreground">{c.label}</div>
          <div className={cn("mt-1 text-3xl font-bold", c.warn && "text-destructive")}>
            {c.value}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{c.hint}</div>
        </div>
      ))}
    </div>
  );
}

function TrendChart({
  trend,
}: {
  trend: { weekStart: string; opened: number; completed: number; withDeviations: number }[];
}) {
  const max = Math.max(1, ...trend.map((t) => t.opened));
  return (
    <div className="rounded-xl border p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="font-semibold">מגמה שבועית (8 שבועות אחרונים)</div>
        <div className="flex gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-muted-foreground/40" /> נפתחו
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-primary" /> הושלמו
          </span>
          <span className="flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm bg-destructive" /> עם ליקויים
          </span>
        </div>
      </div>
      <div className="flex h-32 items-end gap-3">
        {trend.map((t) => (
          <div key={t.weekStart} className="flex flex-1 flex-col items-center gap-1">
            <div className="flex h-24 w-full items-end justify-center gap-1">
              <div
                className="w-1/3 rounded-t bg-muted-foreground/40"
                style={{ height: `${(t.opened / max) * 100}%` }}
                title={`נפתחו: ${t.opened}`}
              />
              <div
                className="w-1/3 rounded-t bg-primary"
                style={{ height: `${(t.completed / max) * 100}%` }}
                title={`הושלמו: ${t.completed}`}
              />
              <div
                className="w-1/3 rounded-t bg-destructive"
                style={{ height: `${(t.withDeviations / max) * 100}%` }}
                title={`עם ליקויים: ${t.withDeviations}`}
              />
            </div>
            <div className="text-[10px] text-muted-foreground">
              {new Date(t.weekStart).toLocaleDateString("he-IL", {
                day: "numeric",
                month: "numeric",
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CapaDialog({ seed, onClose }: { seed: CapaSeed | null; onClose: () => void }) {
  const qc = useQueryClient();
  const createFn = useServerFn(createQaCapa);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [owner, setOwner] = useState("");
  const [due, setDue] = useState("");
  useEffect(() => {
    if (seed) {
      setTitle(seed.itemLabel ? `טיפול בליקוי: ${seed.itemLabel}` : "");
      setDescription(seed.description ?? "");
      setOwner("");
      setDue("");
    }
  }, [seed]);
  const create = useMutation({
    mutationFn: () =>
      createFn({
        data: {
          caseId: seed?.caseId,
          quoteId: seed?.quoteId,
          checkId: seed?.checkId,
          stage: seed?.stage,
          itemLabel: seed?.itemLabel,
          title,
          description,
          ownerName: owner,
          dueDate: due || null,
        },
      }),
    onSuccess: () => {
      toast.success("פעולת CAPA נפתחה");
      qc.invalidateQueries({ queryKey: ["qa-capa"] });
      qc.invalidateQueries({ queryKey: ["qa-overview"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message || "הפתיחה נכשלה"),
  });
  return (
    <Dialog open={!!seed} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>פתיחת פעולה מתקנת (CAPA)</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="כותרת" />
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="תיאור הליקוי והפעולה הנדרשת"
            rows={3}
          />
          <Input
            value={owner}
            onChange={(e) => setOwner(e.target.value)}
            placeholder="אחראי לטיפול"
          />
          <div>
            <div className="mb-1 text-xs text-muted-foreground">תאריך יעד</div>
            <Input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          </div>
          <Button
            className="w-full"
            onClick={() => create.mutate()}
            disabled={create.isPending || !title.trim()}
          >
            פתח פעולה
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const CAPA_STATUS: Record<string, string> = { open: "פתוח", in_progress: "בטיפול", done: "הושלם" };

function CapaTab() {
  const qc = useQueryClient();
  const listFn = useServerFn(listQaCapa);
  const updateFn = useServerFn(updateQaCapa);
  const { data, error } = useQuery({
    queryKey: ["qa-capa"],
    queryFn: () => listFn(),
    retry: false,
  });
  const [show, setShow] = useState<"active" | "done">("active");
  const update = useMutation({
    mutationFn: (v: Parameters<typeof updateFn>[0]["data"]) => updateFn({ data: v }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["qa-capa"] });
      qc.invalidateQueries({ queryKey: ["qa-overview"] });
    },
    onError: (e: Error) => toast.error(e.message || "העדכון נכשל"),
  });
  if (!data) return <QueryState error={error} />;
  const today = new Date().toISOString().slice(0, 10);
  const rows = data.filter((r) => (show === "done" ? r.status === "done" : r.status !== "done"));
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button
          size="sm"
          variant={show === "active" ? "default" : "outline"}
          onClick={() => setShow("active")}
        >
          פעילות
        </Button>
        <Button
          size="sm"
          variant={show === "done" ? "default" : "outline"}
          onClick={() => setShow("done")}
        >
          הושלמו
        </Button>
        <span className="self-center text-xs text-muted-foreground">
          פעולות נפתחות מהלשונית "סקירה", בלחיצה על "פתח CAPA" ליד ליקוי.
        </span>
      </div>
      {rows.length === 0 && (
        <p className="py-6 text-center text-sm text-muted-foreground">אין פעולות להצגה.</p>
      )}
      {rows.map((r) => {
        const late = r.status !== "done" && r.due_date && r.due_date < today;
        return (
          <div
            key={r.id}
            className={cn("space-y-2 rounded-xl border p-3", late && "border-destructive/50")}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">{r.title}</div>
                <div className="text-xs text-muted-foreground">
                  {r.code && `${r.code} · `}
                  {r.stage && `${QA_STAGE_BY_KEY[r.stage]?.label ?? r.stage} · `}
                  נפתח {new Date(r.created_at).toLocaleDateString("he-IL")}
                </div>
              </div>
              <div className="flex gap-1">
                {(["open", "in_progress", "done"] as const).map((st) => (
                  <Button
                    key={st}
                    size="sm"
                    variant={r.status === st ? "default" : "outline"}
                    onClick={() => update.mutate({ id: r.id, status: st })}
                  >
                    {CAPA_STATUS[st]}
                  </Button>
                ))}
              </div>
            </div>
            {r.description && <p className="text-sm text-muted-foreground">{r.description}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="h-8 w-44 text-xs"
                placeholder="אחראי"
                defaultValue={r.owner_name}
                onBlur={(e) =>
                  e.target.value !== r.owner_name &&
                  update.mutate({ id: r.id, ownerName: e.target.value })
                }
              />
              <Input
                type="date"
                className="h-8 w-40 text-xs"
                defaultValue={r.due_date ?? ""}
                onBlur={(e) =>
                  e.target.value !== (r.due_date ?? "") &&
                  update.mutate({ id: r.id, dueDate: e.target.value || null })
                }
              />
              {late && (
                <Badge variant="secondary" className="text-destructive">
                  באיחור
                </Badge>
              )}
              <Input
                className="h-8 min-w-[12rem] flex-1 text-xs"
                placeholder="תיאור הטיפול / מסקנה"
                defaultValue={r.resolution}
                onBlur={(e) =>
                  e.target.value !== r.resolution &&
                  update.mutate({ id: r.id, resolution: e.target.value })
                }
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

const KIND_LABEL = { customer: "לקוח", quote: "הצעה", case: "תיק משלוח" } as const;

function ScoreBar({ value, label }: { value: number | null; label?: string }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const tone = value >= 80 ? "bg-success" : value >= 50 ? "bg-warning" : "bg-destructive";
  return (
    <div className="flex items-center gap-2" title={label}>
      <div className="h-2 w-20 overflow-hidden rounded bg-muted">
        <div className={cn("h-full", tone)} style={{ width: `${value}%` }} />
      </div>
      <span className="w-9 text-xs">{value}%</span>
    </div>
  );
}

function FilesTab() {
  const fn = useServerFn(getQaFileTracking);
  const { data, error } = useQuery({
    queryKey: ["qa-files"],
    queryFn: () => fn(),
    retry: false,
  });
  const [kind, setKind] = useState<"all" | "customer" | "quote" | "case">("all");
  const [onlyIncomplete, setOnlyIncomplete] = useState(false);
  if (!data) return <QueryState error={error} />;

  const files = data.files.filter(
    (f) => (kind === "all" || f.kind === kind) && (!onlyIncomplete || f.overall < 100),
  );
  const count = (k: "customer" | "quote" | "case") => data.files.filter((f) => f.kind === k).length;
  const avg = (k: "customer" | "quote" | "case") => {
    const l = data.files.filter((f) => f.kind === k);
    return l.length ? Math.round(l.reduce((a, f) => a + f.dataScore, 0) / l.length) : null;
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        כל לקוח, הצעת מחיר ותיק משלוח שנפתחו מ-{new Date(data.since).toLocaleDateString("he-IL")}{" "}
        ואילך מופיעים כאן, עם אחוז המילוי של הנתונים, בקרת האיכות וההתקדמות.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        {(["customer", "quote", "case"] as const).map((k) => (
          <div key={k} className="rounded-xl border p-4">
            <div className="text-xs text-muted-foreground">
              {k === "customer" ? "כרטיסי לקוח" : k === "quote" ? "הצעות מחיר" : "תיקי משלוח"}
            </div>
            <div className="mt-1 flex items-end justify-between">
              <div className="text-3xl font-bold">{count(k)}</div>
              <div className="text-xs text-muted-foreground">
                מילוי ממוצע: {avg(k) === null ? "—" : `${avg(k)}%`}
              </div>
            </div>
          </div>
        ))}
      </div>

      {data.insights.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">מה כדאי לשפר באתר ובתהליך</h2>
          <div className="space-y-2">
            {data.insights.map((i, idx) => (
              <InsightCard key={idx} severity={i.severity} title={i.title} body={i.body} />
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">תיקים</h2>
          {(["all", "customer", "quote", "case"] as const).map((k) => (
            <Button
              key={k}
              size="sm"
              variant={kind === k ? "default" : "outline"}
              onClick={() => setKind(k)}
            >
              {k === "all" ? "הכל" : KIND_LABEL[k]}
            </Button>
          ))}
          <label className="ms-2 flex items-center gap-1.5 text-xs">
            <Checkbox
              checked={onlyIncomplete}
              onCheckedChange={(v) => setOnlyIncomplete(v === true)}
            />
            רק לא מלאים
          </label>
        </div>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr>
                <th className="p-2 text-start">סוג</th>
                <th className="p-2 text-start">קוד</th>
                <th className="p-2 text-start">לקוח / שם</th>
                <th className="p-2 text-start">מילוי נתונים</th>
                <th className="p-2 text-start">בקרת איכות</th>
                <th className="p-2 text-start">התקדמות</th>
                <th className="p-2 text-start">כללי</th>
                <th className="p-2 text-start">חסר</th>
              </tr>
            </thead>
            <tbody>
              {files.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-muted-foreground">
                    עדיין אין תיקים להצגה. תיק, הצעה או לקוח חדשים יופיעו כאן אוטומטית.
                  </td>
                </tr>
              )}
              {files.map((f) => (
                <tr key={`${f.kind}-${f.id}`} className="border-t align-top">
                  <td className="p-2">
                    <Badge variant="secondary">{KIND_LABEL[f.kind]}</Badge>
                  </td>
                  <td className="p-2">
                    {f.kind === "customer" ? (
                      <Link
                        to="/dashboard/customers/$id"
                        params={{ id: f.id }}
                        className="text-primary underline"
                      >
                        {f.code || "פתח"}
                      </Link>
                    ) : f.kind === "quote" ? (
                      <Link
                        to="/dashboard/quotes/$id"
                        params={{ id: f.id }}
                        className="text-primary underline"
                      >
                        {f.code || "פתח"}
                      </Link>
                    ) : (
                      <Link
                        to="/dashboard/shipments/$id"
                        params={{ id: f.id }}
                        className="text-primary underline"
                      >
                        {f.code || "פתח"}
                      </Link>
                    )}
                  </td>
                  <td className="p-2">{f.name || "—"}</td>
                  <td className="p-2">
                    <ScoreBar value={f.dataScore} />
                  </td>
                  <td className="p-2">
                    {f.qaTotal ? (
                      <ScoreBar
                        value={Math.round((f.qaDone / f.qaTotal) * 100)}
                        label={`${f.qaDone}/${f.qaTotal} שלבים`}
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="p-2">
                    <ScoreBar value={f.progress} />
                  </td>
                  <td className="p-2 font-semibold">{f.overall}%</td>
                  <td className="max-w-[18rem] p-2 text-xs text-muted-foreground">
                    {f.missing.length === 0
                      ? "הכל מלא"
                      : f.missing
                          .slice(0, 4)
                          .map((m) => m.label)
                          .join(", ") + (f.missing.length > 4 ? ` +${f.missing.length - 4}` : "")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {data.gaps.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">שדות שנשארים ריקים הכי הרבה</h2>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <tbody>
                {data.gaps.slice(0, 15).map((g) => (
                  <tr key={`${g.kind}-${g.key}`} className="border-t first:border-t-0">
                    <td className="p-2">
                      <Badge variant="secondary">{KIND_LABEL[g.kind]}</Badge>
                    </td>
                    <td className="p-2">{g.label}</td>
                    <td className="p-2">
                      <ScoreBar value={Math.round((g.count / g.total) * 100)} />
                    </td>
                    <td className="p-2 text-xs text-muted-foreground">
                      ריק ב-{g.count} מתוך {g.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
