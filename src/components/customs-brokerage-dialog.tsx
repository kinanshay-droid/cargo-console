import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, FileCheck2, Loader2, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { getCaseDocumentLinks } from "@/lib/org-storage.functions";
import { getOrgEmailStatus, sendCaseDocumentsEmail } from "@/lib/org-email.functions";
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
  extraEmails: [],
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
  const linksFn = useServerFn(getCaseDocumentLinks);
  const [selected, setSelected] = useState<Record<string, boolean>>({});

  const { data: docs = [] } = useQuery({
    queryKey: ["case-documents", caseId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("case_documents")
        .select("id, description, file_name, created_at")
        .eq("case_id", caseId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const chosen = docs.filter((d) => selected[d.id]);
  const [sendOpen, setSendOpen] = useState(false);
  const statusFn = useServerFn(getOrgEmailStatus);
  const directFn = useServerFn(sendCaseDocumentsEmail);
  const { data: emailStatus } = useQuery({
    queryKey: ["org-email-status"],
    queryFn: () => statusFn(),
  });
  const [recipients, setRecipients] = useState<Record<string, boolean>>({});
  const [newEmail, setNewEmail] = useState("");
  const [extraMessage, setExtraMessage] = useState("");

  // Known addresses: the broker, emails added before, and contacts on the case.
  const casePayload = ((caseRow as { payload?: unknown } | undefined)?.payload ?? {}) as Record<
    string,
    unknown
  >;
  const contactEmails: { email: string; label: string }[] = [];
  for (const key of ["pickupContacts", "deliveryContacts"] as const) {
    const list = Array.isArray(casePayload[key])
      ? (casePayload[key] as Record<string, unknown>[])
      : [];
    for (const c of list) {
      const email = typeof c.email === "string" ? c.email.trim().toLowerCase() : "";
      if (email) {
        contactEmails.push({
          email,
          label: `${typeof c.name === "string" && c.name ? c.name : "איש קשר"} (${key === "pickupContacts" ? "איסוף" : "מסירה"})`,
        });
      }
    }
  }
  const known: { email: string; label: string }[] = [];
  const addKnown = (email: string, label: string) => {
    const e = email.trim().toLowerCase();
    if (e && !known.some((k) => k.email === e)) known.push({ email: e, label });
  };
  addKnown(form.brokerEmail, form.brokerName ? `${form.brokerName} (עמיל)` : "עמיל");
  for (const e of form.extraEmails ?? []) addKnown(e, "נוסף ידנית");
  for (const c of contactEmails) addKnown(c.email, c.label);
  const chosenEmails = known.filter((k) => recipients[k.email]).map((k) => k.email);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail.trim());

  const openSend = () => {
    const first = form.brokerEmail.trim().toLowerCase();
    setRecipients(first ? { [first]: true } : {});
    setNewEmail("");
    setExtraMessage("");
    setSendOpen(true);
  };
  const addEmail = () => {
    const e = newEmail.trim().toLowerCase();
    if (!emailOk) return;
    setForm((f) => ({ ...f, extraEmails: Array.from(new Set([...(f.extraEmails ?? []), e])) }));
    setRecipients((r) => ({ ...r, [e]: true }));
    setNewEmail("");
  };

  const send = useMutation({
    mutationFn: async () => {
      const links = await linksFn({ data: { ids: chosen.map((d) => d.id) } });
      const code = (caseRow as { case_code?: string } | undefined)?.case_code ?? "";
      const lines = [
        form.brokerName ? `שלום ${form.brokerName},` : "שלום,",
        "",
        `מצורפים המסמכים לתיק ${code}${form.declarationNumber ? ` (רשימון ${form.declarationNumber})` : ""}:`,
        "",
        ...links.map((l) => `${l.description ? `${l.description} - ` : ""}${l.name}\n${l.url}`),
        "",
        "הקישורים תקפים ל-7 ימים.",
        ...(extraMessage.trim() ? ["", extraMessage.trim()] : []),
      ];
      return { body: lines.join("\n"), subject: `מסמכים לתיק ${code}` };
    },
    onSuccess: async ({ body, subject }) => {
      try {
        await navigator.clipboard.writeText(body);
      } catch {
        /* clipboard unavailable */
      }
      const href = `mailto:${chosenEmails.join(",")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      if (href.length <= 1900) {
        window.location.href = href;
        toast.success("נפתחה הודעת מייל. ההודעה הועתקה גם ללוח");
      } else {
        toast.success("ההודעה ארוכה מדי לפתיחה אוטומטית. היא הועתקה ללוח, הדביקי אותה במייל");
      }
      // Keep any newly added addresses on the case.
      saveFn({ data: { id: caseId, customs: form } }).then(() =>
        qc.invalidateQueries({ queryKey: ["operations-case", caseId] }),
      );
      setSendOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || "הכנת ההודעה נכשלה"),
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

  const sendDirect = useMutation({
    mutationFn: () => {
      const code = (caseRow as { case_code?: string } | undefined)?.case_code ?? "";
      const text = [
        form.brokerName ? `שלום ${form.brokerName},` : "שלום,",
        "",
        `מצורפים המסמכים לתיק ${code}${form.declarationNumber ? ` (רשימון ${form.declarationNumber})` : ""}:`,
        ...chosen.map((d) => `- ${d.description ? `${d.description}: ` : ""}${d.file_name}`),
        ...(extraMessage.trim() ? ["", extraMessage.trim()] : []),
      ].join("\n");
      return directFn({
        data: {
          docIds: chosen.map((d) => d.id),
          to: chosenEmails,
          subject: `מסמכים לתיק ${code}`,
          message: text,
        },
      });
    },
    onSuccess: (r) => {
      toast.success(`נשלח מייל עם ${r.files} קבצים אל ${r.sent} נמענים`);
      saveFn({ data: { id: caseId, customs: form } }).then(() =>
        qc.invalidateQueries({ queryKey: ["operations-case", caseId] }),
      );
      setSendOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || "השליחה נכשלה"),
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
          <div className="space-y-2 rounded-lg border p-3">
            <div className="text-sm font-semibold">שליחת מסמכים לעמיל</div>
            {docs.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                אין מסמכים בתיק. אפשר להעלות מסמכים בכפתור "העלאת מסמכים".
              </p>
            ) : (
              <div className="max-h-40 space-y-1.5 overflow-y-auto">
                {docs.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={!!selected[d.id]}
                      onCheckedChange={(v) => setSelected((s) => ({ ...s, [d.id]: v === true }))}
                    />
                    <span className="truncate">
                      {d.description ? `${d.description} · ` : ""}
                      {d.file_name}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                className="gap-1.5"
                disabled={chosen.length === 0}
                onClick={openSend}
              >
                <Send className="h-4 w-4" />
                שלח לעמיל ({chosen.length})
              </Button>
              {docs.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="gap-1.5"
                  onClick={() =>
                    setSelected(
                      chosen.length === docs.length
                        ? {}
                        : Object.fromEntries(docs.map((d) => [d.id, true])),
                    )
                  }
                >
                  <Copy className="h-3.5 w-3.5" />
                  {chosen.length === docs.length ? "נקה בחירה" : "בחר הכל"}
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              בלחיצה נפתח חלון לבחירת נמענים ואישור הקבצים. ההודעה כוללת קישורים להורדה (תקפים 7
              ימים), והקבצים עצמם לא מצורפים.
            </p>
          </div>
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
      <Dialog open={sendOpen} onOpenChange={setSendOpen}>
        <DialogContent className="max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle>שליחת מסמכים</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 text-sm font-semibold">קבצים לשליחה ({chosen.length})</div>
              <div className="max-h-32 space-y-1 overflow-y-auto rounded-lg border p-2">
                {docs.map((d) => (
                  <label key={d.id} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={!!selected[d.id]}
                      onCheckedChange={(v) => setSelected((s) => ({ ...s, [d.id]: v === true }))}
                    />
                    <span className="truncate">
                      {d.description ? `${d.description} · ` : ""}
                      {d.file_name}
                    </span>
                  </label>
                ))}
              </div>
            </div>
            <div>
              <div className="mb-1.5 text-sm font-semibold">נמענים</div>
              {known.length === 0 && (
                <p className="mb-1.5 text-xs text-muted-foreground">
                  אין כתובות מייל בתיק. הוסיפי כתובת למטה.
                </p>
              )}
              <div className="space-y-1.5">
                {known.map((k) => (
                  <label key={k.email} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={!!recipients[k.email]}
                      onCheckedChange={(v) =>
                        setRecipients((r) => ({ ...r, [k.email]: v === true }))
                      }
                    />
                    <span>{k.label}</span>
                    <span dir="ltr" className="text-xs text-muted-foreground">
                      {k.email}
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <Input
                  dir="ltr"
                  type="email"
                  placeholder="הוספת כתובת מייל"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addEmail();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="gap-1"
                  onClick={addEmail}
                  disabled={!emailOk}
                >
                  <Plus className="h-4 w-4" />
                  הוסף
                </Button>
              </div>
            </div>
            <div>
              <Label className="mb-1 block text-xs">הודעה נוספת (לא חובה)</Label>
              <Textarea
                rows={2}
                value={extraMessage}
                onChange={(e) => setExtraMessage(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setSendOpen(false)}>
                ביטול
              </Button>
              <Button
                variant={emailStatus?.enabled ? "outline" : "default"}
                className="gap-1.5"
                disabled={chosen.length === 0 || chosenEmails.length === 0 || send.isPending}
                onClick={() => send.mutate()}
              >
                {send.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                פתח בתוכנת המייל
              </Button>
              {emailStatus?.enabled && (
                <Button
                  className="gap-1.5"
                  disabled={
                    chosen.length === 0 || chosenEmails.length === 0 || sendDirect.isPending
                  }
                  onClick={() => sendDirect.mutate()}
                >
                  {sendDirect.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  שלח מהאתר עם קבצים מצורפים ({chosenEmails.length})
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
