import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  accessLogFn,
  dataRequestQueueFn,
  decideDataRequestFn,
  declareBreachFn,
  myConsentFn,
  privacyOfficerFn,
  recordConsentFn,
  runRetentionFn,
  savePrivacyOfficerFn,
} from "./privacy.functions";
import { consentTypes } from "./privacy-directory";
import type {
  AccessLogEntry,
  ConsentState,
  DataRequestEntry,
  PrivacyOfficer,
  RetentionReport,
} from "./privacy.server";

// The church's privacy desk: who the officer is, what people have asked for, who
// has been reading sensitive records, and the button that contains an incident.
//
// Every action here is refused by the API unless the signed-in person holds the
// grant for it, so this screen is a convenience, not the gate.

export function PrivacySection({ churchId }: { churchId?: string | undefined }) {
  const [officer, setOfficer] = useState<PrivacyOfficer | undefined>(undefined);
  const [requests, setRequests] = useState<DataRequestEntry[]>([]);
  const [log, setLog] = useState<AccessLogEntry[]>([]);
  const [report, setReport] = useState<RetentionReport | undefined>(undefined);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [saved, setSaved] = useState<string | undefined>(undefined);

  const [draft, setDraft] = useState({ dpoName: "", dpoEmail: "", dpoPhone: "", privacyManualUrl: "" });
  const [breachNote, setBreachNote] = useState("");

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [officerResult, queue] = await Promise.all([
          privacyOfficerFn({ data: { churchId } }),
          dataRequestQueueFn({ data: { churchId } }),
        ]);
        if (!alive) return;
        setOfficer(officerResult.data);
        setDraft({
          dpoName: officerResult.data.dpoName ?? "",
          dpoEmail: officerResult.data.dpoEmail ?? "",
          dpoPhone: officerResult.data.dpoPhone ?? "",
          privacyManualUrl: officerResult.data.privacyManualUrl ?? "",
        });
        setRequests(queue.data);
      } catch {
        if (alive) setError("Could not load the privacy records. Reload the page to try again.");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  async function saveOfficer() {
    setBusy("officer");
    setError(undefined);
    setSaved(undefined);
    try {
      const result = await savePrivacyOfficerFn({ data: { ...draft, churchId } });
      if (!result.ok) setError(result.error);
      else {
        setOfficer(result.data);
        setSaved("Data Protection Officer saved.");
      }
    } catch {
      setError("Could not save the officer. Check the details and try again.");
    } finally {
      setBusy(undefined);
    }
  }

  async function loadLog() {
    setBusy("log");
    setError(undefined);
    try {
      const result = await accessLogFn({ data: { churchId } });
      setLog(result.data);
    } catch {
      setError("You may not read the access log with your current access.");
    } finally {
      setBusy(undefined);
    }
  }

  async function decide(id: string, status: "approved" | "rejected") {
    setBusy(id);
    setError(undefined);
    try {
      const done = await decideDataRequestFn({ data: { requestId: id, status, churchId } });
      if (!done.ok) setError(done.error);
      else {
        setRequests((current) => current.filter((row) => row.id !== id));
        setSaved(
          done.data.erased
            ? "The member's personal data was erased. The roll number and totals were kept."
            : "Request closed.",
        );
      }
    } catch {
      setError("Could not close that request.");
    } finally {
      setBusy(undefined);
    }
  }

  async function runRetention() {
    setBusy("retention");
    setError(undefined);
    try {
      const result = await runRetentionFn({ data: { churchId } });
      setReport(result.data);
    } catch {
      setError("Could not run the retention check.");
    } finally {
      setBusy(undefined);
    }
  }

  async function declareBreach() {
    if (breachNote.trim().length < 10) {
      setError("Describe what happened in a sentence or two first.");
      return;
    }
    // Containing an incident signs the whole church out, so nobody does it by accident.
    if (!window.confirm("This signs everyone in this church out immediately. Continue?")) return;
    setBusy("breach");
    setError(undefined);
    try {
      const result = await declareBreachFn({ data: { note: breachNote.trim(), churchId } });
      if (!result.ok) setError(result.error);
      else {
        setOfficer(result.data.officer);
        setBreachNote("");
        setSaved(
          `Incident recorded. ${result.data.sessionsRevoked} session(s) signed out.${
            result.data.officerEmailed ? " The officer was emailed." : " No officer email on file, so nobody was told."
          }`,
        );
      }
    } catch {
      setError("Could not declare the incident.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <>
      <MyConsentCard churchId={churchId} />
      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Data privacy (RA 10173)</p>
          <p className="text-[10px] text-muted-foreground">
            Your church decides what is collected; CCOS only keeps it. Name the officer the National
            Privacy Commission would contact.
          </p>
        </div>
        <div className="space-y-2.5 px-4 py-3">
          <div className="grid gap-2.5 sm:grid-cols-2">
            <label className="block text-[11px] font-medium">
              Data Protection Officer
              <input
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                value={draft.dpoName}
                onChange={(event) => setDraft({ ...draft, dpoName: event.target.value })}
                placeholder="Ptr. Juan dela Cruz"
              />
            </label>
            <label className="block text-[11px] font-medium">
              Officer email
              <input
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                value={draft.dpoEmail}
                onChange={(event) => setDraft({ ...draft, dpoEmail: event.target.value })}
                placeholder="dpo@yourchurch.ph"
              />
            </label>
            <label className="block text-[11px] font-medium">
              Officer phone
              <input
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                value={draft.dpoPhone}
                onChange={(event) => setDraft({ ...draft, dpoPhone: event.target.value })}
                placeholder="0917 000 0000"
              />
            </label>
            <label className="block text-[11px] font-medium">
              Privacy manual address
              <input
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                value={draft.privacyManualUrl}
                onChange={(event) => setDraft({ ...draft, privacyManualUrl: event.target.value })}
                placeholder="https://yourchurch.ph/privacy"
              />
            </label>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" className="text-xs" disabled={busy === "officer"} onClick={() => void saveOfficer()}>
              {busy === "officer" ? "Saving…" : "Save officer"}
            </Button>
            <span className="text-[10px] text-muted-foreground">
              {officer?.named ? "An officer is named, so an incident has somewhere to go." : "No officer named yet."}
            </span>
          </div>
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Corrections and erasure requests</p>
          <p className="text-[10px] text-muted-foreground">
            Approving a correction fixes the details. Approving an erasure removes the person's data and
            keeps their roll number and giving totals.
          </p>
        </div>
        <div className="divide-y divide-border">
          {requests.length === 0 && (
            <p className="px-4 py-3 text-[11px] text-muted-foreground">
              Nothing waiting. A request appears here as soon as a member sends one.
            </p>
          )}
          {requests.map((row) => (
            <div key={row.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11px] font-medium">
                  {row.requestType === "erasure" ? "Erase personal data" : "Correct details"}
                  {row.memberNo ? ` · ${row.memberNo}` : ""}
                </p>
                <p className="truncate text-[10px] text-muted-foreground">
                  {row.requestedByEmail} · {row.reason ?? row.details ?? "No note attached"}
                </p>
              </div>
              <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-medium text-secondary-foreground">
                {row.status}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="text-xs"
                disabled={busy === row.id}
                onClick={() => void decide(row.id, "approved")}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="text-xs"
                disabled={busy === row.id}
                onClick={() => void decide(row.id, "rejected")}
              >
                Reject
              </Button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Who looked at sensitive records</p>
          <p className="text-[10px] text-muted-foreground">
            Reading a personal file is recorded, not just changing it. A person may ask who opened theirs.
          </p>
        </div>
        <div className="space-y-2 px-4 py-3">
          <Button size="sm" variant="outline" className="text-xs" disabled={busy === "log"} onClick={() => void loadLog()}>
            {busy === "log" ? "Loading…" : "Show recent reads"}
          </Button>
          {log.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-[10px]">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-3 font-medium">When</th>
                    <th className="py-1 pr-3 font-medium">Who</th>
                    <th className="py-1 pr-3 font-medium">What</th>
                    <th className="py-1 font-medium">Record</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((row) => (
                    <tr key={row.id} className="border-t border-border">
                      <td className="py-1 pr-3">{new Date(row.timestamp).toLocaleString()}</td>
                      <td className="py-1 pr-3">{row.actorEmail}</td>
                      <td className="py-1 pr-3">{row.action.replace(/_/g, " ")}</td>
                      <td className="py-1">{row.targetMemberNo ?? row.resource}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-border bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Keeping data only as long as needed</p>
          <p className="text-[10px] text-muted-foreground">
            Clears visitor names from check-ins over a year old and archives old public prayer needs. It
            only counts inactive members — erasing a person stays a decision you make above.
          </p>
        </div>
        <div className="space-y-2 px-4 py-3">
          <Button
            size="sm"
            variant="outline"
            className="text-xs"
            disabled={busy === "retention"}
            onClick={() => void runRetention()}
          >
            {busy === "retention" ? "Checking…" : "Run the retention check"}
          </Button>
          {report && (
            <p className="text-[10px] text-muted-foreground">
              {report.visitorNamesCleared} visitor name(s) cleared · {report.answeredPrayersArchived} prayer
              need(s) archived · {report.inactiveMembersDue} inactive member(s) due for a decision
            </p>
          )}
        </div>
      </section>

      <section className="rounded-lg border border-[color:var(--destructive,#b42318)] bg-card">
        <div className="border-b border-border px-4 py-2.5">
          <p className="text-xs font-semibold">Declare a security incident</p>
          <p className="text-[10px] text-muted-foreground">
            Signs everyone in this church out at once, records what happened, and emails the officer. Tell
            the National Privacy Commission within 72 hours if personal data was exposed.
          </p>
        </div>
        <div className="space-y-2 px-4 py-3">
          <textarea
            className="min-h-16 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
            value={breachNote}
            onChange={(event) => setBreachNote(event.target.value)}
            placeholder="A laptop with the member export was left at a café on Sunday afternoon…"
          />
          <Button
            size="sm"
            variant="outline"
            className="text-xs"
            disabled={busy === "breach"}
            onClick={() => void declareBreach()}
          >
            {busy === "breach" ? "Containing…" : "Declare and sign everyone out"}
          </Button>
          {officer && officer.incidents.length > 0 && (
            <ul className="space-y-1 text-[10px] text-muted-foreground">
              {officer.incidents.slice(0, 5).map((incident, index) => (
                <li key={`${incident.at}-${index}`}>
                  {new Date(incident.at).toLocaleString()} · {incident.by} · {incident.sessionsRevoked} session(s) ·{" "}
                  {incident.note}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {(error || saved) && (
        <p className={`text-[10px] ${error ? "text-destructive" : "text-muted-foreground"}`}>
          {error ?? saved}
        </p>
      )}
    </>
  );
}

/**
 * The signed-in person's own consent switches.
 *
 * A member may take back or give a permission without asking the office, which
 * is what RA 10173 s.16 asks for. Each tick writes a new dated row and closes
 * the one before it, so the history still shows what was true on the day it was
 * true. The member is found from the session - nothing here names a person.
 */
function MyConsentCard({ churchId }: { churchId?: string | undefined }) {
  const [memberId, setMemberId] = useState<string | null>(null);
  const [state, setState] = useState<ConsentState | undefined>(undefined);
  const [busy, setBusy] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);
  const [loaded, setLoaded] = useState(false);

  async function load() {
    try {
      const result = await myConsentFn({ data: { churchId } });
      setMemberId(result.data.memberId);
      setState(result.data.state);
    } catch {
      setError("Could not load your consents. Reload the page to try again.");
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function setType(consentType: string, granted: boolean) {
    setBusy(consentType);
    setError(undefined);
    try {
      const result = await recordConsentFn({
        data: {
          churchId,
          memberId,
          consentType,
          capturedVia: "web_portal",
          granted,
        },
      });
      if (!result.ok) setError(result.error);
      else await load();
    } catch {
      setError("Could not save that choice. Try again.");
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <section className="rounded-lg border border-border bg-card">
      <div className="border-b border-border px-4 py-2.5">
        <p className="text-xs font-semibold">What you have agreed to</p>
        <p className="text-[10px] text-muted-foreground">
          These are your own choices (RA 10173). Change one here and the church sees it straight away.
        </p>
      </div>
      <div className="space-y-2 px-4 py-3">
        {!loaded ? (
          <p className="text-[10px] text-muted-foreground">Loading your consents...</p>
        ) : !memberId ? (
          <p className="text-[10px] text-muted-foreground">
            Your member record is not on this church&apos;s roll yet, so there is nothing to change here.
            Ask the church office to enrol you.
          </p>
        ) : (
          consentTypes.map((type) => {
            const held = state?.current.find((row) => row.consentType === type.id);
            const granted = held ? held.granted && !held.revokedAt : false;
            return (
              <label key={type.id} className="flex items-start gap-2 text-[11px]">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={granted}
                  disabled={busy === type.id}
                  onChange={(event) => void setType(type.id, event.target.checked)}
                />
                <span>
                  <span className="block font-medium">{type.label}</span>
                  <span className="block text-muted-foreground">{type.description}</span>
                  {!held ? (
                    <span className="block text-[10px] text-muted-foreground">Never asked yet.</span>
                  ) : null}
                </span>
              </label>
            );
          })
        )}
        {error ? <p className="text-[10px] text-destructive">{error}</p> : null}
      </div>
    </section>
  );
}