export type PermissionLevel = { read: boolean; write: boolean; delete: boolean };

export type ModuleDefinition = { id: string; name: string };

/** Every module a role can be granted access to. Churches can rename these (white-label). */
export const moduleCatalog: ModuleDefinition[] = [
  { id: "dashboard", name: "Dashboard" },
  { id: "membership", name: "Church Membership" },
  { id: "support", name: "Support Tickets" },
  { id: "landing-page", name: "Landing Page" },
  { id: "events", name: "Schedule an Event" },
  { id: "certificates", name: "Certificates" },
  { id: "ministries", name: "Ministries" },
  { id: "finance", name: "Finance" },
  { id: "attendance", name: "Attendance" },
  { id: "pastoral-care", name: "Pastoral Care" },
  { id: "prayer", name: "Prayer Requests" },
  { id: "users-roles", name: "User Management" },
  { id: "branding", name: "Church Branding" },
  { id: "settings", name: "Settings" },
];

export type RoleRecord = {
  id: string;
  name: string;
  description: string;
  userCount: number;
  permissions: Record<string, PermissionLevel>;
};

export function emptyPermissions(): Record<string, PermissionLevel> {
  return Object.fromEntries(moduleCatalog.map((m) => [m.id, { read: false, write: false, delete: false }]));
}

/** Returns a new role with one permission flipped; write/delete imply read. */
export function togglePermission(role: RoleRecord, moduleId: string, key: keyof PermissionLevel): RoleRecord {
  const current = role.permissions[moduleId] ?? { read: false, write: false, delete: false };
  const next = { ...current, [key]: !current[key] };
  if ((key === "write" || key === "delete") && next[key]) next.read = true;
  if (key === "read" && !next.read) { next.write = false; next.delete = false; }
  return { ...role, permissions: { ...role.permissions, [moduleId]: next } };
}

/** Count of modules where the role has at least read access. */
export function accessibleModuleCount(role: RoleRecord): number {
  return moduleCatalog.filter((m) => role.permissions[m.id]?.read).length;
}

const full = Object.fromEntries(moduleCatalog.map((m) => [m.id, { read: true, write: true, delete: true }]));

const level = (read: boolean, write = false, del = false): PermissionLevel => ({ read, write, delete: del });

/**
 * The five baseline roles, written as module level access.
 *
 * This is the read/write/delete view the membership and events screens ask
 * about; the grant-by-grant truth lives in features/permissions/default-roles.
 * Both are kept in step by a test, so a new module cannot land in one only.
 */
export const sampleRoles: RoleRecord[] = [
  {
    id: "church-admin",
    name: "Church Admin",
    description: "Runs the church office: every module, every action, every setting.",
    userCount: 1,
    // Everything except removing a check-in, which no role may do.
    permissions: { ...full, attendance: level(true, true, false) },
  },
  {
    id: "senior-pastor",
    name: "Senior Pastor",
    description: "Tenant root beside the admin: full oversight, pastoral care and approvals.",
    userCount: 1,
    permissions: { ...full, attendance: level(true, true, false) },
  },
  {
    id: "associate-pastor",
    name: "Associate Pastor",
    description: "Shepherds people and services — pastoral care, prayer and events, but no finance or user management.",
    userCount: 1,
    permissions: {
      ...emptyPermissions(),
      dashboard: level(true),
      membership: level(true, true),
      "pastoral-care": level(true, true),
      events: level(true, true),
      attendance: level(true, true),
      certificates: level(true, true),
      ministries: level(true),
      prayer: level(true),
      support: level(true, true),
      "landing-page": level(true),
    },
  },
  {
    id: "ministry-leader",
    name: "Department Head",
    description: "Runs one department: its roster, volunteers and attendance, without finance or confidential notes.",
    userCount: 1,
    permissions: {
      ...emptyPermissions(),
      dashboard: level(true),
      membership: level(true),
      events: level(true),
      attendance: level(true, true),
      ministries: level(true, true),
      prayer: level(true),
      support: level(true),
    },
  },
  {
    id: "usher",
    name: "Ushers",
    description: "Stands at the door: scans member passes, marks attendance and looks up a name.",
    userCount: 1,
    permissions: {
      ...emptyPermissions(),
      dashboard: level(true),
      membership: level(true),
      events: level(true),
      attendance: level(true, true),
      prayer: level(true),
    },
  },
];
