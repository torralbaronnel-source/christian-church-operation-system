import { Bone, RowsSkeleton, StatTilesSkeleton } from "@/components/portal-skeletons";

/**
 * The Attendance board while its events and roll arrive.
 *
 * Shaped like the real board — three tiles, the filter bar, then rows with a
 * date tab — so the page settles into place instead of jumping when the data
 * lands. Anything that merely filled the space would be worse than nothing.
 */
export function AttendanceSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading attendance…</span>
      <StatTilesSkeleton count={3} />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
        <Bone className="h-8 w-56 rounded-lg" />
        <Bone className="ml-auto h-9 w-full rounded-lg sm:w-64" />
      </div>
      <div className="space-y-2">
        <Bone className="h-4 w-32" />
        <RowsSkeleton rows={5} />
      </div>
    </div>
  );
}
