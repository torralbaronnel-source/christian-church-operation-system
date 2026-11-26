import type { ReactNode } from "react";
import { CircleAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// Small, quiet building blocks for the events and attendance screens.
// Same visual language as the finance and console screens: dense text, 1px
// borders and a muted palette, so both pages feel like one product.

export function Panel({
  title,
  description,
  actions,
  children,
  padded = true,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
  padded?: boolean;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-xs font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-[11px] text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className={padded ? "p-4" : ""}>{children}</div>
    </section>
  );
}

const tones = {
  green: "border-emerald-200 bg-emerald-50 text-emerald-700",
  amber: "border-amber-200 bg-amber-50 text-amber-700",
  red: "border-rose-200 bg-rose-50 text-rose-700",
  blue: "border-sky-200 bg-sky-50 text-sky-700",
  gray: "border-border bg-muted/50 text-muted-foreground",
} as const;

export type Tone = keyof typeof tones;

export function Pill({ tone = "gray", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Field({
  label,
  id,
  hint,
  error,
  optional,
  children,
}: {
  label: string;
  id: string;
  hint?: string;
  error?: string | undefined;
  /** Marked with a small tag instead of printing "(optional)" in the label. */
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="evt-label">
          {label}
        </label>
        {optional && (
          <span className="text-[10px] font-normal text-muted-foreground/80">optional</span>
        )}
      </div>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p className="mt-1 flex items-start gap-1 text-[10px] text-destructive">
          <CircleAlert className="mt-px h-3 w-3 shrink-0" aria-hidden />
          <span className="min-w-0">{error}</span>
        </p>
      ) : (
        hint && <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}

/** A quiet rule between the groups of a long form: When, Where, Details. */
export function FormSection({ children }: { children: ReactNode }) {
  return <p className="evt-section pt-1">{children}</p>;
}

/** Native select styled to match the rest of the console. */
export function Choice({
  id,
  value,
  onChange,
  options,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function Notice({
  tone = "red",
  children,
  onDismiss,
}: {
  tone?: "red" | "amber" | "blue";
  children: ReactNode;
  onDismiss?: () => void;
}) {
  const style =
    tone === "red"
      ? "border-rose-200 bg-rose-50 text-rose-800"
      : tone === "amber"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-sky-200 bg-sky-50 text-sky-800";
  return (
    <p className={`flex items-start gap-2 rounded-md border px-3 py-2 text-[11px] ${style}`}>
      <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      {onDismiss && (
        <button type="button" onClick={onDismiss} aria-label="Dismiss" className="shrink-0 hover:opacity-70">
          ×
        </button>
      )}
    </p>
  );
}

export function Empty({
  icon: Icon,
  title,
  text,
  action,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full border border-border bg-muted/50 text-muted-foreground">
        <Icon className="h-4 w-4" />
      </span>
      <p className="mt-3 text-xs font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-[11px] text-muted-foreground">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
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
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {/* The sheet is a fixed height with its own scroller, so the title stays
       * at the top and the buttons at the bottom however long the form gets. */}
      <DialogContent className="flex max-h-[92vh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-xl sm:rounded-xl">
        <DialogHeader className="border-b border-border px-5 py-4 text-left">
          <DialogTitle className="text-base leading-tight">{title}</DialogTitle>
          {description && (
            <DialogDescription className="text-[11px] leading-relaxed">{description}</DialogDescription>
          )}
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <DialogFooter className="gap-2 border-t border-border bg-muted/30 px-5 py-3">
          {footer}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SubmitButton({ busy, label, form }: { busy: boolean; label: string; form?: string }) {
  return (
    <Button type="submit" form={form} size="sm" disabled={busy} className="text-xs">
      {busy ? "Saving…" : label}
    </Button>
  );
}

