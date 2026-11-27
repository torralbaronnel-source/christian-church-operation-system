import { beforeAll, describe, expect, it, vi } from "vitest";
import { runWithRequest } from "../../worker/runtime-shim";
import { churchObjectKey, isChurchStoragePath, uploadProblem } from "@/lib/storage-rules";

// A receipt or a bill filed behind an expense.
//
// Two things are being pinned here, and they are different questions:
//
//   * what may be stored at all - a PDF or a phone photo of a receipt, not a
//     spreadsheet macro somebody mailed the treasurer;
//   * who may store it - only a signed-in church user with an expense duty, and
//     only into that church's own folder.
//
// The rules are tested without a bucket, because `storage-rules` holds no storage
// call on purpose. The route is tested without a database, because the guard
// refuses before any query runs.

vi.mock("@/lib/turso.server", () => ({
  getTurso: () => ({ execute: vi.fn(), batch: vi.fn(), close: vi.fn() }),
}));

const app = vi.hoisted(async () => {
  const { apiApp } = await import("@/api/app");
  return apiApp;
});

async function call(path: string, body: unknown) {
  const api = await app;
  const request = new Request(`http://api.ccos.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return runWithRequest(request, () => api.fetch(request, {} as never, {} as never));
}

/** A valid upload body, so a refusal can only come from the guard. */
const filedReceipt = {
  fileName: "electric-bill-october.pdf",
  contentType: "application/pdf",
  // One byte is enough: the route only decodes and measures it.
  dataBase64: "QQ==",
};

beforeAll(async () => {
  await app;
}, 60_000);

describe("what may be filed as a receipt", () => {
  const slot = (contentType: string, byteLength: number) =>
    uploadProblem({ category: "financial-documents", contentType, byteLength });

  it("takes a PDF bill and a phone photo of one", () => {
    expect(slot("application/pdf", 300_000)).toBeNull();
    expect(slot("image/jpeg", 1_200_000)).toBeNull();
    expect(slot("image/png", 400_000)).toBeNull();
  });

  it("takes a CSV, because a supplier's statement arrives that way", () => {
    expect(slot("text/csv", 20_000)).toBeNull();
  });

  it("ignores a charset suffix a browser adds to the type", () => {
    expect(slot("application/pdf; charset=binary", 300_000)).toBeNull();
  });

  it("refuses a kind of file a receipt is never in, and names what it takes", () => {
    const problem = slot("application/vnd.ms-excel", 20_000);
    expect(problem).toMatch(/not accepted here/i);
    expect(problem).toMatch(/CSV/);
    expect(problem).toMatch(/PDF/);
  });

  it("refuses an empty file by name rather than storing nothing", () => {
    expect(slot("application/pdf", 0)).toBe("The file is empty.");
  });

  it("measures size before trusting the type, so a huge scan is refused on its size", () => {
    // A 40 MB file claiming to be a PDF is still refused, and the sentence says
    // why in megabytes rather than naming the type.
    const problem = slot("application/pdf", 40 * 1024 * 1024);
    expect(problem).toMatch(/40\.0 MB/);
    expect(problem).toMatch(/limit here is 8 MB/);
  });

  it("holds a receipt to the document limit, not the small image one", () => {
    // 5 MB would be too big for an event photo and is fine for a scanned bill.
    expect(slot("application/pdf", 5 * 1024 * 1024)).toBeNull();
  });
});

describe("where a receipt is filed", () => {
  it("files it in the church's own financial-documents folder", () => {
    const key = churchObjectKey({
      churchId: "cch_yesteam_03",
      category: "financial-documents",
      fileName: "Electric Bill October.PDF",
      now: new Date("2026-11-22T08:00:00Z"),
      id: "abc-123",
    });
    expect(key.startsWith("churches/cch_yesteam_03/financial-documents/")).toBe(true);
    // The extension is kept, lowercased; the name itself is not trusted.
    expect(key.endsWith(".pdf")).toBe(true);
    expect(key).not.toContain("Electric");
  });

  it("gives two uploads of the same file name different keys", () => {
    const one = churchObjectKey({ churchId: "cch_a", category: "financial-documents", fileName: "bill.pdf" });
    const two = churchObjectKey({ churchId: "cch_a", category: "financial-documents", fileName: "bill.pdf" });
    expect(one).not.toBe(two);
  });

  it("recognises its own church's key and no other church's", () => {
    const key = churchObjectKey({
      churchId: "cch_yesteam_03",
      category: "financial-documents",
      fileName: "bill.pdf",
      id: "k1",
    });
    expect(isChurchStoragePath(key, "cch_yesteam_03")).toBe(true);
    expect(isChurchStoragePath(key, "cch_tbchurch_03")).toBe(false);
  });

  it("does not let a key walk out of the church's folder", () => {
    expect(
      isChurchStoragePath("churches/cch_yesteam_03/../cch_tbchurch_03/financial-documents/x.pdf", "cch_yesteam_03"),
    ).toBe(false);
  });
});

describe("the receipt upload route on ccos-api", () => {
  it("is routed by the worker rather than missing", async () => {
    const response = await call("/api/finance/receipt", filedReceipt);
    expect(response.status).not.toBe(404);
  });

  it("refuses an upload without a session, keeping the reason", async () => {
    const response = await call("/api/finance/receipt", filedReceipt);
    expect(response.status).toBe(401);
    expect((await response.json()).error).toMatch(/sign in/i);
  });

  it("names what is missing when the form was submitted with nothing attached", async () => {
    // The form sends empty strings when the picker was never used, so this is
    // the shape of a real empty submission - not a hand-made body with a key
    // left out. Parsed before the guard, the way every sibling finance route
    // behaves, so the sentence tells the caller what to fix.
    const response = await call("/api/finance/receipt", {
      fileName: "",
      contentType: "",
      dataBase64: "",
    });
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/choose a file/i);
  });
});
