import {
  permissionActions,
  permissionResources,
  type Grant,
  type PermissionAction,
} from "./permissions-directory";

/**
 * The five baseline roles every church starts with.
 *
 * Grants are written per resource id. The resolver already walks the parent of
 * a dotted id (`finance.tithes` falls back to `finance`), so a parent grant
 * covers its sections and `read` is added for every resource that carries any
 * other action — a grant without `read` would be refused anyway.
 */
export type DefaultRoleDefinition = {
  slug: string;
  name: string;
  description: string;
  grants: Grant[];
};

type GrantSpec = Partial<Record<string, PermissionAction[]>>;

/** Adds `read` to every resource that has another action, and de-duplicates. */
function grantsOf(spec: GrantSpec): Grant[] {
  const seen = new Set<string>();
  const out: Grant[] = [];
  for (const [resource, actions] of Object.entries(spec)) {
    const list: PermissionAction[] = ["read", ...(actions ?? [])];
    for (const action of list) {
      const key = `${resource}:${action}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ resource, action });
    }
  }
  return out;
}

/**
 * The pairs nobody holds — not even the tenant root.
 *
 * Removing a check-in erases the proof that someone came, so Attendance is the
 * one resource where "all permissions" deliberately stops short of `delete`.
 */
const forbiddenGrants: Grant[] = [{ resource: "attendance", action: "delete" }];

function isForbidden(grant: Grant) {
  return forbiddenGrants.some((f) => f.resource === grant.resource && f.action === grant.action);
}

/** Every action on every resource the matrix can show, minus the forbidden pairs. */
function allGrants(): Grant[] {
  return permissionResources.flatMap((resource) =>
    permissionActions
      .map((action) => ({ resource: resource.id, action }))
      .filter((grant) => !isForbidden(grant)),
  );
}

export const defaultRoleDefinitions: DefaultRoleDefinition[] = [
  {
    slug: "church-admin",
    name: "Church Admin",
    description: "Runs the church office: every module, every action, every setting.",
    grants: allGrants(),
  },
  {
    slug: "senior-pastor",
    name: "Senior Pastor",
    description: "Tenant root beside the admin: full oversight, pastoral care and approvals.",
    grants: allGrants(),
  },
  {
    slug: "associate-pastor",
    name: "Associate Pastor",
    description: "Shepherds people and services — pastoral care, prayer and events, but no finance or user management.",
    grants: grantsOf({
      dashboard: [],
      membership: ["view-confidential", "create", "edit"],
      "membership.pastoral-notes": ["view-confidential", "create", "edit"],
      "pastoral-care": ["view-confidential", "create", "edit"],
      events: ["create", "edit"],
      attendance: ["create"],
      certificates: ["create", "edit"],
      ministries: [],
      prayer: [],
      "prayer.intercessory": ["create", "edit"],
      "prayer.pastoral": ["view-confidential", "create", "edit"],
      support: ["create", "edit"],
      "landing-page": [],
    }),
  },
  {
    slug: "ministry-leader",
    name: "Department Head",
    description: "Runs one department: its roster, volunteers and attendance, without finance or confidential notes.",
    grants: grantsOf({
      dashboard: [],
      membership: [],
      events: [],
      attendance: ["create"],
      ministries: ["create", "edit", "roster", "delegate"],
      prayer: [],
      support: [],
    }),
  },
  {
    slug: "usher",
    name: "Ushers",
    description: "Stands at the door: scans member passes, marks attendance and looks up a name.",
    grants: grantsOf({
      dashboard: [],
      membership: [],
      events: [],
      attendance: ["create"],
      prayer: [],
    }),
  },
];

/** A role definition keyed by its slug, for lookups in tests and the seeder. */
export const defaultRoleBySlug = new Map(defaultRoleDefinitions.map((role) => [role.slug, role]));

/** True when the role holds every allowed action on every resource. */
export function holdsFullAccess(role: DefaultRoleDefinition): boolean {
  return allGrants().every((grant) =>
    role.grants.some((own) => own.resource === grant.resource && own.action === grant.action),
  );
}
