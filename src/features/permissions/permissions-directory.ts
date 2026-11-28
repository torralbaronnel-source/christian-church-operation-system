import { z } from "zod";
import { moduleCatalog } from "@/lib/roles-directory";
import { financeSections } from "@/lib/finance-sections";
import { ministryDirectory } from "@/lib/ministry-directory";

export const permissionActions = [
  // 1. Data visibility
  "read",
  "view-confidential",
  // 2. Data mutation
  "create",
  "edit",
  "delete",
  // 3. Workflow and accountability
  "approve",
  "verify",
  "export",
  "publish",
  "roster",
  "delegate",
  // Legacy synonym of "edit", kept so older grants keep working.
  "write",
] as const;
export type PermissionAction = typeof permissionActions[number];

/** The 11 granular operational actions, grouped for the access matrix. */
export const permissionActionGroups: { id: string; label: string; hint: string; actions: PermissionAction[] }[] = [
  { id: "visibility", label: "Visibility", hint: "What a role may see", actions: ["read", "view-confidential"] },
  { id: "mutation", label: "Data changes", hint: "Recording and editing records", actions: ["create", "edit", "delete", "write"] },
  { id: "workflow", label: "Workflow & custody", hint: "Sign-off, dual custody and release", actions: ["approve", "verify", "export", "publish", "roster", "delegate"] },
];

/** Short header text for each action column. */
export const permissionActionLabels: Record<PermissionAction, string> = {
  read: "Read",
  "view-confidential": "Confidential",
  create: "Create",
  edit: "Edit",
  write: "Write",
  delete: "Delete",
  approve: "Approve",
  verify: "Verify",
  export: "Export",
  publish: "Publish",
  roster: "Roster",
  delegate: "Delegate",
};

/** A one-line reminder of what each guarded action protects, shown on both screens. */
export const permissionActionHints: Record<PermissionAction, string> = {
  read: "Open the page and see its records",
  "view-confidential": "Unmasked member phone numbers, emails and addresses, plus pastoral notes and individual giving",
  create: "Add new records to the page",
  edit: "Change records that already exist",
  write: "Legacy name for Edit, kept so old grants still work",
  delete: "Archive or remove records",
  approve: "Sign off budgets, vouchers and disbursements",
  verify: "Second signature for dual custody",
  export: "Download rosters, directories and reports",
  publish: "Make schedules and announcements live",
  roster: "Line up volunteers into service slots",
  delegate: "Appoint sub-leads and ministry permissions",
};

/** Helper line under both permission matrices. */
export const permissionMatrixHelp =
  "Tick what this may do. Every action other than Read also needs Read, which is granted automatically.";

/** Prefix that marks a granular permission an administrator created themselves. */
export const customResourcePrefix = "custom.";
export function isCustomResource(id: string) {
  return id.startsWith(customResourcePrefix) && id.length > customResourcePrefix.length;
}

/**
 * True when the permission catalogue still knows this resource.
 *
 * A church's stored grants are read back through this: a resource that has since
 * been retired (the finance team tab, for one) must be skipped, never treated as a
 * failure, or one dead name would deny a member every other permission they hold.
 */
export function isKnownResource(id: string) {
  return permissionResources.some(r => r.id === id) || isCustomResource(id);
}

/** Turn a plain-language name into a stored custom resource id, e.g. `custom.weekly-offering-slip`. */
export function customResourceId(name: string) {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return slug ? `${customResourcePrefix}${slug}` : "";
}
export const permissionResources = [
  ...moduleCatalog,
  { id: "membership.pastoral-notes", name: "Membership · Pastoral notes" },
  // The two guarded prayer walls name their own resource, so a church can grant
  // the intercessory team without granting the pastors' vault.
  { id: "prayer.intercessory", name: "Prayer · Prayer warriors" },
  { id: "prayer.pastoral", name: "Prayer · Pastors only" },
  ...financeSections.map(s => ({ id: `finance.${s.id}`, name: `Finance · ${s.label}` })),
  ...ministryDirectory.map(m => ({ id: `ministries.${m.id}`, name: m.name })),
];
export const grantSchema = z.object({
  resource: z.string().refine(v => permissionResources.some(r => r.id === v) || isCustomResource(v), "Unknown resource"),
  action: z.enum(permissionActions),
});
export const overrideSchema = grantSchema.extend({ effect: z.enum(["allow", "deny"]) });
export type Grant = z.infer<typeof grantSchema>;

