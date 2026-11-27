import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Placeholders shaped like the real thing, so nothing jumps when the data lands.
 *
 * Each piece mirrors the height and rhythm of the block it stands in for: a
 * card-shaped bar where a card goes, a table head where the table goes. A box of
 * arbitrary size is worse than no skeleton, because the real content then shoves
 * the page around as it appears.
 */

/** One bar. Widths are set by the caller so a stack looks like text, not a wall. */
export function Bone({ className }: { className?: string }) {
  return <div className={cn("portal-bone rounded-md", className)} aria-hidden />;
}

/** A line of text, with the last line shortened the way real paragraphs are. */
export function BoneText({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2" aria-hidden>
      {Array.from({ length: lines }).map((_, index) => (
        <Bone key={index} className={cn("h-3", index === lines - 1 ? "w-2/3" : "w-full")} />
      ))}
    </div>
  );
}

/** The page title and its quiet subtitle. */
export function PageHeaderSkeleton() {
  return (
    <div className="mb-5 space-y-2" aria-hidden>
      <Bone className="h-6 w-48" />
      <Bone className="h-3 w-72" />
    </div>
  );
}

/** The tiles across the top of a dashboard or report. */
export function StatTilesSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="rounded-lg border border-border bg-card p-4">
          <Bone className="h-3 w-24" />
          <Bone className="mt-3 h-7 w-16" />
          <Bone className="mt-2 h-3 w-32" />
        </div>
      ))}
    </div>
  );
}

/** A card with a heading and a few lines under it. */
export function CardSkeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4" aria-hidden>
      <Bone className="h-4 w-32" />
      <div className="mt-3">
        <BoneText lines={lines} />
      </div>
    </div>
  );
}

/** Rows of a list or table, with a column split that reads like real cells. */
export function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="divide-y divide-border rounded-lg border border-border bg-card" aria-hidden>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 px-4 py-3">
          <Bone className="h-8 w-8 shrink-0 rounded-full" />
          <Bone className="h-3 flex-1" />
          <Bone className="h-3 w-20 shrink-0" />
        </div>
      ))}
    </div>
  );
}

/**
 * The whole church portal while its session is checked: the shell's own frame
 * around the bones, so the real shell does not slide in over a blank page.
 */
export function PortalSkeleton({ label }: { label?: string }) {
  return (
    <div className={cn("min-h-screen bg-background")} aria-busy="true" aria-live="polite">
      {label && <span className="sr-only">{label}</span>}
      <div className="mx-auto flex w-full max-w-[1400px] gap-6 px-4 py-6 md:px-6">
        <aside className="hidden w-56 shrink-0 space-y-2 md:block">
          <Bone className="mb-4 h-8 w-36" />
          {Array.from({ length: 7 }).map((_, index) => (
            <Bone key={index} className="h-7 w-full" />
          ))}
        </aside>
        <main className="min-w-0 flex-1 space-y-5">
          <PageHeaderSkeleton />
          <StatTilesSkeleton />
          <RowsSkeleton />
        </main>
      </div>
    </div>
  );
}

/** Wraps a skeleton region so it fades out as one piece under the gate. */
export function SkeletonRegion({ released, children }: { released: boolean; children: ReactNode }) {
  return (
    <div className={released ? "portal-skeleton is-released" : "portal-skeleton"} aria-busy>
      {children}
    </div>
  );
}

/**
 * A church's public welcome page before its details arrive: a hero block, the
 * welcome line, and the service times, at the sizes those blocks really take.
 */
export function LandingSkeleton() {
  return (
    <div className="min-h-dvh bg-background" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading your church…</span>
      <div className="mx-auto w-full max-w-4xl px-5 py-10">
        <div className="rounded-xl border border-border bg-card p-6">
          <div className="flex items-center gap-3">
            <Bone className="h-12 w-12 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Bone className="h-6 w-56 max-w-full" />
              <Bone className="h-3 w-40" />
            </div>
          </div>
          <Bone className="mt-6 h-48 w-full rounded-lg" />
          <div className="mt-6 max-w-lg">
            <BoneText lines={3} />
          </div>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <CardSkeleton lines={2} />
          <CardSkeleton lines={2} />
        </div>
      </div>
    </div>
  );
}

/**
 * The access records of User Management: the tab strip, the tile row, and the
 * people rows.
 */
export function AccessSkeleton() {
  return (
    <div className="space-y-4 py-2" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading access records…</span>
      <Bone className="h-8 w-64 rounded-lg" />
      <StatTilesSkeleton count={3} />
      <RowsSkeleton rows={7} />
    </div>
  );
}
