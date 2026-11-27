import type { ReactNode } from "react";
import { TriangleAlert, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

// The quiet building blocks two feature kits had copied from one another.
// They live here once so a fix to the panel header or the pill colour cannot
// land on one screen and miss the other. `Field` and `Modal` stay in each
// feature because those genuinely differ: the events kit has the roomier
// label and the fixed-height sheet, the finance kit keeps its compact form.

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
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${tones[tone]}`}
    >
      {children}
    </span>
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
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 hover:opacity-70"
        >
          ×
        </button>
      )}
    </p>
  );
}

export function SubmitButton({
  busy,
  label,
  form,
}: {
  busy: boolean;
  label: string;
  form?: string;
}) {
  return (
    <Button type="submit" form={form} size="sm" disabled={busy} className="text-xs">
      {busy ? "Saving…" : label}
    </Button>
  );
}