/**
 * Root access for a Platform Owner session: every resource holds every action
 * except removing a check-in, which stays forbidden for everyone by design.
 */
export function platformOwnerMatrix(): Record<string, Record<string, boolean>> {
  return Object.fromEntries(
    permissionResources.map(resource => [
      resource.id,
      Object.fromEntries(
        permissionActions.map(action => [
          action,
          !(resource.id === "attendance" && action === "delete"),
        ]),
      ),
    ]),
  );
}
export type Override = z.infer<typeof overrideSchema>;
export type AccessResource = { id: string; name: string };
export const createResourceSchema = z.object({ name: z.string().trim().min(2, "Give the permission a name").max(60) });
export type AccessRole = { id: string; slug: string; name: string; description: string; grants: Grant[]; churchId?: string; churchName?: string };
export type ModuleHead = { resource: string; title: string; canDelegate: boolean };

/**
 * One appointment of one role to one person.
 *
 * A person holds several at once - a Treasurer who is also a Youth Leader and a
 * Worship Leader - and `status`, `expiresAt` and `scope` decide what a given
 * appointment does right now: `status` and `expiresAt` whether it is still in
 * force, `scope` whether it grants inside this church or only records an
 * organization-wide office. A revoked and an expired appointment stay readable
 * on the record but grant nothing.
 */
export type AccessAssignment = {
  /** The row's own id, so one appointment can be changed or removed on its own. */
  id: string;
  roleId: string;
  status: string;
  assignedAt: string;
  expiresAt: string | null;
  assignedBy: string;
  scope: string;
};

export type AccessPerson = {
  id: string;
  fullName: string;
  roleSlug: string;
  status: string;
  /**
   * The person's first live role, kept because a few screens show one label -
   * the ledger's "Recorded By" line, a directory row. The truth is
   * `assignments`: several roles may be held, and all of them are merged.
   */
  roleId: string | null;
  /** Every role appointment this person holds, live and lapsed. */
  assignments: AccessAssignment[];
  overrides: Override[];
  heads: ModuleHead[];
};
/**
 * Whether one role appointment grants anything right now.
 *
 * Two ways an appointment stops counting: it was revoked, or its term ran out.
 * A term is written as a plain day (`2027-01-31`), and the office is held for the
 * whole of its last day, so the comparison is on the day only - an appointment
 * ending today still counts until midnight.
 */
export function assignmentIsLive(
  assignment: Pick<AccessAssignment, "status" | "expiresAt">,
  today: string = new Date().toISOString().slice(0, 10),
): boolean {
  const status = (assignment.status ?? "").trim().toLowerCase();
  if (status !== "active") return false;
  const ends = (assignment.expiresAt ?? "").trim();
  if (!ends) return true;
  return ends.slice(0, 10) >= today.slice(0, 10);
}

/**
 * The scopes an appointment can be filed under.
 *
 * `church` is the only scope that grants anything today: the office is lived
 * inside one church and every grant it carries is read against that church's own
 * modules. `organization` records a person who serves the organization itself - a
 * district officer, a convention committee member. It is kept and shown so the
 * office is on the record, and it deliberately grants nothing inside a church's
 * tenant, because a church's records are not the organization's to hand out. An
 * organizational office that needs to reach inside a church goes through the
 * governance screen's agreement, which is visible and revocable - never through a
 * quiet widening of this column.
 */
export const assignmentScopes = ["church", "organization"] as const;
export type AssignmentScope = (typeof assignmentScopes)[number];

/**
 * Whether an appointment grants permissions inside this church.
 *
 * Deny by default: a scope that was misspelled - "org", "Org Wide" - or invented
 * later is recorded on the row but grants nothing, rather than being read as a
 * normal church appointment. A row written before scopes existed reads as
 * `church`, which is what every one of them meant.
 */
export function assignmentGrantsHere(
  assignment: Pick<AccessAssignment, "scope">,
): boolean {
  const scope = (assignment.scope ?? "").trim().toLowerCase();
  if (!scope) return true;
  return scope === "church";
}

/** The appointments that count right now, whatever order they were filed in. */
export function liveAssignments(
  person: Pick<AccessPerson, "assignments">,
  today?: string,
): AccessAssignment[] {
  return person.assignments.filter((assignment) => assignmentIsLive(assignment, today));
}

