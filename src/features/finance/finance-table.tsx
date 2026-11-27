import { useMemo, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Search,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DateRangeFilter, Empty } from "./finance-ui";
import {
  allTableDates,
  phoneCardParts,
  resolveTableDateRange,
  withinTableDateRange,
  type TableDateRange,
} from "./finance-directory";

// One table for every finance list.
//
// Before this, nine screens each wrote their own <table> with the same header
// classes copied around: none of them could be searched, sorted, paged or have a
// column hidden, and a change to one never reached the other eight. Everything
// here is behaviour the screens need rather than decoration, because a treasurer
// looking for one P2,500 payment in a year of rows is the whole point of a list.
//
// Money columns pass `numeric` so the figures sit right-aligned in tabular
// numbers and can be compared down a column.

export type FinanceColumn<T> = {
  /** Stable key. Also the id the column picker and the sort state use. */
  id: string;
  header: string;
  /** Cell content. */
  cell: (row: T) => ReactNode;
  /**
   * What sorting and searching compare. Money columns should return the minor
   * (centavo) amount so 1,000 sorts above 900 — a string would sort "900"
   * first. Omit on an action column so it is neither sortable nor searched.
   */
  value?: (row: T) => string | number;
  /** Right-aligned with tabular figures. Every amount column sets this. */
  numeric?: boolean;
  /** Starts hidden; the column picker can turn it on. */
  defaultHidden?: boolean;
  /** Always visible — the picker cannot hide it. */
  required?: boolean;
  /** Extra classes for both the header and its cells. */
  className?: string;
};

const pageSizes = [10, 25, 50, 0] as const;
type PageSize = (typeof pageSizes)[number];

