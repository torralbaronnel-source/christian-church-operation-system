import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Loader2, QrCode } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { passQrValue, type AccountPass } from "@/features/account/account-directory";
import { getAccountPassFn } from "@/features/account/account.functions";

// The member's own church pass, one click from the account card.
//
// The QR code holds the permanent member number, which is the same value the
// attendance desk already reads from a printed pass — so nothing new has to be
// taught to the scanner. The pass is fetched when the dialog opens, so the card
// costs nothing while it is closed.

export function MemberPassDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [pass, setPass] = useState<AccountPass | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setStatus("loading");
    getAccountPassFn()
      .then((next) => {
        if (!alive) return;
        setPass(next);
        setStatus("ready");
      })
      .catch(() => {
        if (!alive) return;
        setStatus("error");
      });
    return () => {
      alive = false;
    };
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5 text-base">
            <QrCode className="h-4 w-4 text-primary" />
            My church pass
          </DialogTitle>
          <DialogDescription className="text-xs">
            Show this at the attendance desk on Sunday so you can be checked in.
          </DialogDescription>
        </DialogHeader>

        {status === "loading" && (
          <p className="flex items-center gap-2 px-1 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Getting your pass…
          </p>
        )}

        {status === "error" && (
          <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
            Could not load your pass. Close this and try again.
          </p>
        )}

        {status === "ready" && !pass && (
          <p className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground">
            Your login is not linked to a member record yet, so there is no pass to show. Ask a church
            administrator to add your email to your membership record.
          </p>
        )}

        {status === "ready" && pass && (
          <div className="space-y-3">
            <div className="rounded-lg border border-border bg-card px-4 py-4 text-center">
              <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                {pass.churchName}
              </p>
              <div className="mt-3 flex justify-center rounded-md bg-white p-3">
                <QRCodeSVG value={passQrValue(pass)} size={168} level="M" />
              </div>
              <p className="mt-3 text-sm font-semibold">{pass.fullName}</p>
              <p className="font-mono text-xs text-muted-foreground">{pass.memberNo}</p>
              {pass.ministry && <p className="mt-1 text-[10px] text-muted-foreground">{pass.ministry}</p>}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Keep this screen at full brightness when it is scanned. The number under the code can be typed in by
              hand if the camera will not read it.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
