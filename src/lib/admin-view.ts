// Presentation helpers for church admins, shared by the `/dev` console.
// Pure functions only — no database, no React.

/** "3 admins" / "1 admin" — never "admin(s)". */
export function formatAdminCount(count: number): string {
  return count === 1 ? "1 admin" : `${count} admins`;
}

/** Badge tone for a WorkOS invitation state. */
export function adminStatusTone(status: string): string {
  switch (status) {
    case "active":
      return "border-emerald-200 bg-emerald-50 text-emerald-700";
    case "invited":
      return "border-sky-200 bg-sky-50 text-sky-700";
    case "pending":
      return "border-amber-200 bg-amber-50 text-amber-700";
    case "revoked":
      return "border-rose-200 bg-rose-50 text-rose-700";
    default:
      return "border-border bg-muted/50 text-muted-foreground";
  }
}