export function FinanceTable<T>({
  rows,
  columns,
  rowKey,
  title,
  description,
  actions,
  rowActions,
  searchPlaceholder = "Search",
  searchable = true,
  filterBar,
  dateRange,
  empty,
  loading = false,
  defaultPageSize = 10,
  footer,
  onRowClick,
}: {
  rows: T[];
  columns: FinanceColumn<T>[];
  rowKey: (row: T) => string;
  /** A heading row above the toolbar. Omit when the screen already has a Panel title. */
  title?: string;
  description?: string;
  /** Buttons that belong to the whole list, e.g. "New offering batch". */
  actions?: ReactNode;
  /** Per-row buttons, rendered in a final unlabelled cell. */
  rowActions?: (row: T) => ReactNode;
  searchPlaceholder?: string;
  /**
   * False when the screen already filters the rows above this table — two search
   * boxes over the same list would be two answers to one question. The filters
   * then belong in `filterBar`.
   */
  searchable?: boolean;
  /** Extra controls beside the search box — status, fund or date filters. */
  filterBar?: ReactNode;
  /**
   * Adds the date-range control and filters on the given field. Omit on a list
   * whose rows have no date of their own — a filter that silently matches
   * nothing is worse than no filter.
   */
  dateRange?:
    | {
        value: (row: T) => string | undefined;
        /** Text on the button before a range is chosen. */
        label?: string;
      }
    | undefined;
  empty: { icon: LucideIcon; title: string; text: string; action?: ReactNode };
  loading?: boolean;
  defaultPageSize?: PageSize;
  /** A totals line under the table, e.g. the sum of the column. */
  footer?: ReactNode;
  onRowClick?: (row: T) => void;
}) {
  const [query, setQuery] = useState("");
  const [dates, setDates] = useState<TableDateRange>(allTableDates);
  const [sort, setSort] = useState<{ id: string; dir: "asc" | "desc" } | null>(null);
  const [page, setPage] = useState(0);
  const [size, setSize] = useState<PageSize>(defaultPageSize);
  const [hidden, setHidden] = useState<string[]>(() =>
    columns.filter((column) => column.defaultHidden).map((column) => column.id),
  );

  const shown = columns.filter((column) => column.required || !hidden.includes(column.id));
  // Decided once for the whole list, not per row: the phone layout has the same
  // shape for every card, so recomputing it down the list would be waste.
  const phoneCard = phoneCardParts(shown);

  const resolvedDates = useMemo(() => resolveTableDateRange(dates), [dates]);
  // The range is applied before the search so the two narrow the same list
  // rather than each filtering a different copy of it.
  const dated = useMemo(() => {
    if (!dateRange) return rows;
    const field = dateRange.value;
    return rows.filter((row) => withinTableDateRange(field(row), resolvedDates));
  }, [rows, dateRange, resolvedDates]);

  // Every searchable column is searched, so a reference number, a payee and a
  // fund name all find the same row without the screens declaring anything twice.
  const searched = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return dated;
    return dated.filter((row) =>
      columns.some((column) => {
        if (!column.value) return false;
        return String(column.value(row)).toLowerCase().includes(needle);
      }),
    );
  }, [dated, columns, query]);

  const sorted = useMemo(() => {
    if (!sort) return searched;
    const column = columns.find((c) => c.id === sort.id);
    if (!column?.value) return searched;
    const factor = sort.dir === "asc" ? 1 : -1;
    // Copy first: sorting the prop array in place would reorder the caller's data.
    return [...searched].sort((a, b) => {
      const left = column.value?.(a) ?? "";
      const right = column.value?.(b) ?? "";
      if (typeof left === "number" && typeof right === "number") return (left - right) * factor;
      return String(left).localeCompare(String(right), "en", { numeric: true }) * factor;
    });
  }, [searched, sort, columns]);

  const pageCount = size === 0 ? 1 : Math.max(1, Math.ceil(sorted.length / size));
  // Clamped rather than stored: deleting or filtering rows must not leave the
  // reader on a page that no longer exists.
  const current = Math.min(page, pageCount - 1);
  const start = size === 0 ? 0 : current * size;
  const visible = size === 0 ? sorted : sorted.slice(start, start + size);

  function toggleSort(id: string) {
    setPage(0);
    setSort((previous) => {
      if (previous?.id !== id) return { id, dir: "asc" };
      return previous.dir === "asc" ? { id, dir: "desc" } : null;
    });
  }

  const heading = title && (
    <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-3">
      <div className="min-w-0">
        <h2 className="text-xs font-semibold">{title}</h2>
        {description && <p className="mt-0.5 text-[11px] text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );

  if (!loading && rows.length === 0) {
    return (
      <div>
        {heading}
        <Empty {...empty} />
      </div>
    );
  }

  return (
    <div>
      {heading}

      {/* Toolbar: search, whatever filters the screen adds, and the two controls
          every list shares — page size and which columns are on. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        {searchable && (
          <div className="relative min-w-0 flex-1 md:flex-none">
            <Search
              className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-7 w-full rounded-md border border-input bg-background pl-7 pr-2 text-[11px] outline-none focus-visible:ring-1 focus-visible:ring-ring md:w-44"
            />
          </div>
        )}

        {dateRange && (
          <DateRangeFilter
            value={dates}
            onChange={(next) => {
              setDates(next);
              setPage(0);
            }}
            {...(dateRange.label ? { label: dateRange.label } : {})}
          />
        )}

        {filterBar}

        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="finance-page-size" className="sr-only">
            Rows per page
          </label>
          <select
            id="finance-page-size"
            value={size}
            onChange={(event) => {
              setSize(Number(event.target.value) as PageSize);
              setPage(0);
            }}
            className="h-7 rounded-md border border-input bg-background px-1.5 text-[11px]"
          >
            {pageSizes.map((option) => (
              <option key={option} value={option}>
                {option === 0 ? "All rows" : `${option} rows`}
              </option>
            ))}
          </select>

          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-[11px]">
                <Columns3 className="h-3 w-3" aria-hidden />
                Columns
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-2">
              <p className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Show columns
              </p>
              <ul className="space-y-0.5">
                {columns
                  .filter((column) => !column.required)
                  .map((column) => {
                    const on = !hidden.includes(column.id);
                    return (
                      <li key={column.id}>
                        <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-[11px] hover:bg-muted/60">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() =>
                              setHidden((previous) =>
                                on
                                  ? [...previous, column.id]
                                  : previous.filter((id) => id !== column.id),
                              )
                            }
                          />
                          <span className="truncate">{column.header || "Actions"}</span>
                        </label>
                      </li>
                    );
                  })}
              </ul>
            </PopoverContent>
          </Popover>
        </div>
      </div>

      {/* From `md` up this is the table, scrolling sideways when a church shows
          many columns. Below it the card list takes over. */}
      <div className="hidden overflow-auto md:block">
        <table className="w-full border-separate border-spacing-0 text-[11px]">
          <thead>
            <tr>
              {shown.map((column) => {
                const active = sort?.id === column.id;
                const sortable = Boolean(column.value);
                return (
                  <th
                    key={column.id}
                    scope="col"
                    aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : undefined}
                    className={`sticky top-0 z-10 border-b border-border bg-muted/90 backdrop-blur whitespace-nowrap px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground ${
                      column.numeric ? "text-right" : "text-left"
                    } ${column.className ?? ""}`}
                  >
                    {sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(column.id)}
                        className={`inline-flex items-center gap-1 uppercase tracking-wide hover:text-foreground ${
                          active ? "text-foreground" : ""
                        } ${column.numeric ? "flex-row-reverse" : ""}`}
                      >
                        {column.header}
                        {active ? (
                          sort?.dir === "asc" ? (
                            <ArrowUp className="h-2.5 w-2.5" aria-hidden />
                          ) : (
                            <ArrowDown className="h-2.5 w-2.5" aria-hidden />
                          )
                        ) : (
                          <ArrowUpDown className="h-2.5 w-2.5 opacity-40" aria-hidden />
                        )}
                      </button>
                    ) : (
                      column.header
                    )}
                  </th>
                );
              })}
              {rowActions && <th scope="col" className="sticky top-0 z-10 border-b border-border bg-muted/90 px-3 py-2 backdrop-blur"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 4 }).map((_, index) => (
                  <tr key={`skeleton-${index}`}>
                    {shown.map((column) => (
                      <td key={column.id} className="border-b border-border px-3 py-2">
                        <span className="block h-2.5 animate-pulse rounded bg-muted" />
                      </td>
                    ))}
                    {rowActions && (
                      <td className="border-b border-border px-3 py-2">
                        <span className="block h-2.5 w-10 animate-pulse rounded bg-muted" />
                      </td>
                    )}
                  </tr>
                ))
              : visible.map((row) => (
                  <tr
                    key={rowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`border-b border-border last:border-0 hover:bg-muted/30 ${
                      onRowClick ? "cursor-pointer" : ""
                    }`}
                  >
                    {shown.map((column) => (
                      <td
                        key={column.id}
                        className={`px-3 py-1.5 align-top ${
                          column.numeric ? "text-right tabular-nums" : ""
                        } ${column.className ?? ""}`}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                    {rowActions && (
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">{rowActions(row)}</td>
                    )}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {/* On a phone the same rows become cards: the label the row is known by,
          its amount beside it, then every other column as a label/value pair.
          Same rows, same order, same sort, same renderers — only the layout
          differs, so nothing can drift between the two views. */}
      <div className="divide-y divide-border md:hidden">
        {loading
          ? Array.from({ length: 4 }).map((_, index) => (
              <div key={`card-skeleton-${index}`} className="space-y-2 px-3 py-3">
                <span className="block h-2.5 w-1/2 animate-pulse rounded bg-muted" />
                <span className="block h-2.5 w-1/3 animate-pulse rounded bg-muted" />
              </div>
            ))
          : visible.map((row) => {
              const content = (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0 text-[11px] font-medium text-foreground">
                      {phoneCard.lead ? phoneCard.lead.cell(row) : null}
                    </span>
                    {phoneCard.amount && (
                      <span className="shrink-0 text-[11px] font-semibold tabular-nums">
                        {phoneCard.amount.cell(row)}
                      </span>
                    )}
                  </div>
                  {phoneCard.rest.length > 0 && (
                    <dl className="mt-1.5 space-y-0.5 text-[10px]">
                      {phoneCard.rest.map((column) => (
                        <div key={column.id} className="flex items-start justify-between gap-3">
                          <dt className="shrink-0 text-muted-foreground">{column.header}</dt>
                          <dd className="min-w-0 text-right">{column.cell(row)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </>
              );

              return (
                <div key={rowKey(row)} className="px-3 py-2.5">
                  {/* The card opens the record, but the row's own buttons stay
                      outside it: a button inside a button is invalid markup and
                      swallows the second press. */}
                  {onRowClick ? (
                    <button
                      type="button"
                      onClick={() => onRowClick(row)}
                      className="block w-full text-left"
                    >
                      {content}
                    </button>
                  ) : (
                    content
                  )}
                  {rowActions && (
                    <div className="mt-2 flex flex-wrap justify-end gap-1">{rowActions(row)}</div>
                  )}
                </div>
              );
            })}
      </div>

      {/* Said once, outside both views, so a phone reader is never left with a
          blank list and no reason why. */}
      {!loading && visible.length === 0 && (
        <p className="px-3 py-8 text-center text-[11px] text-muted-foreground">
          {query.trim()
            ? `Nothing matches “${query}”. Clear the search to see every row.`
            : `No rows in ${resolvedDates.label}. Choose another range to see more.`}
        </p>
      )}

      {footer && <div className="border-t border-border">{footer}</div>}

      {/* The count stays visible even on one page: a list that silently shows
          the first 10 of 300 rows is how a total gets misread. */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
        <span className="tabular-nums">
          {sorted.length === 0
            ? "No rows"
            : `Showing ${start + 1}–${Math.min(start + visible.length, sorted.length)} of ${sorted.length}`}
          {query.trim() && sorted.length !== rows.length ? ` (of ${rows.length} in all)` : ""}
          {!query.trim() && dates.preset !== "all" && sorted.length !== rows.length
            ? ` (of ${rows.length} in all)`
            : ""}
        </span>
        {pageCount > 1 && (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 p-0"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
              aria-label="Previous page"
            >
              <ChevronLeft className="h-3 w-3" aria-hidden />
            </Button>
            <span className="tabular-nums">
              {current + 1} / {pageCount}
            </span>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 w-6 p-0"
              disabled={current >= pageCount - 1}
              onClick={() => setPage(current + 1)}
              aria-label="Next page"
            >
              <ChevronRight className="h-3 w-3" aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
