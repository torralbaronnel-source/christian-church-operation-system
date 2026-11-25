import { Hono } from "hono";
import { z } from "zod";
import { requirePortalAccess, requestIdentity } from "@/lib/auth-session.server";
import { authorize } from "./guards.server";
import { getObject } from "@/lib/storage.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";
import { churchOnlyInputSchema as churchOnly } from "@/schemas/common.schema";
import {
  consentState,
  dataRequestQueue,
  declareBreach,
  decideDataRequest,
  exportMemberData,
  logDataAccess,
  myConsentState,
  privacyOfficer,
  recentAccessLogs,
  recordConsent,
  runRetentionSweep,
  savePrivacyOfficer,
  secureFileLink,
  submitDataRequest,
} from "@/features/privacy/privacy.server";

// The privacy endpoints, served by the `ccos-api` worker.
//
// Transport only: each handler parses, then asks the same guard the app used in
// process, then calls one function in privacy.server.ts. The church always comes
// from the session — the body may name one and the guard refuses a mismatch.

const churchMember = churchOnly.extend({ memberId: z.string().min(1, "Choose the member.") });

export const privacyApi = new Hono();

// Every route below needs a signed-in person, so the door is checked once here
// rather than in each handler. A stranger is told to sign in — never which box
// they filled in wrongly — and no handler reads a field before that answer.
// The one exception is the consent catalogue, which is only labels and wording.
privacyApi.use("/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  if (!c.req.path.endsWith("/consent-types")) {
    const identity = await requestIdentity();
    if (!identity.session && !identity.developer) {
      return c.json({ error: "Sign in required." }, 401);
    }
  }
  await next();
  return undefined;
});

/** The signed-in person, so their own record can be reached without a grant. */
async function selfPersonId(): Promise<string | null> {
  const identity = await requestIdentity();
  return identity.session?.person.id ?? null;
}

// GET /api/privacy/consent-types — the catalogue the screens render.
privacyApi.get("/consent-types", async (c) => {
  const { consentTypes, retentionRules, dataRequestTypes, breachSteps, exportAuditThreshold } =
    await import("@/features/privacy/privacy-directory");
  return c.json({ consentTypes, retentionRules, dataRequestTypes, breachSteps, exportAuditThreshold });
});

