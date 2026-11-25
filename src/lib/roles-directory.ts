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

export const sampleRoles: RoleRecord[] = [
  { id: "senior-pastor", name: "Senior Pastor", description: "Full access to every module and setting.", userCount: 1, permissions: { ...full } },
  {
    id: "church-admin",
    name: "Church Administrator",
    description: "Manages membership, events, certificates and day-to-day operations.",
    userCount: 2,
    permissions: {
      ...emptyPermissions(),
      dashboard: { read: true, write: false, delete: false },
      membership: { read: true, write: true, delete: true },
      events: { read: true, write: true, delete: true },
      certificates: { read: true, write: true, delete: false },
      ministries: { read: true, write: true, delete: false },
      support: { read: true, write: true, delete: false },
      "landing-page": { read: true, write: true, delete: false },
      attendance: { read: true, write: true, delete: false },
    },
  },
  {
    id: "ministry-leader",
    name: "Ministry Leader",
    description: "Heads a ministry: roster, lineup and schedule of their own team.",
    userCount: 6,
    permissions: {
      ...emptyPermissions(),
      dashboard: { read: true, write: false, delete: false },
      membership: { read: true, write: false, delete: false },
      ministries: { read: true, write: true, delete: false },
      attendance: { read: true, write: true, delete: false },
    },
  },
  {
    id: "finance-officer",
    name: "Finance Officer",
    description: "Records tithes, donations and expenses. Cannot approve own entries.",
    userCount: 1,
    permissions: {
      ...emptyPermissions(),
      dashboard: { read: true, write: false, delete: false },
      finance: { read: true, write: true, delete: false },
    },
  },
];
