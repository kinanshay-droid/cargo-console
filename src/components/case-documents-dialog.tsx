import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Loader2, Paperclip, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useCurrentUser } from "@/hooks/use-current-user";

const MAX_BYTES = 25 * 1024 * 1024;

type CaseDocument = {
  id: string;
  description: string;
  file_name: string;
  file_path: string;
  file_size: number | null;
  created_at: string;
};

function fmtSize(n: number | null) {
  if (!n) return "";
  return n > 1024 * 1024
    ? `${(n / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.round(n / 1024))}KB`;
}

/** Button + dialog for a shipment's documents: description + file upload, list, open, delete. */
export function CaseDocumentsLauncher({ caseId }: { caseId: string }) {
  const qc = useQueryClient();
  const { user } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const { data: docs = [] } = useQuery({
    queryKey: ["case-documents", caseId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("case_documents")
        .select("id, description, file_name, file_path, file_size, created_at")
        .eq("case_id", caseId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as CaseDocument[];
    },
  });

  const upload = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("יש לבחור קובץ");
      if (!user?.organizationId) throw new Error("המשתמש לא משויך לארגון");
      if (file.size > MAX_BYTES) throw new Error("הקובץ גדול מדי (עד 25MB)");
      const ext = file.name.includes(".") ? file.name.split(".").pop() : "bin";
      const path = `${user.organizationId}/${caseId}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from("case-documents")
        .upload(path, file, { upsert: false, contentType: file.type || undefined });
      if (upErr) throw new Error(upErr.message);
      const { error } = await supabase.from("case_documents").insert({
        organization_id: user.organizationId,
        case_id: caseId,
        description: description.trim(),
        file_path: path,
        file_name: file.name,
        file_size: file.size,
        created_by: user.id,
      });
      if (error) {
        await supabase.storage.from("case-documents").remove([path]);
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      toast.success("המסמך הועלה");
      setDescription("");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      qc.invalidateQueries({ queryKey: ["case-documents", caseId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "ההעלאה נכשלה"),
  });

  const remove = useMutation({
    mutationFn: async (doc: CaseDocument) => {
      const { error } = await supabase.from("case_documents").delete().eq("id", doc.id);
      if (error) throw new Error(error.message);
      await supabase.storage.from("case-documents").remove([doc.file_path]);
    },
    onSuccess: () => {
      toast.success("המסמך נמחק");
      qc.invalidateQueries({ queryKey: ["case-documents", caseId] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "המחיקה נכשלה"),
  });

  async function openDoc(doc: CaseDocument) {
    const { data, error } = await supabase.storage
      .from("case-documents")
      .createSignedUrl(doc.file_path, 600);
    if (error || !data) {
      toast.error("לא ניתן לפתוח את הקובץ");
      return;
    }
    window.open(data.signedUrl, "_blank");
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        onClick={() => setOpen(true)}
      >
        <Paperclip className="h-3.5 w-3.5" />
        העלאת מסמכים
        {docs.length > 0 && (
          <span className="rounded-full bg-primary px-1.5 text-[10px] text-primary-foreground">
            {docs.length}
          </span>
        )}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent dir="rtl" className="max-w-lg text-right sm:text-right">
          <DialogHeader>
            <DialogTitle>מסמכי תיק</DialogTitle>
            <DialogDescription>הוסיפו תיאור ובחרו קובץ להעלאה.</DialogDescription>
          </DialogHeader>

          <form
            className="space-y-3 rounded-lg border bg-muted/20 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              upload.mutate();
            }}
          >
            <div className="space-y-1.5">
              <Label>תיאור הקובץ</Label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="לדוגמה: חשבונית מסחרית, אישור יבוא, תעודת משלוח"
                maxLength={200}
              />
            </div>
            <div className="space-y-1.5">
              <Label>קובץ</Label>
              <input
                ref={fileRef}
                type="file"
                className="block w-full text-sm file:me-3 file:rounded-md file:border file:bg-background file:px-3 file:py-1.5 file:text-sm"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <Button type="submit" disabled={!file || upload.isPending} className="gap-1.5">
              {upload.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Upload className="h-4 w-4" />
              )}
              {upload.isPending ? "מעלה…" : "העלאה"}
            </Button>
          </form>

          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">
              מסמכים שהועלו ({docs.length})
            </div>
            {docs.length === 0 ? (
              <div className="rounded-lg border py-5 text-center text-sm text-muted-foreground">
                עדיין לא הועלו מסמכים לתיק.
              </div>
            ) : (
              docs.map((d) => (
                <div key={d.id} className="flex items-start gap-2 rounded-lg border bg-card p-2.5">
                  <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                  <button
                    type="button"
                    onClick={() => openDoc(d)}
                    className="min-w-0 flex-1 text-right hover:underline"
                  >
                    <div className="truncate text-sm font-medium">
                      {d.description || d.file_name}
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {d.description ? `${d.file_name} · ` : ""}
                      {fmtSize(d.file_size)}
                      {fmtSize(d.file_size) ? " · " : ""}
                      {new Date(d.created_at).toLocaleDateString("he-IL")}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="מחיקה"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm("למחוק את המסמך?")) remove.mutate(d);
                    }}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
