import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Plane, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AWB_FIELDS, buildAwbHtml, type AwbData } from "@/lib/awb-document";
import { saveCaseAwb } from "@/lib/operations.functions";

type Draft = Record<string, string>;

function toDraft(d: AwbData): Draft {
  const out: Draft = {};
  for (const f of AWB_FIELDS) {
    const v = d[f.key];
    out[f.key] = Array.isArray(v) ? v.join("\n") : (v ?? "");
  }
  return out;
}

function fromDraft(base: AwbData, draft: Draft): AwbData {
  const next: Record<string, unknown> = { ...base };
  for (const f of AWB_FIELDS) {
    const v = draft[f.key] ?? "";
    next[f.key] = f.key === "natureOfGoods" ? v.split("\n").filter((l) => l.trim()) : v;
  }
  return next as AwbData;
}

/**
 * Button + dialog for the case's air waybill: shows what's derived from the
 * case, lets the user edit any box (including free text), previews live, and
 * saves the edits on the case. `saved` holds previously saved overrides.
 */
export function AwbLauncher({
  caseId,
  data,
  saved,
}: {
  caseId: string;
  data: AwbData;
  saved: Partial<AwbData> | null;
}) {
  const qc = useQueryClient();
  const saveFn = useServerFn(saveCaseAwb);
  const [open, setOpen] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const base = useMemo<AwbData>(() => ({ ...data, ...(saved ?? {}) }), [data, saved]);
  const [draft, setDraft] = useState<Draft>(() => toDraft(base));
  useEffect(() => {
    if (open) setDraft(toDraft(base));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const current = useMemo(() => fromDraft(data, draft), [data, draft]);
  const html = useMemo(() => buildAwbHtml(current), [current]);

  // Only fields that differ from what the case derives are stored.
  const overrides = () => {
    const derived = toDraft(data);
    const out: Record<string, string | string[]> = {};
    for (const f of AWB_FIELDS) {
      if ((draft[f.key] ?? "") !== (derived[f.key] ?? "")) {
        out[f.key] =
          f.key === "natureOfGoods"
            ? (draft[f.key] ?? "").split("\n").filter((l) => l.trim())
            : (draft[f.key] ?? "");
      }
    }
    return out;
  };

  const save = useMutation({
    mutationFn: (o: Record<string, string | string[]>) =>
      saveFn({ data: { id: caseId, overrides: o } }),
    onSuccess: () => {
      toast.success("השטר נשמר בתיק");
      qc.invalidateQueries({ queryKey: ["operations-case", caseId] });
    },
    onError: (e: Error) => toast.error(e.message || "השמירה נכשלה"),
  });

  const groups = Array.from(new Set(AWB_FIELDS.map((f) => f.group)));

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <Plane className="h-4 w-4" />
        AWB
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="flex max-h-[94vh] max-w-6xl flex-col overflow-hidden">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>שטר מטען אווירי (AWB)</DialogTitle>
            <DialogDescription>
              הפרטים נמשכים מהתיק, וכל תיבה ניתנת לעריכה ולמלל חופשי. התצוגה מימין מתעדכנת בזמן אמת.
            </DialogDescription>
          </DialogHeader>
          <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[22rem_1fr]">
            <div className="min-h-0 space-y-4 overflow-y-auto pe-2">
              {groups.map((g) => (
                <div key={g} className="space-y-2">
                  <div className="text-xs font-semibold text-muted-foreground">{g}</div>
                  {AWB_FIELDS.filter((f) => f.group === g).map((f) => (
                    <div key={f.key} className="space-y-1">
                      <Label className="text-[11px]">{f.label}</Label>
                      {f.area ? (
                        <Textarea
                          dir="auto"
                          rows={3}
                          value={draft[f.key] ?? ""}
                          onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                        />
                      ) : (
                        <Input
                          dir="auto"
                          value={draft[f.key] ?? ""}
                          onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                        />
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <iframe
              ref={iframeRef}
              srcDoc={html}
              title="AWB"
              className="h-[68vh] w-full rounded-lg border bg-white"
            />
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="ghost"
              className="gap-1.5"
              disabled={save.isPending}
              onClick={() => {
                setDraft(toDraft(data));
                save.mutate({});
              }}
            >
              <RotateCcw className="h-4 w-4" />
              אפס לנתוני התיק
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={save.isPending}
              onClick={() => save.mutate(overrides())}
            >
              {save.isPending && <Loader2 className="me-1 h-4 w-4 animate-spin" />}
              שמור שטר
            </Button>
            <Button
              type="button"
              className="gap-2"
              onClick={() => iframeRef.current?.contentWindow?.print()}
            >
              <Printer className="h-4 w-4" /> הדפס / שמור כ-PDF
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
