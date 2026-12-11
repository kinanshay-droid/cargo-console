import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, ClipboardCheck, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getQaForTarget, reopenQaCheck, saveQaCheck } from "@/lib/qa.functions";
import {
  blockingItems,
  type QaCheckItem,
  type QaItemStatus,
  type QaStageKey,
} from "@/lib/qa-stages";
import { cn } from "@/lib/utils";

type Answer = { status: QaItemStatus; note: string };
type Target = { caseId?: string; quoteId?: string };

const STATUS_BUTTONS: { value: QaItemStatus; label: string; cls: string }[] = [
  { value: "ok", label: "תקין", cls: "border-success bg-success/15 text-success" },
  {
    value: "not_ok",
    label: "לא תקין",
    cls: "border-destructive bg-destructive/15 text-destructive",
  },
  { value: "na", label: "לא רלוונטי", cls: "border-muted-foreground bg-muted text-foreground" },
];

function StageCard({
  target,
  stage,
}: {
  target: Target;
  stage: {
    stage: QaStageKey;
    label: string;
    description: string;
    gateBefore: string | null;
    template: { title: string; items: { key: string; label: string; required: boolean }[] };
    check: {
      items: QaCheckItem[];
      completed_at: string | null;
      completed_by_name: string | null;
    } | null;
  };
}) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveQaCheck);
  const reopenFn = useServerFn(reopenQaCheck);
  const items: QaCheckItem[] =
    stage.check?.items ??
    stage.template.items.map((i) => ({ ...i, status: "unset" as QaItemStatus }));
  const completed = !!stage.check?.completed_at;
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  useEffect(() => {
    setAnswers(
      Object.fromEntries(items.map((i) => [i.key, { status: i.status, note: i.note ?? "" }])),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage.check?.completed_at, JSON.stringify(stage.check?.items), stage.template.items.length]);

  const current: QaCheckItem[] = items.map((i) => ({
    ...i,
    status: answers[i.key]?.status ?? i.status,
    note: answers[i.key]?.note ?? i.note,
  }));
  const open = blockingItems(current).length;
  const done = current.filter((i) => i.status !== "unset").length;

  const payload = () => ({
    ...target,
    stage: stage.stage,
    items: current.map((i) => ({ key: i.key, status: i.status, note: i.note })),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["qa-target"] });
    qc.invalidateQueries({ queryKey: ["qa-overview"] });
  };
  const save = useMutation({
    mutationFn: (complete: boolean) => saveFn({ data: { ...payload(), complete } }),
    onSuccess: (r) => {
      toast.success(r.completed ? "הצ'קליסט הושלם" : "הצ'קליסט נשמר");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message || "השמירה נכשלה"),
  });
  const reopen = useMutation({
    mutationFn: () => reopenFn({ data: { ...target, stage: stage.stage } }),
    onSuccess: () => {
      toast.success("הצ'קליסט נפתח מחדש");
      refresh();
    },
    onError: (e: Error) => toast.error(e.message || "הפעולה נכשלה"),
  });

  return (
    <div className={cn("rounded-xl border p-4", completed && "border-success/50 bg-success/5")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 font-semibold">
            {completed && <CheckCircle2 className="h-4 w-4 text-success" />}
            {stage.label}
          </div>
          <div className="text-xs text-muted-foreground">{stage.description}</div>
        </div>
        <Badge variant={completed ? "default" : "secondary"}>
          {completed ? "הושלם" : `${done}/${current.length}`}
        </Badge>
      </div>
      <div className="space-y-2">
        {current.map((i) => (
          <div key={i.key} className="rounded-lg border bg-background p-2.5">
            <div className="mb-1.5 text-sm">
              {i.label}
              {i.required && <span className="text-destructive"> *</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_BUTTONS.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  disabled={completed}
                  onClick={() =>
                    setAnswers((a) => ({
                      ...a,
                      [i.key]: {
                        status: a[i.key]?.status === b.value ? "unset" : b.value,
                        note: a[i.key]?.note ?? "",
                      },
                    }))
                  }
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs transition-colors disabled:opacity-60",
                    i.status === b.value
                      ? b.cls
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {b.label}
                </button>
              ))}
              <Input
                className="h-8 min-w-[10rem] flex-1 text-xs"
                placeholder={i.status === "not_ok" ? "פרט את הליקוי" : "הערה"}
                disabled={completed}
                value={answers[i.key]?.note ?? ""}
                onChange={(e) =>
                  setAnswers((a) => ({
                    ...a,
                    [i.key]: { status: a[i.key]?.status ?? "unset", note: e.target.value },
                  }))
                }
              />
            </div>
          </div>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {completed
            ? `הושלם על ידי ${stage.check?.completed_by_name || "משתמש"}`
            : open > 0
              ? `${open} סעיפי חובה פתוחים`
              : "כל סעיפי החובה תקינים"}
          {stage.gateBefore && !completed ? " · חוסם התקדמות בתיק" : ""}
        </div>
        <div className="flex gap-2">
          {completed ? (
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => reopen.mutate()}
              disabled={reopen.isPending}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              פתח מחדש
            </Button>
          ) : (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => save.mutate(false)}
                disabled={save.isPending}
              >
                שמור
              </Button>
              <Button
                size="sm"
                onClick={() => save.mutate(true)}
                disabled={save.isPending || open > 0}
              >
                {save.isPending && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" />}
                סמן כהושלם
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Button + dialog with the quality checklists for a shipment case or a quote. */
export function QaChecklistLauncher({ caseId, quoteId }: Target) {
  const [open, setOpen] = useState(false);
  const getFn = useServerFn(getQaForTarget);
  const target: Target = caseId ? { caseId } : { quoteId };
  const { data, isLoading } = useQuery({
    queryKey: ["qa-target", caseId ?? quoteId],
    queryFn: () => getFn({ data: target }),
  });
  const pending = (data?.stages ?? []).filter((s) => !s.check?.completed_at).length;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <ClipboardCheck className="h-4 w-4" />
        בקרת איכות
        {data && pending > 0 && (
          <Badge variant="secondary" className="ms-1 px-1.5">
            {pending}
          </Badge>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl" dir="rtl">
          <DialogHeader>
            <DialogTitle>בקרת איכות</DialogTitle>
            <DialogDescription>
              {caseId
                ? data?.enforceGates === false
                  ? "החסימה בין שלבים כבויה בארגון זה."
                  : "יש להשלים את סעיפי החובה של כל שלב כדי לעבור לשלב הבא בתיק."
                : "יש לעבור על הסעיפים לפני שליחת ההצעה ללקוח."}
            </DialogDescription>
          </DialogHeader>
          {isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
          <div className="space-y-3">
            {(data?.stages ?? []).map((s) => (
              <StageCard key={s.stage} target={target} stage={s} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
