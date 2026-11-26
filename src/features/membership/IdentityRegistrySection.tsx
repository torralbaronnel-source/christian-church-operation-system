import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { IdentityRow } from "./identity-directory";
import {
  identityDetailFn,
  listIdentitiesFn,
  type IdentityDetailResult,
} from "./identity.functions";

// The identity registry, read from the console.
//
// One person, one identity, several independent church memberships - so this
// page cannot live inside a church's own portal. What it answers is the question
// an office actually gets asked: "whose card is this, and does it still work?"

const TONE: Record<string, string> = {
  "Has a working pass": "border-emerald-200 bg-emerald-50 text-emerald-700",
  "No pass issued": "border-slate-200 bg-slate-50 text-slate-600",
  "Rolled into another identity": "border-amber-200 bg-amber-50 text-amber-700",
  Erased: "border-rose-200 bg-rose-50 text-rose-700",
};

const FILTERS = [
  { id: "all", label: "Everyone" },
  { id: "with-pass", label: "Working pass" },
  { id: "without-pass", label: "No pass yet" },
  { id: "merged", label: "Rolled up" },
] as const;

export function IdentityRegistrySection() {
  const [rows, setRows] = useState<IdentityRow[]>([]);
  const [detail, setDetail] = useState<IdentityDetailResult | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<string>("all");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  const load = async (nextQuery = query, nextFilter = filter) => {
    setBusy(true);
    setError("");
    try {
      setRows(await listIdentitiesFn({ data: { query: nextQuery, filter: nextFilter } }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The registry did not answer.");
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    void load("", "all");
    // Loaded once: every later read is asked for by a button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (identityId: string) => {
    try {
      setDetail(await identityDetailFn({ data: { identityId } }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "That person could not be read.");
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E3E6EF] bg-white p-5">
        <h2 className="text-base font-semibold text-[#172B4D]">Identity registry</h2>
        <p className="mt-1 text-sm text-[#5B6474]">
          Every person the platform has registered, whatever number their church gave them. A member
          number belongs to one church, so two churches may each hold
          <span className="font-mono"> CCOS-2026-00001 </span> — the identity behind it is what keeps
          them apart.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") void load();
            }}
            placeholder="Search a name or member number"
            className="min-w-0 flex-1 rounded-lg border border-[#E3E6EF] px-3 py-2 text-sm"
          />
          <Button variant="outline" onClick={() => void load()} disabled={busy}>
            {busy ? "Reading…" : "Search"}
          </Button>
        </div>

        <div className="mt-3 flex flex-wrap gap-1">
          {FILTERS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => {
                setFilter(entry.id);
                void load(query, entry.id);
              }}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                filter === entry.id
                  ? "border-[#315EAB] bg-[#EEF3FB] text-[#315EAB]"
                  : "border-[#E3E6EF] text-[#5B6474] hover:bg-[#F6F8FC]"
              }`}
            >
              {entry.label}
            </button>
          ))}
        </div>

        {error ? (
          <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}

        {rows.length > 0 ? (
          <ul className="mt-4 divide-y divide-[#EEF0F6]">
            {rows.map((row) => (
              <li key={row.identityId} className="flex flex-wrap items-start justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#172B4D]">{row.displayName}</p>
                  <p className="mt-0.5 text-xs text-[#5B6474]">
                    <span className="font-mono">{row.memberNo}</span> · {row.churchName}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      TONE[row.status] ?? TONE["No pass issued"]
                    }`}
                  >
                    {row.status}
                  </span>
                  <Button variant="outline" onClick={() => void open(row.identityId)}>
                    Open
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : busy ? (
          <p className="mt-4 text-sm text-[#5B6474]">Reading the registry…</p>
        ) : (
          <p className="mt-4 text-sm text-[#5B6474]">
            {query.trim()
              ? `No person here matches “${query.trim()}”.`
              : "No identity has been registered yet. One is created the moment a church adds its first member."}
          </p>
        )}
      </section>

      {detail ? (
        <section className="rounded-xl border border-[#E3E6EF] bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-[#172B4D]">One person</h2>
              <p className="mt-1 font-mono text-xs text-[#5B6474]">{detail.identityId}</p>
            </div>
            <Button variant="outline" onClick={() => setDetail(null)}>
              Close
            </Button>
          </div>
          <p className="mt-3 text-sm text-[#5B6474]">
            {detail.churches.length === 0
              ? "This identity holds no active membership in any church."
              : `Held by ${detail.churches.length} ${detail.churches.length === 1 ? "church" : "churches"}:`}
          </p>
          <ul className="mt-2 space-y-1">
            {detail.churches.map((church) => (
              <li key={`${church.name}-${church.memberNo}`} className="text-sm text-[#172B4D]">
                <span className="font-medium">{church.name}</span>{" "}
                <span className="font-mono text-xs text-[#5B6474]">· {church.memberNo}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-[#5B6474]">
            Each church here keeps its own number and its own records. Sharing an identity never
            shares a membership, a contact detail or a pastoral note.
          </p>
        </section>
      ) : null}
    </div>
  );
}
