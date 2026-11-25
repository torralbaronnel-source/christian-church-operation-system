import { describe, expect, it } from "vitest";
import {
  allowedByPreferences,
  buildDedupeKey,
  canAttempt,
  isDue,
  MAX_DELIVERY_ATTEMPTS,
  nextAttemptAt,
  preferenceFor,
} from "@/lib/notifications-directory";
import { jobsForCron } from "@/lib/scheduler.server";
import {
  churchObjectKey,
  isChurchStoragePath,
  storagePathProblem,
  uploadProblem,
} from "@/lib/storage-rules";
import { devSections } from "@/lib/dev-search";

// The rules that decide whether a message may be sent, when it may be retried,
// what a scheduled expression means, and what may be stored where.
//
// These are the parts of the pipeline that fail quietly when they are wrong: a
// message nobody receives, a job that never runs, a file that leaks into another
// church's folder. So they are tested as rules rather than through the network.

describe("a person's switches", () => {
  it("mutes a roster reminder when the person turned roster alerts off", () => {
    expect(allowedByPreferences("roster_reminder", { lineupAlerts: false })).toBe(false);
  });

  it("still allows the kinds that keep somebody in control of their own account", () => {
    // Password reset, credentials and privacy notices cannot be muted: silencing
    // them would take a right away rather than respect a choice.
    const allOff = { lineupAlerts: false, eventReminders: false, givingReceipts: false };
    expect(allowedByPreferences("password_reset", allOff)).toBe(true);
    expect(allowedByPreferences("crisis_alert", allOff)).toBe(true);
    expect(allowedByPreferences("breach_notice", allOff)).toBe(true);
  });

  it("treats a missing switch as on, so a new profile still receives mail", () => {
    expect(allowedByPreferences("giving_acknowledgement", {})).toBe(true);
    expect(allowedByPreferences("event_reminder", { eventReminders: null })).toBe(true);
  });

  it("reads the column that already exists for each kind", () => {
    expect(preferenceFor("event_reminder")).toBe("eventReminders");
    expect(preferenceFor("roster_reminder")).toBe("lineupAlerts");
    expect(preferenceFor("giving_acknowledgement")).toBe("givingReceipts");
    expect(preferenceFor("welcome")).toBeNull();
  });
});

describe("the duplicate guard", () => {
  it("builds the same key whatever case or spacing the parts arrive in", () => {
    const first = buildDedupeKey("welcome", ["CCH_DEMO", " Pastor@Example.com "]);
    const second = buildDedupeKey("welcome", ["cch_demo", "pastor@example.com"]);
    expect(first).toBe(second);
  });

  it("differs when a different person or a different record is meant", () => {
    expect(buildDedupeKey("welcome", ["a", "one@x.com"])).not.toBe(
      buildDedupeKey("welcome", ["a", "two@x.com"]),
    );
  });

  it("drops empty parts instead of building a key full of colons", () => {
    expect(buildDedupeKey("welcome", ["cch_demo", null, "", "a@b.com"])).toBe(
      "welcome:cch_demo:a@b.com",
    );
  });
});

describe("retrying a failed delivery", () => {
  it("never tries a message that already went out", () => {
    expect(canAttempt("sent", 0)).toBe(false);
    expect(canAttempt("skipped", 0)).toBe(false);
  });

  it("stops after the tries are used up", () => {
    expect(canAttempt("queued", MAX_DELIVERY_ATTEMPTS - 1)).toBe(true);
    expect(canAttempt("failed", MAX_DELIVERY_ATTEMPTS)).toBe(false);
  });

  it("waits longer each time, then gives up", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    expect(nextAttemptAt(0, now)).toBe("2026-01-01T00:01:00.000Z");
    expect(nextAttemptAt(1, now)).toBe("2026-01-01T00:05:00.000Z");
    expect(nextAttemptAt(4, now)).toBe("2026-01-01T04:00:00.000Z");
    expect(nextAttemptAt(MAX_DELIVERY_ATTEMPTS, now)).toBeNull();
  });

  it("treats a message with no schedule as due now", () => {
    expect(isDue(null)).toBe(true);
    expect(isDue("2020-01-01T00:00:00.000Z")).toBe(true);
    expect(isDue("2099-01-01T00:00:00.000Z")).toBe(false);
    // A value nobody can parse must not hold a message back for good.
    expect(isDue("not a date")).toBe(true);
  });
});

