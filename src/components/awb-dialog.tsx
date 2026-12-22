import { useMemo, useRef, useState } from "react";
import { Plane, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buildAwbHtml, type AwbData } from "@/lib/awb-document";

/** Button + dialog that shows the case's details as an Air Waybill and prints it. */
export function AwbLauncher({ data }: { data: AwbData }) {
  const [open, setOpen] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const html = useMemo(() => buildAwbHtml(data), [data]);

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
        <DialogContent dir="rtl" className="max-h-[92vh] max-w-4xl overflow-y-auto">
          <DialogHeader className="text-right sm:text-right">
            <DialogTitle>שטר מטען אווירי (AWB)</DialogTitle>
            <DialogDescription>
              הפרטים מתוך התיק בתצורת שטר מטען. שדות שלא עודכנו בתיק נשארים ריקים.
            </DialogDescription>
          </DialogHeader>
          <iframe
            ref={iframeRef}
            srcDoc={html}
            title="AWB"
            className="h-[70vh] w-full rounded-lg border bg-white"
          />
          <div className="flex justify-end">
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
