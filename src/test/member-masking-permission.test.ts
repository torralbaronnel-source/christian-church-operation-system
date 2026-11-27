import { describe, expect, it } from "vitest";
import {
  capabilitiesFromPermissions,
  isMaskedContact,
  mayReadUnmaskedContacts,
  redactMemberForViewer,
} from "@/features/privacy/privacy-directory";
import { defaultRoleBySlug } from "@/features/permissions/default-roles";
import { resolveAccess, type Override } from "@/features/permissions/permissions-directory";

/**
 * Data privacy masking in the member register is decided by the **Confidential**
 * permission (`membership` × `view-confidential`), not by the name of the seat.
 *
 * `effectivePersonAccess` — the function the worker calls for every member list —
 * ends in `resolveAccess(grants, overrides, resource, action, enabled)`, so the
 * decisions proved here are the decisions the API makes.
 */

/** A member as the database holds them, with every tier's field populated. */
function member() {
  return {
    firstName: "Joyful",
    lastName: "Papilla",
    phone: "09171234567",
    email: "joy@gmail.com",
    homeAddress: "12 Sampaguita St, Quezon City",
    emergencyContact: "Ruth Papilla",
    emergencyPhone: "09188888888",
    birthday: "1994-03-02",
    civilStatus: "Married",
    familyNotes: "Two children in the youth ministry",
    socialMedia: "@joyful",
    pastoralNotes: "Grieving a loss; follow up weekly.",
  };
}

/** What the reader sees, given the one permission that governs masking. */
function seenBy(confidential: boolean, pastoral = false) {
  return redactMemberForViewer(member(), capabilitiesFromPermissions({ confidential, pastoral }));
}

/** The grant lookup the server performs, spelled out for one role. */
function holdsConfidential(slug: string, overrides: Override[] = []) {
  const role = defaultRoleBySlug.get(slug);
  if (!role) return false;
  return resolveAccess(role.grants, overrides, "membership", "view-confidential").allowed;
}

describe("the Confidential permission decides the tiers", () => {
  it("unmasks contact details and demographics when the permission is held", () => {
    const capabilities = capabilitiesFromPermissions({ confidential: true, pastoral: false });
    expect(capabilities.contacts).toBe(true);
    expect(capabilities.demographics).toBe(true);
  });

  it("masks both when the permission is not held", () => {
    const capabilities = capabilitiesFromPermissions({ confidential: false, pastoral: false });
    expect(capabilities.contacts).toBe(false);
    expect(capabilities.demographics).toBe(false);
  });

  it("never lets the register grant the pastoral log on its own", () => {
    // Holding Confidential over the member list is not the same as being trusted
    // with what a person told a pastor.
    const registerOnly = capabilitiesFromPermissions({ confidential: true, pastoral: false });
    expect(registerOnly.pastoral).toBe(false);
    const pastoralOnly = capabilitiesFromPermissions({ confidential: false, pastoral: true });
    expect(pastoralOnly.contacts).toBe(false);
    expect(pastoralOnly.demographics).toBe(false);
    expect(pastoralOnly.pastoral).toBe(true);
  });
});

describe("what the reader actually sees on the roll", () => {
  it("prints the real number for a reader who holds Confidential", () => {
    const seen = seenBy(true);
    expect(seen.phone).toBe("09171234567");
    expect(seen.email).toBe("joy@gmail.com");
    expect(seen.homeAddress).toBe("12 Sampaguita St, Quezon City");
    // A raw value is what the screen turns into a working call link.
    expect(isMaskedContact(seen.phone)).toBe(false);
    expect(seen.birthday).toBe("1994-03-02");
  });

  it("masks the number but keeps the roster readable for everyone else", () => {
    const seen = seenBy(false);
    expect(seen.phone).toBe("0917-***-4567");
    expect(seen.email).toBe("j**@gmail.com");
    expect(seen.homeAddress).toBeNull();
    expect(isMaskedContact(seen.phone)).toBe(true);
    // The roll still identifies the person; only the details are withheld.
    expect(seen.firstName).toBe("Joyful");
    expect(seen.lastName).toBe("Papilla");
  });

  it("drops the pastoral note from the record when that grant is absent", () => {
    // Dropped, not blanked: a masked note would still travel over the wire.
    expect("pastoralNotes" in seenBy(true, false)).toBe(false);
    expect(seenBy(true, true).pastoralNotes).toContain("Grieving");
  });
});

describe("the permission, not the job title", () => {
  it("gives the default seats that hold Confidential an unmasked roll", () => {
    for (const slug of ["church-admin", "senior-pastor", "associate-pastor"]) {
      expect(holdsConfidential(slug)).toBe(true);
      expect(isMaskedContact(seenBy(true).phone)).toBe(false);
    }
  });

  it("keeps the details masked for the seats that do not hold it", () => {
    for (const slug of ["ministry-leader", "usher"]) {
      expect(holdsConfidential(slug)).toBe(false);
      expect(isMaskedContact(seenBy(false).phone)).toBe(true);
    }
  });

  it("gives a department head no shortcut through module headship", () => {
    // `effectivePersonAccess` adds read/write/edit/… for a module head, and
    // deliberately not `view-confidential` — so leading a department still does
    // not hand over fifty phone numbers.
    const head = defaultRoleBySlug.get("ministry-leader");
    expect(head).toBeDefined();
    const asHead = resolveAccess(
      [...(head?.grants ?? []), { resource: "membership", action: "read" }],
      [],
      "membership",
      "view-confidential",
    );
    expect(asHead.allowed).toBe(false);
  });

  it("lets a church hand it to a seat that has none", () => {
    // The usher reads the roster but no numbers — until the office grants it.
    expect(holdsConfidential("usher")).toBe(false);
    const granted = holdsConfidential("usher", [
      { resource: "membership", action: "view-confidential", effect: "allow" },
    ]);
    expect(granted).toBe(true);
    expect(isMaskedContact(seenBy(granted).phone)).toBe(false);
  });

  it("lets a church take it away from a seat that had it", () => {
    // The refused case: revoking the permission masks the roll again, so masking
    // is not one-way and cannot survive on the strength of a role name.
    expect(holdsConfidential("church-admin")).toBe(true);
    const revoked = holdsConfidential("church-admin", [
      { resource: "membership", action: "view-confidential", effect: "deny" },
    ]);
    expect(revoked).toBe(false);
    expect(isMaskedContact(seenBy(revoked).phone)).toBe(true);
  });

  it("keeps the seeded seat list in step with the matrix", () => {
    // `mayReadUnmaskedContacts` is the seed description, not the authority. If the
    // two ever disagree the defaults have drifted, and this fails before a real
    // church inherits the wrong answer.
    for (const slug of ["church-admin", "senior-pastor", "associate-pastor", "ministry-leader", "usher"]) {
      expect(holdsConfidential(slug)).toBe(mayReadUnmaskedContacts(slug));
    }
  });
});