describe("the schedule", () => {
  it("runs the retention pass and the retry sweep on the first of the month", () => {
    expect(jobsForCron("0 2 1 * *")).toEqual(["retention", "delivery_retry"]);
  });

  it("runs the nightly cleanup and health check in the small hours", () => {
    expect(jobsForCron("0 3 * * *")).toEqual(["delivery_retry", "cleanup", "health"]);
  });

  it("runs the morning reminders", () => {
    expect(jobsForCron("0 8 * * *")).toEqual(["reminders", "birthdays"]);
  });

  it("still checks health for an expression nobody wrote down", () => {
    expect(jobsForCron("*/5 * * * *")).toEqual(["health"]);
    expect(jobsForCron("")).toEqual(["health"]);
  });
});

describe("a church's stored files", () => {
  const key = churchObjectKey({
    churchId: "cch_demo_03",
    category: "certificates",
    fileName: "Baptism Scan.PDF",
    now: new Date("2026-05-01T00:00:00.000Z"),
    id: "abc-123",
  });

  it("lives under the church id, in its category folder, with a random name", () => {
    expect(key).toBe("churches/cch_demo_03/certificates/1777593600000-abc-123.pdf");
  });

  it("keeps a clean extension and refuses a name that carries a path or a script", () => {
    const sneaky = churchObjectKey({
      churchId: "cch_demo_03",
      category: "members",
      fileName: "../../evil.php",
      now: new Date("2026-05-01T00:00:00.000Z"),
      id: "x",
    });
    expect(sneaky.endsWith(".php")).toBe(true);
    expect(sneaky).toContain("churches/cch_demo_03/members/");
    expect(sneaky).not.toContain("..");
  });

  it("only accepts a key inside the asking church's own folder", () => {
    expect(isChurchStoragePath(key, "cch_demo_03")).toBe(true);
    expect(isChurchStoragePath(key, "cch_yesteam_03")).toBe(false);
    expect(isChurchStoragePath("churches/cch_yesteam_03/x.png", "cch_demo_03")).toBe(false);
    expect(isChurchStoragePath("churches/cch_demo_03/../cch_yesteam_03/x.png", "cch_demo_03")).toBe(
      false,
    );
  });

  it("says why a key may not be opened, in words a person can act on", () => {
    expect(storagePathProblem("", "cch_demo_03")).toBe("Name the file to open.");
    expect(storagePathProblem("churches/cch_a/x.png", "cch_demo_03")).toBe(
      "That file belongs to another church.",
    );
    expect(storagePathProblem(key, "cch_demo_03")).toBeNull();
  });
});

describe("what may be uploaded", () => {
  it("refuses a document where only a photo belongs", () => {
    const problem = uploadProblem({
      category: "members",
      contentType: "application/pdf",
      byteLength: 1000,
    });
    expect(problem).toContain("not accepted here");
  });

  it("refuses by size before it looks at the type", () => {
    const problem = uploadProblem({
      category: "members",
      contentType: "image/png",
      byteLength: 3 * 1024 * 1024,
    });
    expect(problem).toContain("3.0 MB");
    expect(problem).toContain("limit");
  });

  it("accepts a certificate PDF and a church document", () => {
    expect(
      uploadProblem({ category: "certificates", contentType: "application/pdf", byteLength: 200_000 }),
    ).toBeNull();
    expect(
      uploadProblem({
        category: "general-documents",
        contentType: "image/jpeg",
        byteLength: 900_000,
      }),
    ).toBeNull();
  });

  it("accepts a CSV receipt but not a CSV photo", () => {
    expect(
      uploadProblem({
        category: "financial-documents",
        contentType: "text/csv",
        byteLength: 5000,
      }),
    ).toBeNull();
    expect(
      uploadProblem({ category: "events", contentType: "text/csv", byteLength: 5000 }),
    ).not.toBeNull();
  });

  it("refuses an empty file", () => {
    expect(uploadProblem({ category: "members", contentType: "image/png", byteLength: 0 })).toBe(
      "The file is empty.",
    );
  });
});

describe("the console", () => {
  it("carries the health section, so the dashboard can be reached", () => {
    expect(devSections).toContain("health");
  });
});
