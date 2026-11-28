import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { apiUrl } from "@/lib/api-base";
import { currentHostResolution, servesDeveloperConsole } from "@/lib/host-resolution";
import { consoleHostName, consoleUrl } from "@/lib/platform-domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlatformStaffPanel } from "@/components/dev/PlatformStaffPanel";
import { DevShell } from "@/components/dev/DevShell";
import { PasswordSecurityCard } from "@/components/PasswordSecurityCard";
import {
  AdminsSection,
  ChurchDetail,
  ChurchesSection,
  DomainsSection,
  OverviewSection,
} from "@/components/dev/DevSections";
import { DevBrandingStudio } from "@/features/platform-branding/DevBrandingStudio";
import { PortalRequestsSection } from "@/features/portal-requests/PortalRequestsSection";
import { OrganizationSection } from "@/features/organization/OrganizationSection";
import { GlobalRegistrySection } from "@/features/membership/GlobalRegistrySection";
import { LoginsSection } from "@/features/access-provisioning/LoginsSection";
import { InfraHealthSection } from "@/features/platform-health/InfraHealthSection";
import { PrivacySection } from "@/features/privacy/PrivacySection";
import { RecordEraserSection } from "@/components/dev/RecordEraserSection";
import {
  approvePortalRequestFn,
  listPortalRequestsFn,
  rejectPortalRequestFn,
  reviewPortalRequestFn,
} from "@/lib/portal-requests.functions";
import type { PortalRequestRecord } from "@/lib/portal-requests-directory";
import { InviteAdminDialog, ProvisionWizard } from "@/components/dev/ProvisionWizard";
import {
  devSearchSchema,
  type DevSearch,
  type DevSection,
} from "@/lib/dev-search";
import { churchCreatePayload, type ChurchPatch, type ChurchRecord } from "@/lib/church-directory";
import type { WizardDraft } from "@/components/dev/ProvisionWizard";
import type { ProvisionStep } from "@/lib/provisioning-steps";
import { getDevAccess, type DevAccessState } from "@/lib/dev-portal.functions";
import { useQueryClient } from "@tanstack/react-query";
import { canPlatform } from "@/lib/platform-access";
import { createChurchFn, inviteChurchAdminFn, linkTenantAdminIdentityFn, listChurchesFn, lockTenantAdminFn, removeTenantAdminFn, resetTenantAdminPasswordFn, setTenantAdminPasswordFn, syncAdminMembersFn, updateChurchFn, updateTenantAdminFn } from "@/lib/churches.functions";
import type { AdminSaveInput } from "@/components/dev/AdminEditor";
import { PeopleDesk } from "@/features/people/PeopleDesk";
import { DevTicketsPanel } from "@/features/support/DevTicketsPanel";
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

const title = "CCOS Console — platform staff";
const desc =
  "The platform console: provision church tenants, map their domains, set their white-label branding and watch the system's health.";

export const Route = createFileRoute("/console")({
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
  component: ConsoleRoute,
});

/**
 * The console belongs to its own address, and to the product's own address.
 *
 * A church host — a free subdomain or a church's own domain — serves that
 * church's portal, so a console address typed there is sent back to the console
 * site. The console never mounts on a church host, which means it cannot read
 * console data from one either.
 */
function ConsoleRoute() {
  const allowed = servesDeveloperConsole(currentHostResolution());
  useEffect(() => {
    if (allowed) return;
    window.location.replace(`${consoleUrl("/console")}${window.location.search}`);
  }, [allowed]);
  if (allowed) return <DevConsole />;
  return (
    <div className="grid min-h-screen place-items-center bg-background p-6 text-center">
      <div className="max-w-sm">
        <TriangleAlert className="mx-auto mb-3 h-5 w-5 text-muted-foreground" />
        <h1 className="text-base font-semibold">The console opens on {consoleHostName()}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Taking you to {consoleHostName()}…</p>
      </div>
    </div>
  );
}