/**
 * The appointments that count right now *and* grant inside this church.
 *
 * Kept apart from `liveAssignments` on purpose. The screen lists every live
 * appointment so a term-limited or organizational office stays visible, and it
 * round-trips that list when it saves - so filtering the display list would delete
 * the office. Permissions, by contrast, are read from this narrower list.
 */
export function grantingAssignments(
  person: Pick<AccessPerson, "assignments">,
  today?: string,
): AccessAssignment[] {
  return liveAssignments(person, today).filter((assignment) => assignmentGrantsHere(assignment));
}

/**
 * The grants a person actually holds: every live role merged into one list.
 *
 * This is the heart of multi-role access. A person with Treasurer, Youth Leader and
 * Worship Leader receives the union of the three - never the last one assigned,
 * and never an intersection. Roles are looked up by id; a role that is not in the
 * list belongs to a sister church and is resolved separately, because its grants
 * are filed under the church that owns it.
 *
 * Module appointments are added on top, then the person's own exceptions are
 * applied by `resolveAccess`, which stays the only place an override can win.
 */
export function mergedRoleGrants(
  person: Pick<AccessPerson, "assignments">,
  roles: readonly AccessRole[],
  today?: string,
): { grants: Grant[]; missingRoleIds: string[] } {
  const grants: Grant[] = [];
  // A union, not a list with repeats: two roles may both grant membership read,
  // and the merged answer should say so once.
  const seen = new Set<string>();
  const missingRoleIds: string[] = [];
  for (const assignment of grantingAssignments(person, today)) {
    const role = roles.find((row) => row.id === assignment.roleId);
    if (!role) {
      if (!missingRoleIds.includes(assignment.roleId)) missingRoleIds.push(assignment.roleId);
      continue;
    }
    for (const grant of role.grants) {
      const key = `${grant.resource}:${grant.action}`;
      if (seen.has(key)) continue;
      seen.add(key);
      grants.push(grant);
    }
  }
  return { grants, missingRoleIds };
}

/** "Treasurer, Youth Leader and Worship Leader" - the roles a person holds now. */
export function roleNamesLabel(names: readonly string[]): string {
  const clean = names.map((name) => name.trim()).filter(Boolean);
  if (!clean.length) return "No role";
  if (clean.length === 1) return clean[0] ?? "No role";
  return `${clean.slice(0, -1).join(", ")} and ${clean[clean.length - 1]}`;
}

/** The role names a person holds right now, in the order they were filed. */
export function liveRoleNames(
  person: Pick<AccessPerson, "assignments">,
  roles: readonly AccessRole[],
  today?: string,
): string[] {
  return grantingAssignments(person, today)
    .map((assignment) => roles.find((role) => role.id === assignment.roleId)?.name)
    .filter((name): name is string => Boolean(name));
}

export type AccessWorkspace = { churchId: string; roles: AccessRole[]; people: AccessPerson[]; resources?: AccessResource[] };

/**
 * Whether the open church owns this role, and may therefore change it.
 *
 * A role with no recorded owner is treated as this church's own, which is what
 * every row before sharing existed meant. A role owned by a sister church is
 * handed out here and edited there, so two screens can never fight over one set
 * of grants.
 */
export function roleIsOwnedBy(role: AccessRole, churchId: string): boolean {
  const owner = (role.churchId ?? churchId).trim() || churchId;
  return owner === churchId;
}

/**
 * The one role list a screen shows: this church's own, then the templates it may
 * borrow from its sisters.
 *
 * Sharing added the sisters' roles to the list, and a role both churches seeded
 * from the same built-in definition arrived twice — the Roles page showed
 * "Usher" and a second "Usher · From YES TEAM", the permission matrix grew a
 * duplicate column, and the base-role picker offered the same name twice with no
 * way to tell them apart. The slug is a role's identity, so a slug the church
 * already owns is never listed a second time: the own row wins, which is also how
 * a seat resolves and how the picker chooses. A shared role is kept when the
 * church has no role of that slug, which is the whole point of sharing.
 */
export function mergeRoleList(own: readonly AccessRole[], shared: readonly AccessRole[]): AccessRole[] {
  const seen = new Set(own.map((role) => role.slug.trim()));
  const merged = [...own];
  for (const role of shared) {
    const slug = role.slug.trim();
    if (slug && seen.has(slug)) continue;
    if (slug) seen.add(slug);
    merged.push(role);
  }
  return merged;
}

