import { useEffect, useRef, useState, type ReactNode } from "react";
import { CalendarRange, Check, Loader2, Paperclip, Upload, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { uploadProblem } from "@/lib/storage-rules";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  allTableDates,
  formatMoney,
  resolveTableDateRange,
  tableDateLabels,
  tableDatePresets,
  type TableDateRange,
} from "./finance-directory";
import { Panel, Pill, Empty, Choice, Notice, SubmitButton, type Tone } from "@/components/ui-parts";

// Shared, quiet building blocks for the finance screens.
// Same visual language as the platform console: dense text, 1px borders and
// tabular figures, so amounts line up in a column and are easy to compare.
//
// Panel, Pill, Empty, Choice, Notice and SubmitButton are shared with the
// events screens and live in @/components/ui-parts so a fix lands once.
// Money, Kpi, Meter, Field and Modal stay here: amounts, KPI tiles and the
// budget bar are finance's own, and this kit's Field and Modal are the
// compact variants its dialogs were built around.

export { Panel, Pill, Empty, Choice, Notice, SubmitButton };
export type { Tone };

export function Money({ minor, className = "" }: { minor: number; className?: string }) {
  return <span className={`tabular-nums ${className}`}>{formatMoney(minor)}</span>;
}

export function Kpi({
  label,
  value,
  hint,
  icon: Icon,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  tone?: "positive" | "negative" | "neutral";
  /**
   * Opens the records behind the figure. A summary a treasurer can press is the
   * difference between reading a number and checking it: every card leads to the
   * rows it was counted from, so nobody has to hunt for them.
   */
  onClick?: () => void;
}) {
  const valueTone =
    tone === "positive"
      ? "text-emerald-700"
      : tone === "negative"
        ? "text-rose-700"
        : "text-foreground";

  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      </div>
      <p className={`mt-2 text-xl font-semibold tabular-nums leading-none ${valueTone}`}>{value}</p>
      {hint && <p className="mt-1.5 text-[10px] text-muted-foreground">{hint}</p>}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="rounded-lg border border-border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {body}
      </button>
    );
  }

  return <div className="rounded-lg border border-border bg-card p-4">{body}</div>;
}

