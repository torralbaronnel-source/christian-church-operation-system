import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadPlatformHealthFn, type HealthPayload, type ServiceState } from "./health.functions";

// The internal health dashboard.
//
// Written for the question a person actually asks at 6am on a Sunday - "is it
// mail, or is it everything?" - so each service is its own line with its own
// answer, and a broken dependency never hides the rest.
//
// No church data appears here. The dashboard says whether the plumbing answers,
// which is exactly as much as a platform administrator should see without that
// church's own role.

const STATE_STYLE: Record<ServiceState, string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-700",
  degraded: "border-amber-200 bg-amber-50 text-amber-700",
  off: "border-slate-200 bg-slate-50 text-slate-600",
  unknown: "border-rose-200 bg-rose-50 text-rose-700",
};

const STATE_LABEL: Record<ServiceState, string> = {
  ok: "Working",
  degraded: "Degraded",
  off: "Off",
  unknown: "Unknown",
};

function when(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function InfraHealthSection() {
  const [payload, setPayload] = useState<HealthPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const result = await loadPlatformHealthFn();
      setPayload(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "The health check did not answer.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-[#E3E6EF] bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#172B4D]">Service health</h2>
            <p className="mt-1 text-sm text-[#5B6474]">
              Every dependency reported on its own, so one outage does not hide the others.
            </p>
          </div>
          <Button variant="outline" onClick={() => void load()} disabled={busy}>
            {busy ? "Checking…" : "Check again"}
          </Button>
        </div>

        {error ? (
          <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {error}
          </p>
        ) : null}

        {payload ? (
          <>
            <p className="mt-3 text-xs text-[#5B6474]">
              API {payload.status} · version {payload.version} · checked {when(payload.checkedAt)} ·
              your reach: {payload.yourReach}
            </p>
            <ul className="mt-4 space-y-2">
              {payload.services.map((service) => (
                <li
                  key={service.service}
                  className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[#EEF0F6] px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#172B4D]">{service.service}</p>
                    <p className="mt-0.5 text-xs text-[#5B6474]">{service.detail}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-medium ${STATE_STYLE[service.state]}`}
                  >
                    {STATE_LABEL[service.state]}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : busy ? (
          <p className="mt-4 text-sm text-[#5B6474]">Reading the services…</p>
        ) : null}
      </section>

      <section className="rounded-xl border border-[#E3E6EF] bg-white p-5">
        <h2 className="text-base font-semibold text-[#172B4D]">Messages</h2>
        <p className="mt-1 text-sm text-[#5B6474]">
          Every message is recorded before it is sent, so a delivery that failed is a row, not a
          rumour.
        </p>
        {payload?.messages ? (
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Waiting", payload.messages.queued],
              ["Sent", payload.messages.sent],
              ["Failed", payload.messages.failed],
              ["Muted", payload.messages.skipped],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-lg border border-[#EEF0F6] px-3 py-2">
                <dt className="text-xs text-[#5B6474]">{label}</dt>
                <dd className="mt-0.5 text-lg font-semibold text-[#172B4D]">{String(value)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-3 text-sm text-[#5B6474]">No message counts yet.</p>
        )}
      </section>

      <section className="rounded-xl border border-[#E3E6EF] bg-white p-5">
        <h2 className="text-base font-semibold text-[#172B4D]">Scheduled runs</h2>
        <p className="mt-1 text-sm text-[#5B6474]">
          The last run of each job. A job missing from this list has not run at all — which is the
          failure a schedule otherwise hides.
        </p>
        {payload && payload.jobs.length > 0 ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs uppercase tracking-wide text-[#5B6474]">
                  <th className="pb-2 pr-3 font-medium">Job</th>
                  <th className="pb-2 pr-3 font-medium">Result</th>
                  <th className="pb-2 pr-3 font-medium">When</th>
                  <th className="pb-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody>
                {payload.jobs.map((job) => (
                  <tr key={`${job.job}-${job.startedAt}`} className="border-t border-[#EEF0F6]">
                    <td className="py-2 pr-3 font-medium text-[#172B4D]">{job.job}</td>
                    <td className="py-2 pr-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] ${
                          job.status === "ok"
                            ? STATE_STYLE.ok
                            : job.status === "skipped"
                              ? STATE_STYLE.off
                              : STATE_STYLE.degraded
                        }`}
                      >
                        {job.status}
                      </span>
                    </td>
                    <td className="py-2 pr-3 text-[#5B6474]">{when(job.startedAt)}</td>
                    <td className="py-2 text-[#5B6474]">{job.detail ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-3 text-sm text-[#5B6474]">
            No scheduled run has been recorded yet. The monthly retention pass, the daily cleanup
            and the morning reminders write a row each time they run.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-[#E3E6EF] bg-white p-5">
        <h2 className="text-base font-semibold text-[#172B4D]">API reference</h2>
        <p className="mt-1 text-sm text-[#5B6474]">
          The API describes itself, so a person can see what exists without reading the code.
        </p>
        <a
          className="mt-3 inline-block text-sm font-medium text-[#315EAB] underline-offset-2 hover:underline"
          href="/api/docs"
          target="_blank"
          rel="noreferrer"
        >
          Open the API reference
        </a>
      </section>
    </div>
  );
}
