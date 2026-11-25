import { describe, expect, it } from "vitest";
import { isKnownResource, resolveAccess, savePersonAccessSchema, type Grant } from "@/features/permissions/permissions-directory";
const grants: Grant[] = [{ resource: "finance", action: "read" }, { resource: "finance", action: "write" }];
describe("micro-level permissions", () => {
  it("inherits page access from the role module grant", () => { expect(resolveAccess(grants, [], "finance.expenses", "write").allowed).toBe(true); });
  it("denies an individual action without changing role defaults", () => { expect(resolveAccess(grants, [{resource:"finance.expenses",action:"write",effect:"deny"}], "finance.expenses", "write").allowed).toBe(false); expect(resolveAccess(grants, [], "finance.expenses", "write").allowed).toBe(true); });
  it("supports an individual grant beyond the base role", () => { expect(resolveAccess(grants, [{resource:"finance.expenses",action:"approve",effect:"allow"}], "finance.expenses", "approve").allowed).toBe(true); });
  it("blocks writes when the user is explicitly denied read", () => { expect(resolveAccess(grants, [{resource:"finance",action:"read",effect:"deny"},{resource:"finance.expenses",action:"write",effect:"allow"}], "finance.expenses", "write").allowed).toBe(false); });
  it("never grants an unassigned resource", () => { expect(resolveAccess(grants, [], "membership", "read").allowed).toBe(false); });
  it("disabled modules override grants", () => { expect(resolveAccess(grants, [], "finance.expenses", "read", ["membership"]).allowed).toBe(false); });
  it("requires a reason for individual access changes", () => { expect(savePersonAccessSchema.safeParse({roleId:null,overrides:[],heads:[],reason:""}).success).toBe(false); });
  it("rejects unknown resources", () => { expect(savePersonAccessSchema.safeParse({roleId:null,overrides:[{resource:"super-admin",action:"read",effect:"allow"}],heads:[],reason:"Test reason"}).success).toBe(false); });
  // A grant naming a tab that was later removed used to fail the whole access read,
  // which took the finance page down for every role that held it. The reader now
  // skips such a name, so the rest of that role's permissions still work.
  it("no longer knows a retired finance tab", () => { expect(isKnownResource("finance.users")).toBe(false); });
  it("still knows every live finance sub-module", () => {
    for (const id of ["overview", "tithes", "donations", "expenses", "transactions", "funds", "budgets", "reports"]) {
      expect(isKnownResource(`finance.${id}`)).toBe(true);
    }
  });
  it("keeps a church's own granular permission", () => { expect(isKnownResource("custom.weekly-offering-slip")).toBe(true); });
  it("keeps the surviving grants when one name was retired", () => {
    const stored: Grant[] = [{ resource: "finance.expenses", action: "read" }, { resource: "finance.expenses", action: "write" }, { resource: "finance.users", action: "read" } as Grant];
    const kept = stored.filter(g => isKnownResource(g.resource));
    // The retired name drops out; the two live ones stay and still allow the write.
    expect(kept).toHaveLength(2);
    expect(resolveAccess(kept, [], "finance.expenses", "write").allowed).toBe(true);
  });
});
