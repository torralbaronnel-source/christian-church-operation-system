import { useEffect, useState } from "react";
import { FileText, HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatMoney, givingTypeLabels, type GivingStatement } from "./finance-directory";
import { givingStatementFn } from "./finance.functions";

// The member's year of giving, inside their CRM profile.
//
// The spec asks for the statement to be reachable from the member record, not
// only from the finance screen. It is the same server call, so the slip built
// here and the slip built in Finance can never disagree.
//
// A member record is not a finance screen: someone without the tithes grant
// should see a quiet line, not a red alarm. So a refusal is shown in grey.

export function MemberGivingPanel({
  memberId,
  memberName,
  churchId,
}: {
  memberId: string;
  memberName: string;
  churchId?: string | null | undefined;
}) {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [statement, setStatement] = useState<GivingStatement | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [asked, setAsked] = useState(false);

  // Nothing is fetched until the pastor opens the panel: a profile is not the
  // place to spend a request on data nobody asked to see.
  useEffect(() => {
    if (!asked) return;
    let live = true;
    setBusy(true);
    givingStatementFn({ data: { memberId, year, churchId: churchId ?? null } })
      .then((result) => {
        if (!live) return;
        if (result.ok) {
          setStatement(result.data);
          setRefused(null);
        } else {
          setStatement(null);
          setRefused(result.error);
        }
        setBusy(false);
      })
      .catch(() => {
        if (!live) return;
        setStatement(null);
        setRefused("Giving history could not be loaded.");
        setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [asked, memberId, year, churchId]);

  if (!asked) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-border px-3 py-2">
        <span className="text-[11px] text-muted-foreground">
          See what this member has given, and print their statement.
        </span>
        <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => setAsked(true)}>
          <HandCoins className="h-3 w-3" aria-hidden /> Giving
        </Button>
      </div>
    );
  }

  if (busy) return <p className="text-[11px] text-muted-foreground">Reading giving history…</p>;

  if (refused) {
    return <p className="text-[11px] text-muted-foreground">{refused}</p>;
  }

  if (!statement) return null;

  return (
    <div className="space-y-2" data-print-root>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          aria-label="Giving statement year"
          value={year}
          onChange={(event) => setYear(Number(event.target.value))}
          className="h-7 rounded-md border border-input bg-background px-2 text-[11px]"
        >
          {[thisYear, thisYear - 1, thisYear - 2, thisYear - 3].map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <Button size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => window.print()}>
          <FileText className="h-3 w-3" aria-hidden /> Print statement
        </Button>
      </div>

      <div className="rounded-md border border-border px-3 py-2">
        <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
          {memberName} · total given in {statement.year}
        </p>
        <p className="mt-1 text-base font-semibold tabular-nums">{formatMoney(statement.totalMinor)}</p>
        <p className="text-[10px] text-muted-foreground">
          Across {statement.giftCount} gift{statement.giftCount === 1 ? "" : "s"}
          {statement.confidentialCount > 0
            ? ` · ${statement.confidentialCount} confidential, counted but not listed`
            : ""}
        </p>
      </div>

      {statement.byType.length > 0 && (
        <dl className="divide-y divide-border border-t border-border text-[11px]">
          {statement.byType.map((row) => (
            <div key={row.type} className="flex items-center justify-between gap-3 py-1">
              <dt className="text-muted-foreground">{givingTypeLabels[row.type]}</dt>
              <dd className="tabular-nums">{formatMoney(row.minor)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

