import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { Download, IdCard, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveChurch } from "@/lib/active-church";
import { isDemoChurch } from "@/lib/demo-church";
import {
  fullName,
  memberPassPayload,
  normalizeMinistry,
  type MemberRecord,
} from "./membership-directory";
import { issueMemberPassFn } from "./membership.functions";

/**
 * The printable membership pass.
 *
 * CR80 is the international PVC badge size (3.375" x 2.125"), drawn here at
 * 1013 x 638 px — that is 300 DPI, so a card printer or a PNG download both
 * come out crisp. The ministry line is left out entirely when the member has
 * none, rather than printing an empty "Unassigned".
 *
 * What the code carries matters more than how it looks: a real church's pass
 * holds an opaque token that resolves to the person, never the church's member
 * number, because three churches may each hand "CCOS-2026-00001" to a different
 * person. The number stays printed underneath, for people to read and type.
 *
 * The code is permanent, and that is the point: it is derived from the person's
 * platform identity, so opening this card again brings back the same code, and
 * the card already in somebody's pocket keeps working for as long as they are
 * a member. There is nothing to reissue and nothing to void.
 */
const CARD_WIDTH = 1013;
const CARD_HEIGHT = 638;

function drawCard(qr: HTMLCanvasElement, member: MemberRecord, churchName: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Unable to draw the membership pass");

  const tokens = getComputedStyle(document.documentElement);
  const colour = (name: string, fallback: string) => tokens.getPropertyValue(name).trim() || fallback;
  const navy = colour("--primary", "#172B4D");
  const ink = colour("--foreground", "#202938");
  const muted = colour("--muted-foreground", "#737D8C");

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Header band with the church name.
  ctx.fillStyle = navy;
  ctx.fillRect(0, 0, CARD_WIDTH, 78);
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "600 30px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(churchName.toUpperCase().slice(0, 44), CARD_WIDTH / 2, 50);

  // QR code, high contrast, centred.
  const qrSize = 380;
  ctx.drawImage(qr, (CARD_WIDTH - qrSize) / 2, 104, qrSize, qrSize);

  ctx.fillStyle = ink;
  ctx.font = "700 38px Inter, sans-serif";
  ctx.fillText(fullName(member).toUpperCase(), CARD_WIDTH / 2, 528);

  ctx.fillStyle = navy;
  ctx.font = "600 30px monospace";
  ctx.fillText(member.permanentMemberNo, CARD_WIDTH / 2, 566);

  const ministry = normalizeMinistry(member.ministry);
  if (ministry) {
    ctx.fillStyle = muted;
    ctx.font = "22px Inter, sans-serif";
    const line = member.servingTitle ? `${ministry} • ${member.servingTitle}` : ministry;
    ctx.fillText(line.slice(0, 60), CARD_WIDTH / 2, 604);
  }

  ctx.strokeStyle = "#E5E7EB";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, CARD_WIDTH - 2, CARD_HEIGHT - 2);

  return canvas.toDataURL("image/png");
}

