import { defaultRoleDefinitions } from "@/features/permissions/default-roles";

/** One role a church admin may hand out, as the dialog names it. */
export type GrantableRole = { slug: string; name: string };

/**
 * The roles this church can actually hand out.
 *
 * It used to be the five built-in roles only, which made a church's own roles
 * invisible: YES TEAM created "Youth Officers" and it never appeared in the
 * picker, so a seat could not be given that role at all. The church's own rows
 * are now the source, and the built-in names only decide the order — a role the
 * church renamed still shows the name that church chose.
 */
export function grantableRoleOptions(
  roles: readonly { slug: string; name: string }[],
): GrantableRole[] {
  const bySlug = new Map<string, GrantableRole>();
  for (const role of roles) {
    const slug = role.slug.trim();
    if (!slug) continue;
    // The first role wins a slug clash, and callers list the church's own roles
    // before the ones a sister church shares. That matches how a seat is
    // resolved (own church first), so the picker can never display one role
    // while the grant is written against another.
    if (bySlug.has(slug)) continue;
    bySlug.set(slug, { slug, name: role.name.trim() || slug });
  }
  const builtInOrder = new Map(defaultRoleDefinitions.map((role, index) => [role.slug, index]));
  return [...bySlug.values()].sort((a, b) => {
    const left = builtInOrder.get(a.slug);
    const right = builtInOrder.get(b.slug);
    if (left !== undefined && right !== undefined) return left - right;
    if (left !== undefined) return -1;
    if (right !== undefined) return 1;
    return a.name.localeCompare(b.name);
  });
}

/**
 * Which role the picker starts on.
 *
 * The old default was the slug "member", which two of three live churches never
 * seeded — the select then showed "Church Admin" while the form posted "member",
 * so the person was seated with no role at all. The first role the church really
 * has is the only honest starting point.
 */
export function initialRoleSlug(options: readonly GrantableRole[]): string {
  const admin = options.find((role) => role.slug === "church-admin");
  return admin?.slug ?? options[0]?.slug ?? "";
}

/**
 * Refuses a role the church cannot hand out.
 *
 * The grant used to skip the role assignment silently when the slug was not
 * found, giving a person a seat that opened nothing — the "walang lumalabas"
 * report. An unknown slug is now a sentence the operator can act on.
 */
export function unknownRoleMessage(slug: string, churchName?: string): string {
  const where = churchName ? ` at ${churchName}` : "";
  return `There is no "${slug}" role${where}, so nobody was given access. Pick a role from the list, or create it under Roles first.`;
}
