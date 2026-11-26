import { describe, expect, it } from "vitest";

import { isPlatformLevelPath, normalizePathname } from "@/lib/platform-routes";

// The rule under test decides whether a page wears the church app shell or
// stands on its own. Getting it wrong is what put a church sidebar (and, in demo
// mode, "Demo Church — sample data") around the public request form.
describe("isPlatformLevelPath", () => {
  it("keeps the public pages out of the church shell", () => {
    for (const path of ["/platform", "/get-started", "/terms", "/privacy", "/login"]) {
      expect(isPlatformLevelPath(path), path).toBe(true);
    }
  });

  it("treats a typed trailing slash the same as the plain address", () => {
    // The request form fell back into the shell for this spelling.
    expect(isPlatformLevelPath("/get-started/")).toBe(true);
    expect(isPlatformLevelPath("/platform/")).toBe(true);
    expect(isPlatformLevelPath("/login/")).toBe(true);
  });

  it("gives the developer console its own frame, sections included", () => {
    expect(isPlatformLevelPath("/dev")).toBe(true);
    expect(isPlatformLevelPath("/dev/")).toBe(true);
    expect(isPlatformLevelPath("/dev/requests")).toBe(true);
    expect(isPlatformLevelPath("/dev/churches/abc")).toBe(true);
  });

  it("gives the console's new address the same frame", () => {
    // The console moved off `/dev` and onto its own host, at `/console`.
    expect(isPlatformLevelPath("/console")).toBe(true);
    expect(isPlatformLevelPath("/console/")).toBe(true);
    expect(isPlatformLevelPath("/console/requests")).toBe(true);
  });

  it("keeps the whole console site out of the church shell", () => {
    // On `dev.coss.life` every path is that site's own page — including the front
    // page at `/`, which would otherwise be wrapped in a church's sidebar.
    for (const path of ["/", "/console", "/members", "/finance"]) {
      expect(isPlatformLevelPath(path, true), path).toBe(true);
    }
    // The same paths on any other host keep their normal answer.
    expect(isPlatformLevelPath("/", false)).toBe(false);
    expect(isPlatformLevelPath("/members", false)).toBe(false);
  });

  it("gives a permanent member pass its own frame", () => {
    // The holder of the card has no account, so the church sidebar must not ask
    // them to sign in before they can see the card in their hand.
    expect(isPlatformLevelPath("/q")).toBe(true);
    expect(isPlatformLevelPath("/q/abc123")).toBe(true);
    // A church page whose name merely begins with q keeps its sidebar.
    expect(isPlatformLevelPath("/quotations")).toBe(false);
  });

  it("leaves every church page inside the church shell", () => {
    for (const path of [
      "/",
      "/members",
      "/finance",
      "/attendance",
      "/ministries",
      "/certificates",
      "/landing-page",
      "/users-roles",
      "/settings",
      "/support",
    ]) {
      expect(isPlatformLevelPath(path), path).toBe(false);
    }
  });

  it("does not catch a church page that merely starts with a public name", () => {
    // A prefix rule here would have hidden the shell from real church pages.
    for (const path of ["/platform-tour", "/get-started-guide", "/loginfoo", "/terms-of-giving", "/devotional"]) {
      expect(isPlatformLevelPath(path), path).toBe(false);
    }
  });

  it("treats an empty path as the home page, which belongs to the shell", () => {
    expect(isPlatformLevelPath("")).toBe(false);
  });
});

describe("normalizePathname", () => {
  it("strips trailing slashes but never leaves an empty path", () => {
    expect(normalizePathname("/get-started/")).toBe("/get-started");
    expect(normalizePathname("/members///")).toBe("/members");
    expect(normalizePathname("/")).toBe("/");
    expect(normalizePathname("")).toBe("/");
  });
});
