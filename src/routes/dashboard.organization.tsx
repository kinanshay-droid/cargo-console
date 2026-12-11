import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ImagePlus, Plug, Plus, Copy, Check, Truck, RefreshCw } from "lucide-react";
import {
  fetchOrganizationLogo,
  getMyOrganization,
  updateMyOrganization,
} from "@/lib/admin.functions";
import {
  listApiPartners,
  createApiPartner,
  setApiPartnerActive,
} from "@/lib/api-partners.functions";
import {
  listCouriers,
  createCourier,
  setCourierActive,
  regenerateCourierToken,
} from "@/lib/couriers.functions";
import {
  getOrgStorageSettings,
  saveOrgStorageSettings,
  testOrgStorage,
} from "@/lib/org-storage.functions";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { AccessDenied } from "@/components/access-denied";
import { getOrgEmailSettings, saveOrgEmailSettings, testOrgEmail } from "@/lib/org-email.functions";
import { useCurrentUser } from "@/hooks/use-current-user";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/dashboard/organization")({
  head: () => ({
    meta: [
      { title: "הארגון שלי — AFIK Logistics Platform" },
      { name: "description", content: "הגדרות הארגון שלך." },
    ],
  }),
  component: OrganizationPage,
});

function OrganizationPage() {
  const qc = useQueryClient();
  const { isAdmin, isLoading: meLoading } = useCurrentUser();
  const getMyOrganizationFn = useServerFn(getMyOrganization);
  const updateMyOrganizationFn = useServerFn(updateMyOrganization);
  const fetchLogoFn = useServerFn(fetchOrganizationLogo);
  const [website, setWebsite] = useState("");
  const pullLogo = useMutation({
    mutationFn: () => fetchLogoFn({ data: { website } }),
    onSuccess: () => {
      toast.success("הלוגו נמשך מהאתר");
      qc.invalidateQueries({ queryKey: ["my-organization"] });
      qc.invalidateQueries({ queryKey: ["org-logo"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "משיכת הלוגו נכשלה"),
  });

  const { data: org, isLoading } = useQuery({
    queryKey: ["my-organization"],
    queryFn: () => getMyOrganizationFn(),
  });

  const [name, setName] = useState("");
  useEffect(() => {
    if (org) setName(org.name);
  }, [org]);

  const save = useMutation({
    mutationFn: () => updateMyOrganizationFn({ data: { name } }),
    onSuccess: () => {
      toast.success("פרטי הארגון עודכנו");
      qc.invalidateQueries({ queryKey: ["my-organization"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "העדכון נכשל"),
  });

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoUrl = org?.logoPath
    ? supabase.storage.from("org-logos").getPublicUrl(org.logoPath).data.publicUrl
    : null;

  async function setLogo(file: File | null) {
    if (!org) return;
    setUploadingLogo(true);
    try {
      let newPath: string | null = null;
      if (file) {
        if (file.size > 2 * 1024 * 1024) throw new Error("הקובץ גדול מדי (עד 2MB)");
        const ext = file.name.split(".").pop() ?? "png";
        newPath = `${org.id}/logo-${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage
          .from("org-logos")
          .upload(newPath, file, { upsert: false, contentType: file.type });
        if (error) throw error;
      }
      await updateMyOrganizationFn({ data: { logoPath: newPath } });
      if (org.logoPath) void supabase.storage.from("org-logos").remove([org.logoPath]);
      qc.invalidateQueries({ queryKey: ["my-organization"] });
      qc.invalidateQueries({ queryKey: ["org-logo"] });
      toast.success(file ? "הלוגו עודכן" : "הלוגו הוסר");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "העדכון נכשל");
    } finally {
      setUploadingLogo(false);
    }
  }

  if (!meLoading && !isAdmin) return <AccessDenied message="עמוד זה זמין רק למנהלי הארגון." />;

  return (
    <div className="mx-auto max-w-2xl" dir="rtl">
      <PageHeader title="הארגון שלי" description="פרטי הארגון והמזהים שלו." />

      {isLoading || !org ? (
        <div className="rounded-lg border bg-card p-6 text-sm text-muted-foreground">טוען…</div>
      ) : (
        <div className="space-y-6">
          <form
            className="rounded-lg border bg-card p-6"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate();
            }}
          >
            <div className="space-y-1.5">
              <Label>שם הארגון</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="mt-4 flex justify-end">
              <Button type="submit" disabled={save.isPending || name === org.name}>
                {save.isPending ? "שומר…" : "שמור שינויים"}
              </Button>
            </div>
          </form>

          <div className="rounded-lg border bg-card p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              לוגו הארגון
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              הלוגו מוצג בראש התפריט לכל משתמשי הארגון. מומלץ רקע שקוף או לבן, עד 2MB.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <div className="flex h-20 w-48 items-center justify-center rounded-lg border bg-white p-2">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt={org.name}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-muted-foreground">ללא לוגו</span>
                )}
              </div>
              <input
                id="org-logo-upload"
                type="file"
                className="hidden"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  if (f) void setLogo(f);
                }}
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={uploadingLogo}
                  onClick={() => document.getElementById("org-logo-upload")?.click()}
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  {uploadingLogo ? "מעלה…" : logoUrl ? "החלפת לוגו" : "העלאת לוגו"}
                </Button>
                {logoUrl ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploadingLogo}
                    onClick={() => void setLogo(null)}
                  >
                    הסרה
                  </Button>
                ) : null}
              </div>
            </div>
            <form
              className="mt-5 space-y-1.5 border-t pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (website.trim()) pullLogo.mutate();
              }}
            >
              <Label>או משיכה אוטומטית מאתר החברה</Label>
              <div className="flex gap-2">
                <Input
                  dir="ltr"
                  placeholder="www.company.com"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={pullLogo.isPending || !website.trim()}
                >
                  {pullLogo.isPending ? "מושך…" : "משיכת לוגו"}
                </Button>
              </div>
            </form>
          </div>

          <div className="rounded-lg border bg-card p-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              מזהים
            </h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">קוד ארגון</dt>
                <dd className="mt-1 font-mono text-base font-semibold tracking-wider text-foreground">
                  {org.code}
                </dd>
                <p className="mt-1 text-xs text-muted-foreground">
                  הקוד שמשתמשים חדשים משתמשים בו כדי להצטרף לארגון — לא ניתן לעריכה כאן.
                </p>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">נוצר בתאריך</dt>
                <dd className="mt-1 text-sm text-foreground">
                  {new Date(org.createdAt).toLocaleDateString("he-IL")}
                </dd>
              </div>
            </dl>
          </div>

          <StorageSection />
          <EmailSection />
          <ApiPartnersSection />
          <CouriersSection />
        </div>
      )}
    </div>
  );
}

// External-partner API keys: lets an outside shipping/freight company create
// cases, push status updates, and pull case info through /api/v1/* — see
// src/lib/partner-api.server.ts. Each partner gets its own key, scoped to
// only the cases it created (api_partner_id on operations_cases).
function ApiPartnersSection() {
  const qc = useQueryClient();
  const listFn = useServerFn(listApiPartners);
  const createFn = useServerFn(createApiPartner);
  const setActiveFn = useServerFn(setApiPartnerActive);

  const { data: partners, isLoading } = useQuery({
    queryKey: ["api-partners"],
    queryFn: () => listFn(),
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [newKey, setNewKey] = useState<{ name: string; apiKey: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const create = useMutation({
    mutationFn: () => createFn({ data: { name: name.trim() } }),
    onSuccess: (row) => {
      setNewKey({ name: row.name, apiKey: row.apiKey });
      setName("");
      setCreateOpen(false);
      qc.invalidateQueries({ queryKey: ["api-partners"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "יצירת השותף נכשלה"),
  });

  const toggleActive = useMutation({
    mutationFn: (vars: { id: string; active: boolean }) => setActiveFn({ data: vars }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["api-partners"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "העדכון נכשל"),
  });

  return (
    <div className="rounded-lg border bg-card p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent/15 text-accent">
            <Plug className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            חברות שילוח מחוברות ל-API
          </h2>
        </div>
        <Button type="button" size="sm" className="gap-2" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> חברת שילוח חדשה
        </Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        כל חברת שילוח מקבלת מפתח API משלה, ורואה רק את התיקים שהיא עצמה יצרה.
      </p>

      <div className="mt-4">
        {isLoading ? (
          <div className="text-sm text-muted-foreground">טוען…</div>
        ) : !partners || partners.length === 0 ? (
          <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            עדיין לא חוברו חברות שילוח חיצוניות.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">שם החברה</TableHead>
                <TableHead className="text-right">מפתח API</TableHead>
                <TableHead className="text-right">נוצר</TableHead>
                <TableHead className="text-right">שימוש אחרון</TableHead>
                <TableHead className="text-right">סטטוס</TableHead>
                <TableHead className="text-right">פעיל</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {partners.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    {p.apiKeyPrefix}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {new Date(p.createdAt).toLocaleDateString("he-IL")}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {p.lastUsedAt
                      ? new Date(p.lastUsedAt).toLocaleString("he-IL")
                      : "טרם נעשה שימוש"}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={
                        p.active ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
                      }
                    >
                      {p.active ? "פעיל" : "מושבת"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={p.active}
                      onCheckedChange={(checked) =>
                        toggleActive.mutate({ id: p.id, active: checked })
                      }
                      disabled={toggleActive.isPending}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Create partner dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent dir="rtl" className="text-right sm:text-right">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>חברת שילוח חדשה</DialogTitle>
            <DialogDescription>
              ייווצר מפתח API ייעודי לחברה זו — יוצג פעם אחת בלבד מיד לאחר היצירה.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>שם החברה</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="לדוגמה: Unifreight"
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              disabled={!name.trim() || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? "יוצר…" : "צור מפתח API"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Show-once plaintext key dialog */}
      <Dialog
        open={!!newKey}
        onOpenChange={(open) => {
          if (!open) {
            setNewKey(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent dir="rtl" className="text-right sm:text-right">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>מפתח ה-API של {newKey?.name}</DialogTitle>
            <DialogDescription>
              זהו הרגע היחיד שבו המפתח המלא יוצג. העתיקו ושמרו אותו במקום בטוח — אם הוא אבד, יש
              ליצור חברה חדשה.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-3">
            <code dir="ltr" className="flex-1 break-all text-left font-mono text-sm">
              {newKey?.apiKey}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 shrink-0"
              onClick={async () => {
                if (!newKey) return;
                await navigator.clipboard.writeText(newKey.apiKey);
                setCopied(true);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "הועתק" : "העתק"}
            </Button>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setNewKey(null)}>
              סגור
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Couriers: each courier gets a personal, no-login link
// (afiklog.com/courier/<token>) — see src/routes/courier.$token.tsx and
// src/lib/courier-portal.functions.ts. On the link they see today's
// assigned tasks, open full task details, mark pickup/delivery status, and
// upload a photo/signature as proof of delivery. Assigning a courier to a
// specific case happens on the case detail page's מעקב (CritiLog) section.
function CouriersSection() {
  const qc = useQueryClient();
  const listFn = useServerFn(listCouriers);
  const createFn = useServerFn(createCourier);
  const setActiveFn = useServerFn(setCourierActive);
  const regenerateFn = useServerFn(regenerateCourierToken);

  const { data: couriers, isLoading } = useQuery({
    queryKey: ["couriers"],
    queryFn: () => listFn(),
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [newLink, setNewLink] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);

  function linkFor(token: string): string {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://afiklog.com";
    return `${origin}/courier/${token}`;
  }

  const create = useMutation({
    mutationFn: () => createFn({ data: { name: name.trim(), phone: phone.trim() || null } }),
    onSuccess: (row) => {
      setNewLink({ name: row.name, token: row.token });
      setName("");
      setPhone("");
      setCreateOpen(false);
      qc.invalidateQueries({ queryKey: ["couriers"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "יצירת הבלדר נכשלה"),
  });

  const toggleActive = useMutation({
    mutationFn: (vars: { id: string; active: boolean }) => setActiveFn({ data: vars }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["couriers"] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : "העדכון נכשל"),
  });

  const regenerate = useMutation({
    mutationFn: (id: string) => regenerateFn({ data: { id } }),
    onSuccess: (res, id) => {
      const c = couriers?.find((c) => c.id === id);
      setNewLink({ name: c?.name ?? "", token: res.token });
      qc.invalidateQueries({ queryKey: ["couriers"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "יצירת הקישור נכשלה"),
  });

  return (
    <div className="rounded-lg border bg-card p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-warning/15 text-warning">
            <Truck className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            בלדרים ואפליקציית הבלדר
          </h2>
        </div>
        <Button type="button" size="sm" className="gap-2" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" /> בלדר חדש
        </Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        כל בלדר מקבל קישור אישי (ללא צורך בהתחברות) לרשימת המשימות שלו להיום — שיגור הקישור לנייד
        הבלדר (בוואטסאפ למשל) הוא באחריותכם. שיוך תיק לבלדר נעשה בעמוד התיק, בסעיף "מעקב".
      </p>

      <div className="mt-4">
        {isLoading ? (
          <div className="text-sm text-muted-foreground">טוען…</div>
        ) : !couriers || couriers.length === 0 ? (
          <div className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            עדיין לא נוספו בלדרים.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="text-right">שם</TableHead>
                <TableHead className="text-right">טלפון</TableHead>
                <TableHead className="text-right">שימוש אחרון</TableHead>
                <TableHead className="text-right">קישור אישי</TableHead>
                <TableHead className="text-right">פעיל</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {couriers.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground" dir="ltr">
                    {c.phone || "—"}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {c.lastUsedAt
                      ? new Date(c.lastUsedAt).toLocaleString("he-IL")
                      : "טרם נעשה שימוש"}
                  </TableCell>
                  <TableCell>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      disabled={regenerate.isPending}
                      onClick={() => regenerate.mutate(c.id)}
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> קישור חדש
                    </Button>
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={c.isActive}
                      onCheckedChange={(checked) =>
                        toggleActive.mutate({ id: c.id, active: checked })
                      }
                      disabled={toggleActive.isPending}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {/* Create courier dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent dir="rtl" className="text-right sm:text-right">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>בלדר חדש</DialogTitle>
            <DialogDescription>
              ייווצר קישור אישי לבלדר זה — יוצג פעם אחת בלבד מיד לאחר היצירה.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>שם הבלדר</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="לדוגמה: יוסי כהן"
              />
            </div>
            <div className="space-y-1.5">
              <Label>טלפון (לא חובה)</Label>
              <Input
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="050-1234567"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              disabled={!name.trim() || create.isPending}
              onClick={() => create.mutate()}
            >
              {create.isPending ? "יוצר…" : "צור קישור"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Show-once link dialog (also reused for "regenerate") */}
      <Dialog
        open={!!newLink}
        onOpenChange={(open) => {
          if (!open) {
            setNewLink(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent dir="rtl" className="text-right sm:text-right">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>הקישור האישי של {newLink?.name}</DialogTitle>
            <DialogDescription>
              זהו הרגע היחיד שבו הקישור המלא יוצג. שלחו אותו לנייד הבלדר (וואטסאפ / SMS) — אין צורך
              בהתחברות או סיסמה כדי להשתמש בו.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-3">
            <code dir="ltr" className="flex-1 break-all text-left font-mono text-sm">
              {newLink ? linkFor(newLink.token) : ""}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 shrink-0"
              onClick={async () => {
                if (!newLink) return;
                await navigator.clipboard.writeText(linkFor(newLink.token));
                setCopied(true);
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "הועתק" : "העתק"}
            </Button>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setNewLink(null)}>
              סגור
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Per-organization external file storage (any S3-compatible service). New
// shipment documents and courier proof photos go to this bucket when enabled;
// files uploaded earlier stay where they were saved.
function StorageSection() {
  const qc = useQueryClient();
  const getFn = useServerFn(getOrgStorageSettings);
  const saveFn = useServerFn(saveOrgStorageSettings);
  const testFn = useServerFn(testOrgStorage);
  const { data, isLoading } = useQuery({ queryKey: ["org-storage"], queryFn: () => getFn() });
  const [f, setF] = useState({
    enabled: false,
    endpoint: "",
    region: "us-east-1",
    bucket: "",
    accessKeyId: "",
    secretAccessKey: "",
    pathPrefix: "",
  });
  useEffect(() => {
    if (data) {
      setF((cur) => ({
        ...cur,
        enabled: data.enabled,
        endpoint: data.endpoint,
        region: data.region,
        bucket: data.bucket,
        accessKeyId: data.accessKeyId,
        pathPrefix: data.pathPrefix,
      }));
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => saveFn({ data: { ...f, secretAccessKey: f.secretAccessKey || undefined } }),
    onSuccess: () => {
      toast.success("הגדרות האחסון נשמרו");
      setF((cur) => ({ ...cur, secretAccessKey: "" }));
      qc.invalidateQueries({ queryKey: ["org-storage"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "השמירה נכשלה"),
  });
  const test = useMutation({
    mutationFn: () => testFn(),
    onSuccess: () => toast.success("החיבור לאחסון תקין — נכתב ונמחק קובץ בדיקה"),
    onError: (e) => toast.error(e instanceof Error ? e.message : "בדיקת החיבור נכשלה"),
  });

  const set = (k: keyof typeof f, v: string | boolean) => setF((cur) => ({ ...cur, [k]: v }));

  return (
    <div className="rounded-lg border bg-card p-6">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        אחסון קבצים בענן של הארגון
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        חיבור לאחסון בסגנון S3 (AWS S3, Cloudflare R2, Backblaze B2, MinIO ועוד). כשהאחסון פעיל,
        מסמכי תיק ותמונות בלדר חדשים נשמרים בו במקום באחסון ברירת המחדל. קבצים שכבר הועלו נשארים
        במקומם.
      </p>
      {isLoading || !data ? (
        <div className="mt-4 text-sm text-muted-foreground">טוען…</div>
      ) : (
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {!data.encryptionKeyConfigured && (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">
              לא הוגדר מפתח הצפנה בשרת (STORAGE_SECRET_KEY), ולכן אי אפשר לשמור פרטי גישה. יש להגדיר
              אותו ב-Cloudflare: Settings ← Variables and secrets.
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Bucket</Label>
              <Input
                dir="ltr"
                required
                value={f.bucket}
                onChange={(e) => set("bucket", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Region</Label>
              <Input
                dir="ltr"
                required
                value={f.region}
                onChange={(e) => set("region", e.target.value)}
                placeholder="us-east-1 (ב-R2: auto)"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Endpoint (לא חובה ב-AWS)</Label>
              <Input
                dir="ltr"
                value={f.endpoint}
                onChange={(e) => set("endpoint", e.target.value)}
                placeholder="https://<account>.r2.cloudflarestorage.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Access Key ID</Label>
              <Input
                dir="ltr"
                required
                value={f.accessKeyId}
                onChange={(e) => set("accessKeyId", e.target.value)}
                autoComplete="off"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Secret Access Key</Label>
              <Input
                dir="ltr"
                type="password"
                value={f.secretAccessKey}
                onChange={(e) => set("secretAccessKey", e.target.value)}
                placeholder={data.configured ? "•••••••• (השאירו ריק כדי לא לשנות)" : ""}
                autoComplete="new-password"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>תיקיית בסיס ב-Bucket (לא חובה)</Label>
              <Input
                dir="ltr"
                value={f.pathPrefix}
                onChange={(e) => set("pathPrefix", e.target.value)}
                placeholder="afik"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.enabled} onCheckedChange={(v) => set("enabled", v)} />
            שימוש באחסון הזה לקבצים חדשים
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !data.encryptionKeyConfigured}>
              {save.isPending ? "שומר…" : "שמירה"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={test.isPending || !data.configured}
              onClick={() => test.mutate()}
            >
              {test.isPending ? "בודק…" : "בדיקת חיבור"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            ההרשאה הנדרשת למפתח: כתיבה, קריאה ומחיקה ב-Bucket. הקבצים נפתחים בקישור זמני שנוצר בשרת,
            ולכן לא נדרשת הגדרת CORS.
          </p>
        </form>
      )}
    </div>
  );
}

// Per-organization outgoing email through Resend: lets the site send mail
// (e.g. shipment documents to a customs broker) from the organization's own
// verified domain.
function EmailSection() {
  const qc = useQueryClient();
  const getFn = useServerFn(getOrgEmailSettings);
  const saveFn = useServerFn(saveOrgEmailSettings);
  const testFn = useServerFn(testOrgEmail);
  const { data, isLoading } = useQuery({ queryKey: ["org-email"], queryFn: () => getFn() });
  const [f, setF] = useState({
    enabled: false,
    fromEmail: "",
    fromName: "",
    replyTo: "",
    apiKey: "",
  });
  useEffect(() => {
    if (data) {
      setF((cur) => ({
        ...cur,
        enabled: data.enabled,
        fromEmail: data.fromEmail,
        fromName: data.fromName,
        replyTo: data.replyTo,
      }));
    }
  }, [data]);

  const save = useMutation({
    mutationFn: () => saveFn({ data: { ...f, apiKey: f.apiKey || undefined } }),
    onSuccess: () => {
      toast.success("הגדרות המייל נשמרו");
      setF((cur) => ({ ...cur, apiKey: "" }));
      qc.invalidateQueries({ queryKey: ["org-email"] });
      qc.invalidateQueries({ queryKey: ["org-email-status"] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "השמירה נכשלה"),
  });
  const test = useMutation({
    mutationFn: () => testFn(),
    onSuccess: (r) => toast.success(`נשלח מייל בדיקה אל ${r.to}`),
    onError: (e) => toast.error(e instanceof Error ? e.message : "שליחת הבדיקה נכשלה"),
  });
  const set = (k: keyof typeof f, v: string | boolean) => setF((cur) => ({ ...cur, [k]: v }));

  return (
    <div className="rounded-lg border bg-card p-6">
      <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        שליחת מייל מהאתר (דומיין הארגון)
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        חיבור לשירות Resend לשליחת מיילים מהאתר בשם הארגון, כולל קבצים מצורפים. כדי להתחיל: פותחים
        חשבון ב-resend.com, מוסיפים ומאמתים את דומיין הארגון (רשומות SPF/DKIM אצל ספק ה-DNS של
        הארגון), ויוצרים מפתח API.
      </p>
      {isLoading || !data ? (
        <div className="mt-4 text-sm text-muted-foreground">טוען…</div>
      ) : (
        <form
          className="mt-4 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {!data.encryptionKeyConfigured && (
            <div className="rounded-md border border-warning/40 bg-warning/10 p-3 text-xs">
              לא הוגדר מפתח הצפנה בשרת (STORAGE_SECRET_KEY), ולכן אי אפשר לשמור את מפתח ה-API. יש
              להגדיר אותו ב-Cloudflare: Settings ← Variables and secrets.
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>כתובת שולח (מדומיין מאומת)</Label>
              <Input
                dir="ltr"
                type="email"
                required
                value={f.fromEmail}
                onChange={(e) => set("fromEmail", e.target.value)}
                placeholder="ops@yourcompany.co.il"
              />
            </div>
            <div className="space-y-1.5">
              <Label>שם השולח</Label>
              <Input value={f.fromName} onChange={(e) => set("fromName", e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>כתובת להשבה (לא חובה)</Label>
              <Input
                dir="ltr"
                type="email"
                value={f.replyTo}
                onChange={(e) => set("replyTo", e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>מפתח API של Resend</Label>
              <Input
                dir="ltr"
                type="password"
                value={f.apiKey}
                onChange={(e) => set("apiKey", e.target.value)}
                placeholder={data.configured ? "•••••••• (השאירו ריק כדי לא לשנות)" : "re_..."}
                autoComplete="new-password"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={f.enabled} onCheckedChange={(v) => set("enabled", v)} />
            אפשר שליחת מייל מהאתר
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={save.isPending || !data.encryptionKeyConfigured}>
              {save.isPending ? "שומר…" : "שמירה"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={test.isPending || !data.configured}
              onClick={() => test.mutate()}
            >
              {test.isPending ? "שולח…" : "שלח מייל בדיקה אלי"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