/** The sentence for an attempt to rewrite a role another church owns. */
export function sharedRoleRefusal(role: AccessRole): string {
  const owner = (role.churchName ?? "").trim() || "another church";
  return `${role.name} belongs to ${owner}, so it can only be edited there. Your own church can still hand it out.`;
}
/** Every resource a matrix shows: the built-in catalogue plus this church's own. */
export function resourceOptions(custom: AccessResource[]): AccessResource[] {
  const seen = new Set<string>();
  return [...permissionResources, ...custom]
    .filter(resource => {
      if (seen.has(resource.id)) return false;
      seen.add(resource.id);
      return true;
    })
    .map(resource => ({ id: resource.id, name: resource.name }));
}

export const accessKey = (resource: string, action: PermissionAction) => `${resource}:${action}`;

/** Exact-resource overrides win over parent defaults. Explicit read denial blocks all dependent actions. */
export function resolveAccess(grants: Grant[], overrides: Override[], resource: string, action: PermissionAction, enabledModules?: string[]): { allowed: boolean; source: string } {
  const parent = resource.split(".")[0] ?? resource;
  if (enabledModules && !enabledModules.includes(parent)) return { allowed: false, source: "Module disabled" };
  const resolve = (key: PermissionAction) => {
    const exact = overrides.find(o => o.resource === resource && o.action === key);
    const inherited = overrides.find(o => o.resource === parent && o.action === key);
    const override = exact ?? inherited;
    if (override) return { allowed: override.effect === "allow", source: override.effect === "allow" ? "User grant" : "User denial" };
    const allowed = grants.some(g => (g.resource === resource || g.resource === parent) && g.action === key);
    return { allowed, source: allowed ? "Role default" : "No grant" };
  };
  const result = resolve(action);
  if (action !== "read" && !resolve("read").allowed) return { allowed: false, source: "Read required" };
  return result;
}
/* --------------------------------------------------- access governance views */

/**
 * Friendly names for the module families the catalogue already encodes in a
 * resource id (`finance.records` belongs to Finance). Unknown families fall
 * back to a capitalised first segment, so a church's own permission never
 * shows up as a raw slug.
 */
const moduleGroupLabels: Record<string, string> = {
  membership: "Membership",
  finance: "Finance",
  ministries: "Ministries",
  prayer: "Prayer",
  events: "Events",
};

/** The family a resource id belongs to, e.g. `finance` for `finance.records`. */
export function resourceGroupId(id: string) {
  return id.split(".")[0] ?? id;
}

/** The label shown for that family on the access directory. */
export function resourceGroupLabel(id: string) {
  const key = resourceGroupId(id);
  return moduleGroupLabels[key] ?? key.charAt(0).toUpperCase() + key.slice(1);
}

/**
 * Column order for the access matrix: grouped the way an IAM console groups
 * capabilities — visibility, data changes, then workflow and custody — with the
 * legacy `write` synonym sitting beside `edit` where it belongs. Same 12
 * actions, just ordered so a reader can scan one family of powers at a time.
 */
export const matrixColumns = permissionActionGroups.flatMap((group) => group.actions);

export type ResourceGroup = { id: string; label: string; resources: AccessResource[] };

/**
 * Group the catalogue into families for the directory, keeping the order the
 * catalogue already has so a family never jumps around between renders.
 */
export function groupResourcesByModule(resources: AccessResource[]): ResourceGroup[] {
  const groups: ResourceGroup[] = [];
  for (const resource of resources) {
    const id = resourceGroupId(resource.id);
    const existing = groups.find((group) => group.id === id);
    if (existing) existing.resources.push(resource);
    else groups.push({ id, label: resourceGroupLabel(resource.id), resources: [resource] });
  }
  return groups;
}

/**
 * How much of the catalogue a role actually opens: the share of every module
 * and action combination it may perform. A grant on a family id counts for its
 * members, which is how `resolveAccess` already reads it — the meter never
 * claims more reach than the engine would honour.
 */
export function roleCoverage(
  role: AccessRole,
  resources: AccessResource[],
  actions: readonly PermissionAction[] = permissionActions,
) {
  if (!resources.length || !actions.length) return { granted: 0, possible: 0, percent: 0 };
  let granted = 0;
  for (const resource of resources) {
    for (const action of actions) {
      if (resolveAccess(role.grants, [], resource.id, action).allowed) granted += 1;
    }
  }
  const possible = resources.length * actions.length;
  return { granted, possible, percent: Math.round((granted / possible) * 100) };
}

