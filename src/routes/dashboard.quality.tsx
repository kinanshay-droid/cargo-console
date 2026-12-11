import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ClipboardCheck, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useCurrentUser } from "@/hooks/use-current-user";
import {
  generateQaAiInsights,
  getQaOverview,
  getQaSettings,
  listQaTemplates,
  resetQaTemplate,
  saveQaSettings,
  saveQaTemplate,
  setQaInsightStatus,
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
      <Tabs defaultValue="overview" dir="rtl">
        <TabsList>
          <TabsTrigger value="overview">סקירה</TabsTrigger>
          <TabsTrigger value="insights">תובנות והצעות</TabsTrigger>
          {isAdmin && <TabsTrigger value="templates">תבניות</TabsTrigger>}
          {isAdmin && <TabsTrigger value="settings">הגדרות</TabsTrigger>}
        </TabsList>
        <TabsContent value="overview" className="mt-4">
          <OverviewTab />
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
  if (!data) return <QueryState error={error} />;

  const rows = data.checks.filter((c) =>
    filter === "all" ? true : filter === "open" ? !c.completedAt : c.failed.length > 0,
  );
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {data.stats.map((s) => {
          const rate = s.total ? Math.round((s.completed / s.total) * 100) : 0;
          return (
            <div key={s.stage} className="rounded-xl border p-4">
              <div className="mb-1 font-semibold">{QA_STAGE_BY_KEY[s.stage].label}</div>
              <div className="text-2xl font-bold">{s.total ? `${rate}%` : "—"}</div>
              <div className="text-xs text-muted-foreground">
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
                      <span className="text-destructive">
                        {c.failed.map((f) => f.label + (f.note ? ` (${f.note})` : "")).join(", ")}
                      </span>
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
