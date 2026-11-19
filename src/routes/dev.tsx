import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Lock, ShieldCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DevShell } from "@/components/dev/DevShell";
import {
  AdminsSection,
  ChurchDetail,
  ChurchesSection,
  DomainsSection,
  OverviewSection,
  ThemesSection,
} from "@/components/dev/DevSections";
import { InviteAdminDialog, ProvisionWizard } from "@/components/dev/ProvisionWizard";
import {
  devSearchSchema,
  sectionTitles,
  type DevSearch,
  type DevSection,
} from "@/lib/dev-search";
import type { ChurchPatch, ChurchRecord } from "@/lib/church-directory";
import type { WizardDraft } from "@/components/dev/ProvisionWizard";
import { getDevAccess, unlockDevPortal } from "@/lib/dev-portal.functions";
import { createChurchFn, inviteChurchAdminFn, listChurchesFn, updateChurchFn } from "@/lib/churches.functions";
import { PeopleDesk } from "@/features/people/PeopleDesk";
import { AuditLogSection } from "@/features/audit-log/AuditLogSection";
import type { PersonChange, PersonInput, PersonRecord } from "@/features/people/people-directory";
import type { AuditEntry } from "@/features/audit-log/audit-directory";
import {
  createPersonFn,
  deletePersonFn,
  listPeopleFn,
  updatePersonFn,
} from "@/features/people/people.functions";
import { listAuditEntriesFn } from "@/features/audit-log/audit.functions";

const title = "CCOS Console — Developer & Super Admin";
const desc =
  "Platform-level control panel: provision church tenants, map their domains and set their white-label branding.";