// POST /api/privacy/consent — record one agreement.
const consentInput = churchOnly.extend({
  memberId: z.string().optional(),
  personId: z.string().optional(),
  consentType: z.string().min(1, "Choose what the person is agreeing to."),
  capturedVia: z.enum(["web_portal", "kiosk", "paper_signed", "admin_entry"]).default("web_portal"),
  granted: z.boolean().default(true),
  allowDirectoryListing: z.boolean().default(false),
  allowMediaRelease: z.boolean().default(false),
  allowBroadcastSms: z.boolean().default(true),
});
privacyApi.post("/consent", async (c) => {
  try {
    const data = consentInput.parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    const identity = await requestIdentity();
    const result = await recordConsent({
      churchId: access.churchId,
      memberId: data.memberId ?? null,
      personId: data.personId ?? identity.session?.person.id ?? null,
      consentType: data.consentType,
      capturedVia: data.capturedVia,
      granted: data.granted,
      allowDirectoryListing: data.allowDirectoryListing,
      allowMediaRelease: data.allowMediaRelease,
      allowBroadcastSms: data.allowBroadcastSms,
      ipAddress: c.req.header("cf-connecting-ip") ?? null,
      userAgent: c.req.header("user-agent") ?? null,
    });
    return c.json(result, result.ok ? 200 : 400);
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/my-consent — the signed-in person's own consents.
privacyApi.post("/my-consent", async (c) => {
  try {
    const data = churchOnly.parse((await readBody(c)) || {});
    const identity = await requestIdentity();
    const session = identity.session;
    if (!session) return c.json({ error: "Sign in required." }, 401);
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    const result = await myConsentState({
      churchId: access.churchId,
      personId: session.person.id,
    });
    return c.json({ ok: true, data: result });
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/consent-state — what this member has agreed to.
privacyApi.post("/consent-state", async (c) => {
  try {
    const data = churchMember.parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    return c.json({ ok: true, data: await consentState(access.churchId, data.memberId) });
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/export — one member's own data, as a document.
privacyApi.post("/export", async (c) => {
  try {
    const data = churchMember.parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    const identity = await requestIdentity();
    const result = await exportMemberData({
      churchId: access.churchId,
      memberId: data.memberId,
      actorEmail: identity.session?.person.email ?? "unknown",
      actorRole: identity.session?.person.roleSlug ?? "member",
    });
    return c.json(result, result.ok ? 200 : 400);
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/requests — ask for a correction or an erasure.
const requestInput = churchOnly.extend({
  memberId: z.string().optional(),
  memberNo: z.string().optional(),
  requestType: z.enum(["correction", "erasure"]),
  details: z.string().optional(),
  reason: z.string().optional(),
});
privacyApi.post("/requests", async (c) => {
  try {
    const data = requestInput.parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    const identity = await requestIdentity();
    const result = await submitDataRequest({
      churchId: access.churchId,
      memberId: data.memberId ?? null,
      memberNo: data.memberNo ?? null,
      requestType: data.requestType,
      requestedByEmail: identity.session?.person.email ?? "",
      details: data.details ?? null,
      reason: data.reason ?? null,
    });
    return c.json(result, result.ok ? 201 : 400);
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/requests/list — the correction and erasure queue.
privacyApi.post("/requests/list", async (c) => {
  try {
    const data = churchOnly.extend({ status: z.string().optional() }).parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    const granted = await authorize({
      churchId: access.churchId,
      resource: "membership",
      action: "edit",
      sessionToken: c.req.header("x-ccos-session") ?? undefined,
    });
    if (!granted.allowed) return c.json({ error: granted.error }, 403);
    return c.json({ ok: true, data: await dataRequestQueue(access.churchId, data.status) });
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/requests/decide — approve, reject or complete one request.
privacyApi.post("/requests/decide", async (c) => {
  try {
    const data = churchOnly
      .extend({
        requestId: z.string().min(1, "Choose the request."),
        status: z.enum(["approved", "rejected", "completed"]),
        decisionNote: z.string().optional(),
      })
      .parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "edit");
    const identity = await requestIdentity();
    // An erasure removes data, so it asks for the delete grant, not the edit one.
    const action = data.status === "approved" ? "delete" : "edit";
    const granted = await authorize({
      churchId: access.churchId,
      resource: "membership",
      action,
      sessionToken: c.req.header("x-ccos-session") ?? undefined,
    });
    if (!granted.allowed) return c.json({ error: granted.error }, 403);
    const result = await decideDataRequest({
      churchId: access.churchId,
      requestId: data.requestId,
      status: data.status,
      decisionNote: data.decisionNote ?? null,
      actorEmail: identity.session?.person.email ?? "unknown",
      actorRole: identity.session?.person.roleSlug ?? "church-admin",
    });
    return c.json(result, result.ok ? 200 : 400);
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/access-log — who looked at sensitive records lately.
privacyApi.post("/access-log", async (c) => {
  try {
    const data = churchOnly.extend({ limit: z.number().int().min(1).max(200).optional() }).parse(
      (await readBody(c)) || {},
    );
    const access = await requirePortalAccess(data.churchId, "membership", "read");
    const granted = await authorize({
      churchId: access.churchId,
      resource: "membership",
      action: "view-confidential",
      sessionToken: c.req.header("x-ccos-session") ?? undefined,
    });
    if (!granted.allowed) return c.json({ error: granted.error }, 403);
    return c.json({ ok: true, data: await recentAccessLogs(access.churchId, data.limit ?? 50) });
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/retention — run the retention rules for this church.
privacyApi.post("/retention", async (c) => {
  try {
    const data = churchOnly.parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "membership", "edit");
    const identity = await requestIdentity();
    const report = await runRetentionSweep(access.churchId);
    await logDataAccess({
      churchId: access.churchId,
      actorEmail: identity.session?.person.email ?? "unknown",
      actorRole: identity.session?.person.roleSlug ?? "church-admin",
      action: "run_retention",
      resource: "church_members",
      justification: `${report.visitorNamesCleared} visitor names cleared, ${report.answeredPrayersArchived} prayer needs archived.`,
    });
    return c.json({ ok: true, data: report });
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/officer — read or save the church's Data Protection Officer.
privacyApi.post("/officer", async (c) => {
  try {
    const data = churchOnly.parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "settings", "read");
    return c.json({ ok: true, data: await privacyOfficer(access.churchId) });
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

privacyApi.post("/officer/save", async (c) => {
  try {
    const data = churchOnly
      .extend({
        dpoName: z.string().optional(),
        dpoEmail: z.string().optional(),
        dpoPhone: z.string().optional(),
        privacyManualUrl: z.string().optional(),
      })
      .parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "settings", "edit");
    const result = await savePrivacyOfficer({
      churchId: access.churchId,
      dpoName: data.dpoName ?? null,
      dpoEmail: data.dpoEmail ?? null,
      dpoPhone: data.dpoPhone ?? null,
      privacyManualUrl: data.privacyManualUrl ?? null,
    });
    return c.json(result, result.ok ? 200 : 400);
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// POST /api/privacy/breach — contain an incident: sign the church out, then record it.
privacyApi.post("/breach", async (c) => {
  try {
    const data = churchOnly
      .extend({ note: z.string().min(10, "Describe what happened in a sentence or two.") })
      .parse((await readBody(c)) || {});
    const access = await requirePortalAccess(data.churchId, "settings", "edit");
    const identity = await requestIdentity();
    const result = await declareBreach({
      churchId: access.churchId,
      actorEmail: identity.session?.person.email ?? "unknown",
      note: data.note,
    });
    return c.json(result, result.ok ? 200 : 400);
  } catch (error) {
    const message = messageFor(error);
    return c.json({ error: message }, refusalStatus(message));
  }
});

// GET /api/privacy/file?key=… — a short-lived link to one stored file.
privacyApi.get("/file", async (c) => {
  const key = c.req.query("key") ?? "";
  const churchId = c.req.query("churchId") ?? "";
  const identity = await requestIdentity();
  if (!identity.session) return c.json({ error: "Sign in required." }, 401);
  const access = await requirePortalAccess(churchId || null, "membership", "read").catch((error) => {
    return { churchId: "", error: messageFor(error) };
  });
  if (!("churchId" in access) || !access.churchId) {
    return c.json({ error: "Permission denied." }, 403);
  }
  const result = await secureFileLink({ churchId: access.churchId, key });
  if (!result.ok) return c.json({ error: result.error }, 403);
  if (result.data.url) return c.json({ ok: true, ...result.data });
  // No key pair on this worker, so the file is streamed through this endpoint
  // instead of being handed out as an address.
  const stored = await getObject(result.data.key);
  if (!stored) return c.json({ error: "That file was not found." }, 404);
  await logDataAccess({
    churchId: access.churchId,
    actorEmail: identity.session.person.email,
    actorRole: identity.session.person.roleSlug,
    action: "read_file",
    resource: "storage",
    justification: result.data.key,
  });
  return new Response(stored.body, {
    headers: {
      "content-type": stored.contentType,
      "cache-control": "private, no-store",
    },
  });
});

/** Who this request is, for a screen that wants to know before it renders. */
privacyApi.get("/me", async (c) => {
  const identity = await requestIdentity();
  const personId = await selfPersonId();
  return c.json({
    signedIn: Boolean(identity.session),
    personId,
    churchId: identity.session?.church.id ?? null,
  });
});