/** One-line counts for the header of the access screen. */
export function accessSummary(workspace: AccessWorkspace) {
  return {
    people: workspace.people.length,
    activePeople: workspace.people.filter((person) => person.status.toLowerCase() === "active")
      .length,
    roles: workspace.roles.length,
    exceptions: workspace.people.reduce((total, person) => total + person.overrides.length, 0),
    custom: (workspace.resources ?? []).length,
  };
}

/**
 * The three things a church office may do to somebody's portal access.
 *
 * `disable` shuts the door and keeps the person's seat, so a treasurer on study
 * leave is not re-invited from scratch. `remove` takes the seat away. `enable`
 * reopens a disabled door. None of them touches the member roll: a person whose
 * portal access is gone is still a member of the church.
 */
export const portalActions = ["disable", "enable", "remove"] as const;
export type PortalAction = (typeof portalActions)[number];

/** The `people.status` an action leaves behind, or null when the row goes. */
export function portalStatusFor(action: PortalAction): "suspended" | "active" | null {
  if (action === "disable") return "suspended";
  if (action === "enable") return "active";
  return null;
}

/** Every action grant a module headship carries, as the resolver gives them. */
const HEAD_ACTIONS = ["read", "write", "edit", "create", "approve", "verify", "export", "roster"] as const;

/**
 * Whether this person could still manage users, counting a module headship.
 *
 * Mirrors `effectivePersonAccess`: a suspended person is refused by that gate
 * before any grant is read, so they only ever count while they stay active.
 */
function canManageUsers(
  person: AccessPerson,
  roles: AccessRole[],
  enabledModules?: string[],
  today?: string,
): boolean {
  // Every live role counts, not just the first: a treasurer who was also given the
  // church administrator role can manage users through either one.
  const grants: Grant[] = [...mergedRoleGrants(person, roles, today).grants];
  for (const head of person.heads) {
    for (const action of HEAD_ACTIONS) grants.push({ resource: head.resource, action });
    if (head.canDelegate) grants.push({ resource: head.resource, action: "delegate" });
  }
  return resolveAccess(grants, person.overrides, "users-roles", "edit", enabledModules).allowed;
}

/**
 * Refuse a portal-access change that must not happen.
 *
 * Two things are never allowed: somebody shutting their own door, and the last
 * person who can manage users doing it — either one leaves a church that nobody
 * can let anybody into, which only platform support could undo.
 */
export function portalChangeRefusal(params: {
  workspace: AccessWorkspace;
  personId: string;
  action: PortalAction;
  /** The signed-in person making the change, when that is a church person. */
  viewerId?: string | null;
  enabledModules?: string[];
}): string | null {
  const person = params.workspace.people.find((row) => row.id === params.personId);
  if (!person) return "That person is no longer on this church.";

  if (params.action === "enable") {
    return person.status.toLowerCase() === "active"
      ? "That person can already sign in."
      : null;
  }

  if (params.viewerId && params.viewerId === person.id) {
    return "That is your own access. Ask another administrator to change it.";
  }

  const survivors = params.workspace.people.filter(
    (row) => row.id !== person.id && row.status.toLowerCase() === "active",
  );
  const stillManaged = survivors.some((row) =>
    canManageUsers(row, params.workspace.roles, params.enabledModules),
  );
  if (!stillManaged) {
    return "This is the last person who can manage users here. Give somebody else that role first, or nobody could let anyone back in.";
  }
  return null;
}

export const saveRoleSchema = z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(80), description: z.string().max(500), grants: z.array(grantSchema).max(300) });
/** One role being handed to a person, with an optional term. */
export const assignmentInputSchema = z.object({
  roleId: z.string().min(1),
  // A plain day, or nothing for an office held until it is taken away.
  expiresAt: z.string().trim().max(10).nullable().optional(),
});
export const savePersonAccessSchema = z.object({
  /** Every role this person should hold. Several may be held at once. */
  roles: z.array(assignmentInputSchema).max(20).optional(),
  /** Older single-role shape, still accepted so an existing screen keeps working. */
  roleId: z.string().nullable().optional(),
  overrides: z.array(overrideSchema).max(300),
  heads: z.array(z.object({ resource: z.string().refine(v => permissionResources.some(r => r.id === v)), title: z.string().trim().min(1).max(80), canDelegate: z.boolean() })).max(40),
  reason: z.string().trim().min(3).max(500),
});
