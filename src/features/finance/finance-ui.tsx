import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoney } from "./finance-directory";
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
}: {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  tone?: "positive" | "negative" | "neutral";
}) {
  const valueTone =
    tone === "positive"
      ? "text-emerald-700"
      : tone === "negative"
        ? "text-rose-700"
        : "text-foreground";
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
        <Icon className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      </div>
      <p className={`mt-2 text-xl font-semibold tabular-nums leading-none ${valueTone}`}>{value}</p>
      {hint && <p className="mt-1.5 text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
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
