// Pure types and helpers for the `/dev` People Desk.
//
// Same rule as the other *-directory.ts modules: no database, no React — only
// types, constants and small pure functions. Server code lives in
// people.server.ts and the client-callable wrappers in people.functions.ts.

export const personStatuses = ["active", "invited", "suspended"] as const;
export type PersonStatus = (typeof personStatuses)[number];

export const peopleRoles = [
  { slug: "tenant-owner", label: "Tenant Owner" },
  { slug: "church-admin", label: "Church Admin" },
  { slug: "senior-pastor", label: "Senior Pastor" },
  { slug: "associate-pastor", label: "Associate Pastor" },
  { slug: "ministry-leader", label: "Department Head" },
  { slug: "usher", label: "Ushers" },
  { slug: "member", label: "Member" },
] as const;

export type PersonRoleSlug = (typeof peopleRoles)[number]["slug"];

/** One person record as the console sees it. */
export type PersonRecord = {
  id: string; // ppl_<slug>_<nn>
  churchId: string;
  fullName: string;
  email: string;
  title?: string | undefined;
  roleSlug: string;
  status: PersonStatus;
  phone?: string | undefined;
  notes?: string | undefined;
  workosUserId?: string | undefined;
  createdAt?: string | undefined;
  updatedAt?: string | undefined;
};

export function formatPersonId(slug: string, seq: number): string {
  const clean = slug
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  return `ppl_${clean}_${String(seq).padStart(2, "0")}`;
}

export function roleLabel(slug: string): string {
  return peopleRoles.find((role) => role.slug === slug)?.label ?? slug;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export const personFilters = ["all", "active", "invited", "suspended"] as const;
export type PersonFilter = (typeof personFilters)[number];

export const roleFilters = ["all", ...peopleRoles.map((role) => role.slug)] as const;
export type RoleFilter = (typeof roleFilters)[number];

/** Filter people by the search box, the status chip and the role chip. */
export function filterPeople<T extends PersonRecord>(
  people: T[],
  query: string,
  status: PersonFilter,
  role: RoleFilter,
  churchId = "",
): T[] {
  const needle = query.trim().toLowerCase();
  return people.filter((person) => {
    if (churchId && person.churchId !== churchId) return false;
    if (status !== "all" && person.status !== status) return false;
    if (role !== "all" && person.roleSlug !== role) return false;
    if (!needle) return true;
    return `${person.fullName} ${person.email} ${person.id} ${person.title ?? ""} ${roleLabel(
      person.roleSlug,
    )}`
      .toLowerCase()
      .includes(needle);
  });
}

export function peopleCounts(people: PersonRecord[]) {
  return {
    all: people.length,
    active: people.filter((p) => p.status === "active").length,
    invited: people.filter((p) => p.status === "invited").length,
    suspended: people.filter((p) => p.status === "suspended").length,
  };
}

export type PersonInput = {
  churchId: string;
  fullName: string;
  email: string;
  title?: string | undefined;
  roleSlug: string;
  status: PersonStatus;
  phone?: string | undefined;
  notes?: string | undefined;
};

export type PersonChange = {
  fullName?: string | undefined;
  email?: string | undefined;
  title?: string | undefined;
  roleSlug?: string | undefined;
  status?: PersonStatus | undefined;
  phone?: string | undefined;
  notes?: string | undefined;
};