export const Route = createFileRoute("/dev")({
  validateSearch: devSearchSchema,
  head: () => ({
    meta: [
      { title },
      { name: "description", content: desc },
      { property: "og:title", content: title },
      { property: "og:description", content: desc },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DevConsole,
});

function DevConsole() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [access, setAccess] = useState<{ enforced: boolean } | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [churches, setChurches] = useState<ChurchRecord[] | null>(null);
  const [people, setPeople] = useState<PersonRecord[] | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [inviteFor, setInviteFor] = useState<ChurchRecord | null>(null);

  useEffect(() => {
    let live = true;
    getDevAccess()
      .then((state) => { if (live) { setAccess(state); setUnlocked(state.authenticated); } })
      .catch(() => live && setAccess({ enforced: true }));
    return () => {
      live = false;
    };
  }, []);

  // Rows come from the `churches` table in Turso — the console holds no samples.
  const canLoad = access !== null && (!access.enforced || unlocked);
  useEffect(() => {
    if (!canLoad) return;
    let live = true;
    listChurchesFn()
      .then((rows) => {
        if (!live) return;
        setChurches(rows);
      })
      .catch(() => live && setNotice("Could not load churches from the database."));
    listPeopleFn({ data: { churchId: search.church || undefined } })
      .then((rows) => live && setPeople(rows))
      .catch(() => live && setNotice("Could not load people from the database."));
    refreshAudit(live);
    return () => {
      live = false;
    };
    // Reload people when the console switches church: each desk shows one tenant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canLoad, search.church]);

  // After the finance module is used, the console audit tab should show it too.
  useEffect(() => {
    if (!canLoad) return;
    if (search.section !== "audit") return;
    refreshAudit();
  }, [canLoad, search.section]);

  // The audit trail is refreshed after every write, so the log matches the rows.
  function refreshAudit(live = true) {
    listAuditEntriesFn({ data: { churchId: search.church || undefined } })
      .then((rows) => live && setAuditEntries(rows))
      .catch(() => live && setNotice("Could not load the audit log."));
  }

  // URL is the source of truth for section, search and filters.
  function patchSearch(patch: Partial<DevSearch>) {
    void navigate({
      search: (prev) => ({ ...prev, ...patch }),
      replace: true,
    });
  }

  function goTo(section: DevSection) {
    patchSearch({ section });
  }

  // Writes go to Turso first; the row on screen only changes once it is saved.
  async function updateChurch(id: string, changes: ChurchPatch) {
    const result = await updateChurchFn({ data: { id, changes } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === id ? result.church : c)));
      setNotice(result.warning ?? null);
    } else {
      setNotice(result.error);
    }
    return result;
  }

  async function createChurch(draft: WizardDraft): Promise<{ ok: boolean; error?: string }> {
    const result = await createChurchFn({ data: draft });
    if (!result.ok) return { ok: false, error: result.error };
    setChurches((list) => [...(list ?? []), result.church]);
    setNotice(result.warning ?? null);
    patchSearch({ section: "churches", church: result.church.id });
    return { ok: true };
  }

  async function inviteAdmin(
    churchId: string,
    admin: { fullName: string; email: string; title: string },
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await inviteChurchAdminFn({ data: { churchId, admin } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(result.warning ?? null);
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  // Writes go to Turso first; the row on screen only changes once it is saved.
  // The person's own church is passed so a person from another tenant can never
  // be changed from this desk.
  async function createPerson(input: PersonInput): Promise<{ ok: boolean; error?: string }> {
    const result = await createPersonFn({ data: input });
    if (!result.ok) return { ok: false, error: result.error };
    setPeople((list) => [...(list ?? []), result.person]);
    setNotice(result.warning ?? null);
    refreshAudit();
    return { ok: true };
  }

  async function updatePerson(id: string, changes: PersonChange): Promise<{ ok: boolean; error?: string }> {
    const result = await updatePersonFn({ data: { id, changes, churchId: search.church || undefined } });
    if (!result.ok) return { ok: false, error: result.error };
    setPeople((list) => (list ?? []).map((person) => (person.id === id ? result.person : person)));
    setNotice(result.warning ?? null);
    refreshAudit();
    return { ok: true };
  }

  async function deletePerson(id: string): Promise<{ ok: boolean; error?: string }> {
    const result = await deletePersonFn({ data: { id, churchId: search.church || undefined } });
    if (!result.ok) {
      const message = result.error ?? "Could not delete the person.";
      setNotice(message);
      return { ok: false, error: message };
    }
    setPeople((list) => (list ?? []).filter((person) => person.id !== id));
    if (search.person === id) patchSearch({ person: "" });
    refreshAudit();
    return { ok: true };
  }

  if (!access) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <p className="text-xs text-muted-foreground">Checking console access…</p>
      </div>
    );
  }

  if (access.enforced && !unlocked) {
    return <KeyGate onUnlock={() => setUnlocked(true)} />;
  }

  if (!churches) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <p className="text-xs text-muted-foreground">Loading churches from the database…</p>
      </div>
    );
  }

  const section = search.section;
  const selected = churches.find((c) => c.id === search.church) ?? null;

  return (
    <DevShell
      section={section}
      search={search}
      onSearch={(q) => patchSearch({ q })}
      onNavigate={goTo}
    >
      {!access.enforced && (
        <p className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
          <Lock className="h-3.5 w-3.5" />
          No key set, so the console is open. Add <code className="font-mono">DEV_PORTAL_KEY</code> to
          lock it.
        </p>
      )}
      {notice && (
        <p className="mb-4 flex items-start gap-2 rounded-md border border-border bg-card px-3 py-2 text-[11px]">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <span className="min-w-0 flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 text-muted-foreground hover:text-foreground"
            aria-label="Dismiss message"
          >
            ×
          </button>
        </p>
      )}

      {section === "overview" && (
        <OverviewSection
          churches={churches}
          onSection={(next) => goTo(next as DevSection)}
          onSelect={(churchId) => patchSearch({ section: "churches", church: churchId })}
          onCreate={() => setWizardOpen(true)}
        />
      )}

      {section === "churches" && (
        <ChurchesSection
          churches={churches}
          search={search}
          onSearch={patchSearch}
          onStatus={(status) => patchSearch({ status })}
          onOpen={(churchId) => patchSearch({ church: churchId })}
          onCreate={() => setWizardOpen(true)}
        />
      )}

      {section === "admins" && (
        <AdminsSection
          churches={churches}
          search={search}
          onOpen={(churchId) => patchSearch({ section: "churches", church: churchId })}
          onInvite={(church) => setInviteFor(church)}
        />
      )}

      {section === "people" && people && (
        <PeopleDesk
          people={people}
          churches={churches}
          search={search}
          onSearch={patchSearch}
          onCreate={createPerson}
          onUpdate={updatePerson}
          onDelete={deletePerson}
        />
      )}

      {section === "audit" && auditEntries && (
        <AuditLogSection entries={auditEntries} search={search} onSearch={patchSearch} />
      )}

      {section === "domains" && (
        <DomainsSection
          churches={churches}
          selectedId={search.church}
          onSelect={(churchId) => patchSearch({ church: churchId })}
          onUpdate={updateChurch}
        />
      )}

      {section === "themes" && (
        <ThemesSection
          churches={churches}
          selectedId={search.church}
          onSelect={(churchId) => patchSearch({ church: churchId })}
          onUpdate={updateChurch}
        />
      )}

      <ChurchDetail
        church={section === "churches" ? selected : null}
        onClose={() => patchSearch({ church: "" })}
        onUpdate={updateChurch}
        onInvite={inviteAdmin}
      />

      <ProvisionWizard
        open={wizardOpen}
        existing={churches}
        onClose={() => setWizardOpen(false)}
        onCreate={createChurch}
      />

      <InviteAdminDialog
        church={inviteFor}
        onClose={() => setInviteFor(null)}
        onInvite={inviteAdmin}
      />
    </DevShell>
  );
}

/** Shared-key gate. With no key configured the console stays open and says so. */
function KeyGate({ onUnlock }: { onUnlock: () => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await unlockDevPortal({ data: { key } });
      if (result.ok) onUnlock();
      else setError("That key does not match.");
    } catch {
      setError("Could not check the key. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div>
            <h1 className="text-sm font-semibold">{sectionTitles.overview} console</h1>
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">
              Platform level · CCOS
            </p>
          </div>
        </div>
        <p className="mt-4 text-[11px] text-muted-foreground">
          This area sets up churches for the whole platform. Enter the developer key to continue.
        </p>
        <form onSubmit={submit} className="mt-4 space-y-2">
          <label htmlFor="dev-key" className="text-[11px] font-medium">
            Developer key
          </label>
          <Input
            id="dev-key"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            className="h-8 text-xs"
          />
          {error && <p className="text-[11px] text-destructive">{error}</p>}
          <Button type="submit" size="sm" disabled={busy || !key} className="w-full text-xs">
            {busy ? "Checking…" : "Unlock console"}
          </Button>
        </form>
      </div>
    </div>
  );
}