export function MembershipPass({
  member,
  churchName,
  compact = false,
  onNotice,
}: {
  member: MemberRecord;
  churchName: string;
  compact?: boolean;
  /** Announced outside the dialog, so a voided pass is not confirmed only inside it. */
  onNotice?: (message: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { churchId } = useActiveChurch();

  // What the QR carries. A real church gets a token from the server; the demo
  // roll keeps the old deep link, since nothing there is a real person.
  const [payload, setPayload] = useState(() => memberPassPayload(member.permanentMemberNo));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();

  const realChurch = Boolean(churchId) && !isDemoChurch(churchId);

  /**
   * Ask for this person's permanent pass.
   *
   * Safe to call as often as you like: the server derives the same token from
   * the same identity, so this is not a reissue and no card is ever retired.
   */
  const loadPass = async (announce?: string) => {
    if (!churchId) return;
    setBusy(true);
    try {
      const issued = await issueMemberPassFn({ data: { id: member.id, churchId } });
      if (issued.ok && issued.payload) {
        setPayload(issued.payload);
        if (announce) {
          setNote(announce);
          onNotice?.(announce);
        }
      } else {
        setNote(issued.error ?? "This member's pass could not be opened.");
      }
    } catch {
      setNote("This member's pass could not be opened.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    setNote(undefined);
    if (!churchId || isDemoChurch(churchId)) {
      setPayload(memberPassPayload(member.permanentMemberNo));
      return;
    }
    // Opening the card asks for the pass, and the reply is the same code every
    // time. It used to mint a new pass here, which retired the card already in
    // the member's hand — fourteen passes were killed that way in the live data.
    setPayload("");
    void loadPass();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id, member.permanentMemberNo, churchId]);

  const download = () => {
    if (!ref.current) return;
    const link = document.createElement("a");
    link.href = drawCard(ref.current, member, churchName);
    link.download = `${member.permanentMemberNo}.png`;
    link.click();
  };

  const print = () => {
    if (!ref.current) return;
    const image = drawCard(ref.current, member, churchName);
    const win = window.open("", "_blank", "width=900,height=650");
    if (!win) return;
    win.document.write(
      `<html><head><title>${member.permanentMemberNo}</title></head>` +
        `<body style="margin:0;display:grid;place-items:center">` +
        `<img src="${image}" style="width:1013px;height:638px" onload="window.print()" />` +
        `</body></html>`,
    );
    win.document.close();
  };

  const ministry = normalizeMinistry(member.ministry);

  return (
    <div className="space-y-3">
      <div
        className="mx-auto w-full max-w-[320px] overflow-hidden rounded-md border border-border bg-white text-center"
        style={{ aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}` }}
      >
        <div className="flex h-[13%] items-center justify-center truncate bg-primary px-2 text-[10px] font-semibold uppercase tracking-wide text-primary-foreground">
          {churchName}
        </div>
        <div className="flex h-[62%] items-center justify-center px-4">
          {payload ? (
            <QRCodeCanvas
              ref={ref}
              value={payload}
              size={512}
              marginSize={1}
              level="H"
              style={{ width: "100%", height: "100%", maxWidth: 220 }}
            />
          ) : (
            <p className="max-w-[200px] text-[11px] leading-relaxed text-[#737D8C]">
              No code yet. The card below can be printed once a pass is created.
            </p>
          )}
        </div>
        <div className="px-3">
          <p className="truncate text-[13px] font-bold uppercase text-[#202938]">{fullName(member)}</p>
          <p className="font-mono text-[11px] font-semibold text-primary">{member.permanentMemberNo}</p>
          {ministry && (
            <p className="truncate text-[10px] text-[#737D8C]">
              {ministry}
              {member.servingTitle ? ` • ${member.servingTitle}` : ""}
            </p>
          )}
        </div>
      </div>

      {!compact && (
        <div className="flex flex-wrap justify-center gap-2">
          {payload ? (
            <>
              <Button size="sm" onClick={download} className="text-xs">
                <Download className="h-3.5 w-3.5" /> Download PNG
              </Button>
              <Button size="sm" variant="outline" onClick={print} className="text-xs">
                <Printer className="h-3.5 w-3.5" /> Print ID card
              </Button>
            </>
          ) : null}
          {realChurch && !payload && (
            <Button size="sm" onClick={() => void loadPass()} disabled={busy} className="text-xs">
              <IdCard className="h-3.5 w-3.5" /> {busy ? "Opening…" : "Open the pass"}
            </Button>
          )}
        </div>
      )}

      {note && <p className="text-center text-[11px] text-muted-foreground">{note}</p>}
      {realChurch && (
        <p className="text-center text-[11px] text-muted-foreground">
          This card is permanent: it is the same code every time it is printed, and it identifies
          this member alone. Nothing is recorded until a church scans it, and it opens no records
          by itself.
        </p>
      )}
    </div>
  );
}