export function Field({
  label,
  id,
  hint,
  error,
  children,
}: {
  label: string;
  id: string;
  hint?: string;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-[11px] font-medium text-foreground">
        {label}
      </label>
      <div className="mt-1">{children}</div>
      {error ? (
        <p className="mt-1 text-[10px] text-destructive">{error}</p>
      ) : (
        hint && <p className="mt-1 text-[10px] text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** Coloured progress bar used by the budget tracker. */
export function Meter({ percent, tone }: { percent: number; tone: Tone }) {
  const fill =
    tone === "green"
      ? "bg-emerald-500"
      : tone === "amber"
        ? "bg-amber-500"
        : tone === "red"
          ? "bg-rose-500"
          : "bg-sky-500";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className={`h-full rounded-full ${fill}`}
        style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
      />
    </div>
  );
}

/** Dialog wrapper that keeps every finance form on the same chrome. */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer: ReactNode;
  busy?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-sm">{title}</DialogTitle>
          {description && (
            <DialogDescription className="text-[11px]">{description}</DialogDescription>
          )}
        </DialogHeader>
        <div className="space-y-3">{children}</div>
        <DialogFooter className="gap-2">{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Side sheet for a recording form.
 *
 * A treasurer fills these in while looking at a receipt, and a long form in a
 * small centred dialog means scrolling a window inside a window. A drawer gives
 * the fields the full height of the screen, keeps the title and the Save button
 * pinned, and can group the fields in sections.
 *
 * It also guards unsaved work: once anything inside has been changed, closing
 * asks first. The guard watches real change events, so a form that was opened
 * and put away untouched closes without a question.
 */
export function Drawer({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string | undefined;
  children: ReactNode;
  footer: ReactNode;
  busy?: boolean | undefined;
}) {
  const [changed, setChanged] = useState(false);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    if (open) {
      setChanged(false);
      setAsking(false);
    }
  }, [open]);

  function attemptClose() {
    if (busy) return;
    if (changed) {
      setAsking(true);
      return;
    }
    onClose();
  }

  return (
    <Sheet open={open} onOpenChange={(next) => !next && attemptClose()}>
      <SheetContent
        side="right"
        className="flex w-full flex-col gap-0 p-0 sm:max-w-xl"
        // Radix closes on outside press; the guard above decides whether it may.
      >
        <SheetHeader className="shrink-0 border-b border-border px-4 py-3 text-left">
          <SheetTitle className="text-sm">{title}</SheetTitle>
          {description && (
            <SheetDescription className="text-[11px]">{description}</SheetDescription>
          )}
        </SheetHeader>

        <div
          className="min-h-0 flex-1 overflow-y-auto px-4 py-3"
          onChangeCapture={() => setChanged(true)}
        >
          <div className="space-y-3">{children}</div>
        </div>

        <div className="shrink-0 border-t border-border bg-card px-4 py-3">
          {asking ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-foreground">Discard what you typed?</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-xs"
                  onClick={() => setAsking(false)}
                >
                  Keep editing
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="text-xs"
                  onClick={() => {
                    setAsking(false);
                    setChanged(false);
                    onClose();
                  }}
                >
                  Discard
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex justify-end gap-2">{footer}</div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** A titled group of fields, so a long form reads as a few short questions. */
export function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description?: string | undefined;
  children: ReactNode;
}) {
  return (
    <section className="rounded-md border border-border">
      <div className="border-b border-border bg-muted/30 px-3 py-2">
        <p className="text-[11px] font-semibold text-foreground">{title}</p>
        {description && <p className="mt-0.5 text-[10px] text-muted-foreground">{description}</p>}
      </div>
      <div className="space-y-3 p-3">{children}</div>
    </section>
  );
}

/**
 * The fund picker every recording form shares.
 *
 * Every form that moves money has to name the fund it moves, and three of them
 * had hand-written the same `<select>` with the same classes and the same option
 * loop. One copy means a fund list that reads the same everywhere, and a change
 * to how a fund is shown lands on all of them at once.
 */
export function FundSelect({
  id,
  value,
  onChange,
  funds,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  funds: { id: string; name: string }[];
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
    >
      {funds.map((fund) => (
        <option key={fund.id} value={fund.id}>
          {fund.name}
        </option>
      ))}
    </select>
  );
}

/**
 * The cash-or-bank picker, with the balance shown where it matters.
 *
 * A transfer names two doors, so the sender's list carries its balance — that is
 * what tells a treasurer whether the money is there to move. The receiving list
 * stays plain, because how much a door already holds is not how much you put in.
 */
export function AccountSelect({
  id,
  value,
  onChange,
  accounts,
  showBalance = false,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  accounts: { id: string; name: string; balanceMinor: number }[];
  showBalance?: boolean | undefined;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
    >
      {accounts.map((account) => (
        <option key={account.id} value={account.id}>
          {showBalance ? `${account.name} · ${formatMoney(account.balanceMinor)}` : account.name}
        </option>
      ))}
    </select>
  );
}

/**
 * The date control every finance list shares.
 *
 * A treasurer is usually asked for one stretch of time — "the March offerings",
 * "the 3rd to the 14th for the auditor" — so this offers the four stretches a
 * church reports on plus a custom pair of dates, and then says in the button
 * which range is actually in force. A filter you cannot read back is how a
 * total gets quoted for the wrong month.
 *
 * The label comes from resolveTableDateRange, the same function that decides
 * which rows match, so the words and the rows cannot disagree.
 */
export function DateRangeFilter({
  value,
  onChange,
  label = "All dates",
}: {
  value: TableDateRange;
  onChange: (next: TableDateRange) => void;
  label?: string;
}) {
  const resolved = resolveTableDateRange(value);
  const active = value.preset !== "all";

  function choose(preset: (typeof tableDatePresets)[number]) {
    if (preset === "custom") {
      // Start the custom boxes on whatever is on screen now, so the reader
      // adjusts two dates instead of working out where the month began.
      const from = value.from ?? resolved.start ?? "";
      const to = value.to ?? resolved.end ?? "";
      onChange({ preset, from, to });
      return;
    }
    onChange(preset === "all" ? allTableDates : { preset });
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant={active ? "default" : "outline"}
          className="h-7 gap-1 px-2 text-[11px]"
          aria-label={`Date filter: ${active ? resolved.label : "all dates"}`}
        >
          <CalendarRange className="h-3 w-3" aria-hidden />
          <span className="max-w-36 truncate">{active ? resolved.label : label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2">
        <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Show dates
        </p>
        <ul className="space-y-0.5">
          {tableDatePresets.map((preset) => {
            const on = value.preset === preset;
            return (
              <li key={preset}>
                <button
                  type="button"
                  onClick={() => choose(preset)}
                  aria-pressed={on}
                  className={`flex w-full items-center justify-between gap-2 rounded px-1 py-1 text-left text-[11px] hover:bg-muted/60 ${
                    on ? "font-semibold text-foreground" : "text-muted-foreground"
                  }`}
                >
                  <span>{tableDateLabels[preset]}</span>
                  {on && <Check className="h-3 w-3" aria-hidden />}
                </button>
              </li>
            );
          })}
        </ul>

        {value.preset === "custom" && (
          <div className="mt-2 space-y-2 border-t border-border pt-2">
            <div>
              <label htmlFor="finance-date-from" className="text-[10px] font-medium text-foreground">
                From
              </label>
              <input
                id="finance-date-from"
                type="date"
                value={value.from ?? ""}
                onChange={(event) => onChange({ ...value, from: event.target.value })}
                className="mt-0.5 h-7 w-full rounded-md border border-input bg-background px-1.5 text-[11px]"
              />
            </div>
            <div>
              <label htmlFor="finance-date-to" className="text-[10px] font-medium text-foreground">
                To
              </label>
              <input
                id="finance-date-to"
                type="date"
                value={value.to ?? ""}
                onChange={(event) => onChange({ ...value, to: event.target.value })}
                className="mt-0.5 h-7 w-full rounded-md border border-input bg-background px-1.5 text-[11px]"
              />
            </div>
            <p className="text-[10px] text-muted-foreground">{resolved.label}</p>
          </div>
        )}

        {active && (
          <div className="mt-2 border-t border-border pt-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-6 w-full text-[11px]"
              onClick={() => onChange(allTableDates)}
            >
              Show every date
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Read a picked file as base64, which is what the upload call carries. */
async function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file. Try another one."));
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * The one place the paper behind an expense is filed.
 *
 * A receipt used to be a bare link box, so a treasurer had to put the photo
 * somewhere else before the church's own records could point at it. This takes
 * the file itself and stores it in the church's folder, and keeps the link box
 * underneath for anyone who already has the bill in Drive.
 *
 * The size and type rules are `uploadProblem`, the very function the worker
 * runs, so an oversized scan is refused here with the same sentence the server
 * would have sent instead of travelling to the edge to be turned away.
 */
export function AttachmentField({
  id,
  value,
  onChange,
  onUpload,
  label = "Receipt or bill (optional)",
  hint = "A PDF, a CSV, or a photo of the receipt. Up to 8 MB.",
}: {
  id: string;
  value: string;
  onChange: (url: string) => void;
  onUpload: (file: { fileName: string; contentType: string; dataBase64: string }) => Promise<{
    ok: boolean;
    url?: string;
    error?: string;
  }>;
  label?: string;
  hint?: string;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState("");

  async function take(file: File) {
    setError(null);
    const contentType = file.type || "application/octet-stream";
    // The same rule the worker applies, run here first so the answer is instant.
    const problem = uploadProblem({
      category: "financial-documents",
      contentType,
      byteLength: file.size,
    });
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setPicked(file.name);
    try {
      const dataBase64 = await readAsBase64(file);
      const result = await onUpload({ fileName: file.name, contentType, dataBase64 });
      if (result.ok && result.url) {
        onChange(result.url);
        setPicked("");
      } else {
        setError(result.error ?? "That file could not be attached.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That file could not be attached.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <Field label={label} id={id} hint={hint}>
      <div className="rounded-md border border-dashed border-border bg-muted/20 px-2 py-1.5">
        <div className="flex items-center justify-between gap-2">
          {value ? (
            <a
              href={value}
              target="_blank"
              rel="noreferrer"
              className="min-w-0 truncate text-[11px] text-primary underline"
            >
              <Paperclip className="mr-1 inline h-3 w-3" aria-hidden />
              Open the attached file
            </a>
          ) : (
            <span className="min-w-0 truncate text-[11px] text-muted-foreground">
              {busy ? `Uploading ${picked}…` : "No file attached yet."}
            </span>
          )}
          <div className="flex shrink-0 items-center gap-1">
            <Button
              type="button"
              size="sm"
              variant={value ? "ghost" : "outline"}
              className="h-6 text-[11px]"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              {busy ? (
                <Loader2 className="mr-1 h-3 w-3 animate-spin" aria-hidden />
              ) : (
                <Upload className="mr-1 h-3 w-3" aria-hidden />
              )}
              {busy ? "Uploading…" : value ? "Replace" : "Choose a file"}
            </Button>
            {value && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-6 text-[11px] text-muted-foreground"
                disabled={busy}
                onClick={() => {
                  onChange("");
                  setError(null);
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </div>
        <input
          ref={fileRef}
          id={`${id}-file`}
          type="file"
          accept=".pdf,.csv,.png,.jpg,.jpeg,.webp"
          className="sr-only"
          aria-label="Choose a receipt or bill to attach"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void take(file);
          }}
        />
        {error && (
          <p className="mt-1 text-[10px] text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
      <Input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1.5 h-7 text-[11px]"
        placeholder="Or paste a link instead (https://…)"
      />
    </Field>
  );
}
