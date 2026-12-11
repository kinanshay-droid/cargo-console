import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileCheck2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getCase, saveCaseCustoms, type CaseCustoms } from "@/lib/operations.functions";

const STATUS_LABEL: Record<CaseCustoms["status"], string> = {
  not_started: "טרם התחיל",
  docs_sent: "מסמכים נשלחו לעמיל",
  in_process: "בטיפול העמיל",
  released: "שוחרר ממכס",
};

const EMPTY: CaseCustoms = {
  brokerName: "",
  brokerPhone: "",
  brokerEmail: "",
  declarationNumber: "",
  status: "not_started",
  dutyAmount: "",
  vatAmount: "",
  currency: "ILS",
  clearanceDate: "",
  notes: "",
};

function readCustoms(payload: unknown): CaseCustoms {
  const p = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
  const c = p.customs && typeof p.customs === "object" ? (p.customs as Partial<CaseCustoms>) : {};
  return { ...EMPTY, ...c };
}

/** Button + dialog for managing the customs-brokerage side of a shipment case. */
export function CustomsBrokerageLauncher({ caseId }: { caseId: string }) {
  const qc = useQueryClient();
  const getFn = useServerFn(getCase);
  const saveFn = useServerFn(saveCaseCustoms);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<CaseCustoms>(EMPTY);

  const { data: caseRow } = useQuery({
    queryKey: ["operations-case", caseId],
    queryFn: () => getFn({ data: { id: caseId } }),
  });
  const saved = readCustoms(caseRow?.payload);

  useEffect(() => {
    if (open) setForm(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const save = useMutation({
    mutationFn: () => saveFn({ data: { id: caseId, customs: form } }),
    onSuccess: () => {
      toast.success("פרטי עמילות המכס נשמרו");
      qc.invalidateQueries({ queryKey: ["operations-case", caseId] });
      setOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || "השמירה נכשלה"),
  });

  const set = <K extends keyof CaseCustoms>(k: K, v: CaseCustoms[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <FileCheck2 className="h-4 w-4" />
        עמילות מכס
        {saved.status !== "not_started" && (
          <Badge variant="secondary" className="ms-1 px-1.5 text-[10px]">
            {STATUS_LABEL[saved.status]}
          </Badge>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl" dir="rtl">
          <DialogHeader>
            <DialogTitle>עמילות מכס</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <Label className="mb-1 block text-xs">סטטוס שחרור</Label>
              <Select
                value={form.status}
                onValueChange={(v) => set("status", v as CaseCustoms["status"])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(STATUS_LABEL) as CaseCustoms["status"][]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {STATUS_LABEL[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs">שם העמיל / משרד העמילות</Label>
              <Input value={form.brokerName} onChange={(e) => set("brokerName", e.target.value)} />
            </div>
            <div>
              <Label className="mb-1 block text-xs">טלפון</Label>
              <Input
                value={form.brokerPhone}
                onChange={(e) => set("brokerPhone", e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">אימייל</Label>
              <Input
                type="email"
                value={form.brokerEmail}
                onChange={(e) => set("brokerEmail", e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">מספר רשימון / הצהרה</Label>
              <Input
                value={form.declarationNumber}
                onChange={(e) => set("declarationNumber", e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">מכס</Label>
              <Input
                inputMode="decimal"
                value={form.dutyAmount}
                onChange={(e) => set("dutyAmount", e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">מע"מ</Label>
              <Input
                inputMode="decimal"
                value={form.vatAmount}
                onChange={(e) => set("vatAmount", e.target.value)}
              />
            </div>
            <div>
              <Label className="mb-1 block text-xs">מטבע</Label>
              <Select value={form.currency} onValueChange={(v) => set("currency", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ILS">ILS</SelectItem>
                  <SelectItem value="USD">USD</SelectItem>
                  <SelectItem value="EUR">EUR</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1 block text-xs">תאריך שחרור</Label>
              <Input
                type="date"
                value={form.clearanceDate}
                onChange={(e) => set("clearanceDate", e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="mb-1 block text-xs">הערות</Label>
              <Textarea
                rows={3}
                value={form.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            מסמכי מכס (רשימון, חשבונית, אישורי שחרור) אפשר לצרף בכפתור "העלאת מסמכים".
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              ביטול
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending}>
              {save.isPending && <Loader2 className="me-1 h-4 w-4 animate-spin" />}
              שמור
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
