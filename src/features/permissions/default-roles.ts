import type { Grant, PermissionAction } from "./permissions-directory";

/**
 * The six baseline roles every new church starts with.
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

export const defaultRoleDefinitions: DefaultRoleDefinition[] = [
  {
    slug: "senior-pastor",
    name: "Senior Pastor",
    description: "Tenant root: oversight of every module, pastoral care and approvals.",
    grants: grantsOf({
      dashboard: [],
      membership: ["view-confidential", "create", "edit"],
      "membership.pastoral-notes": ["view-confidential", "create", "edit"],
      events: ["create", "edit", "publish"],
      attendance: ["create"],
      ministries: ["create", "edit", "roster", "delegate"],
      certificates: ["create", "edit"],
      finance: ["view-confidential", "create", "edit", "approve"],
      "pastoral-care": ["view-confidential", "create", "edit"],
      "users-roles": ["edit", "delegate"],
      support: ["create", "edit"],
      "landing-page": ["create", "edit"],
      settings: ["edit"],
    }),
  },
  {
    slug: "church-admin",
    name: "Church Administrator",
    description: "Day-to-day operations: membership, events, certificates and rosters.",
    grants: grantsOf({
      dashboard: [],
      membership: ["create", "edit", "delete", "export"],
      events: ["create", "edit", "delete"],
      attendance: ["create"],
      certificates: ["create", "edit"],
      ministries: ["create", "edit", "roster"],
      finance: [],
      "users-roles": [],
      support: ["create", "edit"],
      "landing-page": ["create", "edit"],
      settings: ["edit"],
    }),
  },
  {
    slug: "finance-officer",
    name: "Finance Officer",
    description: "Counts offerings, records expenses and signs off vouchers — never alone.",
    grants: grantsOf({
      dashboard: [],
      finance: ["view-confidential", "create", "edit", "approve", "verify", "export"],
    }),
  },
  {
    slug: "ministry-leader",
    name: "Ministry Leader",
    description: "Heads one ministry: rosters and delegates within their own team.",
    grants: grantsOf({
      dashboard: [],
      membership: [],
      events: [],
      attendance: ["create"],
      ministries: ["create", "edit", "roster", "delegate"],
    }),
  },
  {
    slug: "usher",
    name: "Usher / Greeter",
    description: "Runs the check-in station and scans member passes.",
    grants: grantsOf({
      dashboard: [],
      membership: [],
      events: [],
      attendance: ["create"],
    }),
  },
  {
    slug: "member",
    name: "Member",
    description: "Directory and event calendar only. Congregation profiles have no login by default.",
    grants: grantsOf({
      dashboard: [],
      membership: [],
    }),
  },
];

/** A role definition keyed by its slug, for lookups in tests and the seeder. */
export const defaultRoleBySlug = new Map(defaultRoleDefinitions.map((role) => [role.slug, role]));
