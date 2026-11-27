import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Panel, Pill, Empty, Choice, Notice, SubmitButton, Tone } from "@/components/ui-parts";

// Small, quiet building blocks for the events and attendance screens.
// Same visual language as the finance and console screens: dense text, 1px
// borders and a muted palette, so both pages feel like one product.
//
// Panel, Pill, Empty, Choice, Notice and SubmitButton are shared with the
// finance screens and live in @/components/ui-parts so a fix lands once.
// Field and Modal stay here because this kit is the roomier one: the label
// carries an "optional" tag and the sheet is a fixed height with its own
// scroller, so the title stays put and the buttons stay reachable.

export { Panel, Pill, Empty, Choice, Notice, SubmitButton };
export type { Tone };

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
            <DialogDescription className="text-[11px] leading-relaxed">
              {description}
            </DialogDescription>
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