function DevConsole() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [access, setAccess] = useState<DevAccessState | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [churches, setChurches] = useState<ChurchRecord[] | null>(null);
  const [people, setPeople] = useState<PersonRecord[] | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[] | null>(null);
  const [requests, setRequests] = useState<PortalRequestRecord[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [inviteFor, setInviteFor] = useState<ChurchRecord | null>(null);

  useEffect(() => {
    let live = true;
    getDevAccess()
      .then((state) => { if (live) { setAccess(state); setUnlocked(state.authenticated); } })
      .catch(() => live && setAccess({ enforced: true, authenticated: false, staff: null }));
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
    loadRequests(live);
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

  // Applications from the website. Loaded with the rest of the console so the
  // Portal Requests badge on the rail is right before the section is opened.
  function loadRequests(live = true) {
    listPortalRequestsFn()
      .then((rows) => live && setRequests(rows))
      .catch(() => live && setNotice("Could not load portal requests."));
  }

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

  // The list is re-read after a tenant status change, so the row on screen and
  // the church it describes never disagree.
  async function reloadChurches() {
    try {
      const rows = await listChurchesFn();
      setChurches(rows);
    } catch {
      setNotice("Could not load churches from the database.");
    }
  }

  async function createChurch(
    draft: WizardDraft,
  ): Promise<{ ok: boolean; error?: string; warning?: string; steps?: ProvisionStep[] }> {
    // The wizard collects a flat form; the API groups the first admin and calls the
    // module list `enabledModules`. Sending the draft as-is used to drop both.
    const result = await createChurchFn({ data: churchCreatePayload(draft) });
    if (!result.ok) return { ok: false, error: result.error };
    setChurches((list) => [...(list ?? []), result.church]);
    setNotice(result.warning ?? null);
    patchSearch({ section: "churches", church: result.church.id });
    return {
      ok: true,
      ...(result.warning ? { warning: result.warning } : {}),
      ...(result.steps ? { steps: result.steps } : {}),
    };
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

  /**
   * Edit one admin. The server writes the admin row, the portal row, the member
   * roll and WorkOS in one call, and hands back the refreshed church so the pane
   * shows the new name without a second round trip.
   */
  async function editAdmin(
    churchId: string,
    adminId: string,
    input: AdminSaveInput,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await updateTenantAdminFn({ data: { churchId, adminId, ...input } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(result.warning ?? null);
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /** Set an admin's password directly through WorkOS — no invitation email. */
  async function setAdminPassword(
    churchId: string,
    adminId: string,
    password: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await setTenantAdminPasswordFn({ data: { churchId, adminId, password } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(result.warning ?? null);
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /**
   * Remove one church admin seat. The person's login and their other churches are
   * untouched, which is the whole point of one login holding several seats.
   */
  async function removeAdminSeat(
    churchId: string,
    adminId: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await removeTenantAdminFn({ data: { churchId, adminId } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(result.warning ?? null);
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /**
   * Lock or unlock one seat. This shuts one door, not the account: the same
   * password still opens every other church that person runs, which is exactly
   * what a platform-wide login with per-church seats is meant to do.
   */
  async function lockAdminSeat(
    churchId: string,
    adminId: string,
    locked: boolean,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await lockTenantAdminFn({ data: { churchId, adminId, locked } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(result.steps?.[0]?.detail ?? null);
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /**
   * Generate a password, set it in WorkOS and email it to the admin. The password
   * comes back so it can be read out when the mail is slow or refused.
   */
  async function resetAdminPassword(
    churchId: string,
    adminId: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await resetTenantAdminPasswordFn({ data: { churchId, adminId } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(
        result.password
          ? `New password emailed. Spare copy: ${result.password}`
          : (result.warning ?? null),
      );
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /** Point a seat at the login that is kept, so one password opens every church. */
  async function linkAdminLogin(
    churchId: string,
    adminId: string,
    workosUserId: string,
  ): Promise<{ ok: boolean; error?: string }> {
    const result = await linkTenantAdminIdentityFn({ data: { churchId, adminId, workosUserId } });
    if (result.ok) {
      setChurches((list) => (list ?? []).map((c) => (c.id === churchId ? result.church : c)));
      setNotice(result.warning ?? null);
    } else {
      setNotice(result.error);
    }
    return result.ok ? { ok: true } : { ok: false, error: result.error };
  }

  /** Reconcile a church's admins onto its member roll. */
  async function syncAdmins(churchId: string): Promise<{ ok: boolean; error?: string }> {
    const result = await syncAdminMembersFn({ data: { churchId } });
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

  /* Portal requests. The API owns the rules — reserved addresses, duplicates,
     WorkOS, the welcome email — so this desk only holds the row it got back. */

  async function reviewRequest(
    id: string,
    patch: { status?: "pending" | "under_review" | "approved"; reviewerNotes?: string | null },
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const result = await reviewPortalRequestFn({ data: { id, ...patch } });
    if (!result.ok) return { ok: false, error: result.error };
    setRequests((list) => (list ?? []).map((row) => (row.id === id ? result.request : row)));
    refreshAudit();
    return { ok: true };
  }

  /** One click: tenant, modules, finance accounts, admin identity and member roll. */
  async function approveRequest(
    id: string,
    input: { reviewerNotes: string | null; sendWelcomeEmail: boolean },
  ): Promise<
    | { ok: true; church: { id: string; name: string; slug: string }; warning?: string }
    | { ok: false; error: string }
  > {
    const result = await approvePortalRequestFn({ data: { id, ...input } });
    if (!result.ok) return { ok: false, error: result.error };
    setRequests((list) => (list ?? []).map((row) => (row.id === id ? result.request : row)));
    // A tenant that did not exist a second ago is on the list now, so the list is
    // re-read from Turso instead of being patched by hand.
    await reloadChurches();
    refreshAudit();
    if (result.warning) setNotice(result.warning);
    return result.warning
      ? { ok: true, church: result.church, warning: result.warning }
      : { ok: true, church: result.church };
  }

  async function rejectRequest(
    id: string,
    input: { reason: string; notify: boolean },
  ): Promise<{ ok: true } | { ok: false; error: string }> {
    const result = await rejectPortalRequestFn({ data: { id, ...input } });
    if (!result.ok) return { ok: false, error: result.error };
    setRequests((list) => (list ?? []).map((row) => (row.id === id ? result.request : row)));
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

  if (!unlocked || !access.staff) {
    return <StaffGate onUnlock={async () => { const state = await getDevAccess(); setAccess(state); setUnlocked(state.authenticated); }} />;
  }
  const staff = access.staff;
  const canWrite = canPlatform(staff.platformRole, "write");
  async function signOut() {
    await queryClient.cancelQueries();
    await staffRequest("logout");
    queryClient.clear();
    setChurches(null);
    setPeople(null);
    setAuditEntries(null);
    setRequests(null);
    setUnlocked(false);
    setAccess({ enforced: true, authenticated: false, staff: null });
    void navigate({ search: devSearchSchema.parse({}), replace: true });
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
      staff={staff}
      pendingRequests={(requests ?? []).filter((row) => row.status === "pending").length}
      onSignOut={() => { void signOut().catch(() => setNotice("Could not sign out. Please try again.")); }}
    >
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
          readOnly={!canWrite}
          churches={churches}
          onSection={(next) => goTo(next as DevSection)}
          onSelect={(churchId) => patchSearch({ section: "churches", church: churchId })}
          onCreate={() => setWizardOpen(true)}
        />
      )}

      {/* Staff can change their own console password here: the same WorkOS
          identity, so one screen serves members and platform operators. */}
      {section === "overview" && (
        <div className="mt-4">
          <PasswordSecurityCard
            heading="Your staff password"
            note="The account you sign in to this console with. Changing it ends your other browser sessions."
          />
        </div>
      )}

      {section === "requests" && (
        <PortalRequestsSection
          readOnly={!canWrite}
          requests={requests}
          search={search}
          onSearch={patchSearch}
          onReview={reviewRequest}
          onApprove={approveRequest}
          onReject={rejectRequest}
          onOpenChurch={(churchId) => patchSearch({ section: "churches", church: churchId, request: "" })}
        />
      )}

      {section === "churches" && (
        <ChurchesSection
          readOnly={!canWrite}
          churches={churches}
          search={search}
          onSearch={patchSearch}
          onStatus={(status) => patchSearch({ status })}
          onOpen={(churchId) => patchSearch({ church: churchId })}
          onCreate={() => setWizardOpen(true)}
        />
      )}

      {section === "organization" && <OrganizationSection canWrite={canWrite} />}
      {section === "registry" && <GlobalRegistrySection canWrite={canWrite} />}
      {section === "logins" && <LoginsSection canWrite={canWrite} />}

      {section === "health" && <InfraHealthSection />}

      {section === "admins" && (
        <AdminsSection
          readOnly={!canWrite}
          churches={churches}
          search={search}
          onOpen={(churchId) => patchSearch({ section: "churches", church: churchId })}
          onEdit={editAdmin}
          onResetPassword={resetAdminPassword}
          onRemove={removeAdminSeat}
          onLock={lockAdminSeat}
          onLink={linkAdminLogin}
        />
      )}

      {section === "people" && people && (
        <PeopleDesk
          canDelete={canPlatform(staff.platformRole, "delete")}
          readOnly={!canWrite}
          people={people}
          churches={churches}
          search={search}
          onSearch={patchSearch}
          onCreate={createPerson}
          onUpdate={updatePerson}
          onDelete={deletePerson}
        />
      )}

      {section === "tickets" && <DevTicketsPanel readOnly={!canWrite} />}

      {section === "audit" && auditEntries && (
        <AuditLogSection entries={auditEntries} search={search} onSearch={patchSearch} />
      )}

      {section === "domains" && (
        <DomainsSection
          readOnly={!canWrite}
          churches={churches}
          selectedId={search.church}
          onSelect={(churchId) => patchSearch({ church: churchId })}
          onUpdate={updateChurch}
        />
      )}

      {section === "themes" && (
        <DevBrandingStudio readOnly={!canWrite} churches={churches} />
      )}

      {/* The privacy desk belongs here, not in a staff member's own settings:
          an officer filing, an erasure queue and the incident button are church
          administration. It opens on one church at a time (the one selected in
          the Churches list), because every action below acts on that tenant. */}
      {section === "privacy" && (
        <div className="space-y-3">
          <section className="rounded-lg border border-border bg-card px-3 py-2.5 text-[11px]">
            <label className="block font-medium">
              Church this desk acts on
              <select
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs"
                value={search.church}
                onChange={(event) => patchSearch({ church: event.target.value })}
              >
                <option value="">Choose a church…</option>
                {churches.map((church) => (
                  <option key={church.id} value={church.id}>
                    {church.name} · {church.slug}
                  </option>
                ))}
              </select>
            </label>
            <p className="mt-1.5 text-[10px] text-muted-foreground">
              {selected
                ? `Every action below runs against ${selected.name}. Nothing here can reach another church.`
                : "A privacy matter is always one church's. Pick the church before opening its desk."}
            </p>
          </section>
          {selected ? (
            <PrivacySection churchId={selected.id} />
          ) : (
            <p className="rounded-lg border border-border bg-card px-3 py-3 text-[11px] text-muted-foreground">
              Pick a church above to see its Data Protection Officer, consent choices, erasure requests and
              the incident history.
            </p>
          )}
        </div>
      )}

      {/* The record eraser is the Platform Owner's alone: an owner may remove one
          person's attendance, milestones or prayer needs from a church that cannot
          or will not. The screen is shown to every staff member with the form
          disabled, but the endpoint asks for the Owner's permission again, so the
          disabled button is presentation and never the guard. */}
      {section === "records" && (
        <RecordEraserSection
          mayErase={canPlatform(staff.platformRole, "delete")}
          churches={churches}
          selectedId={search.church}
          onSelect={(churchId) => patchSearch({ church: churchId })}
          onDeleted={() => refreshAudit()}
        />
      )}

      <ChurchDetail
          readOnly={!canWrite}
        church={section === "churches" ? selected : null}
        onClose={() => patchSearch({ church: "" })}
        onUpdate={updateChurch}
        onInvite={inviteAdmin}
        onEditAdmin={editAdmin}
        onSetAdminPassword={setAdminPassword}
        onSyncAdmins={syncAdmins}
        onRefresh={reloadChurches}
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

      {section === "overview" && staff.platformRole === "owner" && <PlatformStaffPanel />}
    </DevShell>
  );
}

async function staffRequest(path: "login" | "logout", data?: { email: string; password: string }) {
  const response = await fetch(apiUrl(`/api/platform-auth/${path}`), { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, ...(data ? { body: JSON.stringify(data) } : {}) });
  if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("Staff sign-in is temporarily unavailable. Please try again.");
  const result = await response.json() as { ok?: boolean; error?: string };
  if (!response.ok || !result.ok) throw new Error(result.error ?? "Could not complete staff sign-in.");
}
function StaffGate({ onUnlock }: { onUnlock: () => Promise<void> }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setError(null);
    try { await staffRequest("login", { email, password }); setPassword(""); await onUnlock(); }
    catch (error) { setError(error instanceof Error ? error.message : "Could not sign in. Try again."); }
    finally { setBusy(false); }
  }
  return (
    <div className="grid min-h-screen place-items-center bg-background px-4">
      <div className="w-full max-w-sm">
        <img src="/brand/coss-mark.png" alt="" className="mb-4 h-9 w-auto object-contain" />
        <p className="text-xs font-semibold text-muted-foreground">CCOS · Platform staff</p>
        <h1 className="mt-2 text-2xl font-semibold">Developer console</h1>
        <form onSubmit={submit} className="mt-7 space-y-4">
          <div className="space-y-2"><label htmlFor="staff-email" className="text-sm font-medium">Email</label><Input id="staff-email" type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} required /></div>
          <div className="space-y-2"><label htmlFor="staff-password" className="text-sm font-medium">Password</label><Input id="staff-password" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || !email || !password} className="w-full">{busy ? "Signing in…" : "Sign in"}</Button>
        </form>
      </div>
    </div>
  );
}
