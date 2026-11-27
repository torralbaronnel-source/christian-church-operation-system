import { Hono } from "hono";
import { z } from "zod";
import { requireDevAccess } from "@/lib/dev-access.server";
import { messageFor, readBody, refusalStatus } from "./route-helpers";

// The organizational hierarchy, served by `ccos-api` for the developer console.
//
// Every route here asks for a platform staff session first, so nothing about the
// hierarchy is readable from a church's own portal. Region → District → Church is
// administration: it decides which churches a leader may see, never what may be
// read inside one.
//
// A refusal that a person can act on — "that would run in a circle" — comes back
// as a 409 with the sentence, because it is an answer, not a server fault.

export const platformOrganizationApi = new Hono();

platformOrganizationApi.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

const createRegionInput = z.object({
  name: z.string().trim().min(2, "A region name is required."),
  description: z.string().trim().max(500).nullable().optional(),
  countryCode: z.string().trim().max(2).nullable().optional(),
});

const createDistrictInput = z.object({
  regionId: z.string().trim().min(1, "Choose the region this district belongs to."),
  name: z.string().trim().min(2, "A district name is required."),
  description: z.string().trim().max(500).nullable().optional(),
});

const placeChurchInput = z.object({
  churchId: z.string().trim().min(1, "Choose the church."),
  districtId: z.string().trim().min(1).nullable(),
});

const relationshipInput = z.object({
  parentChurchId: z.string().trim().min(1, "Choose the church this relationship starts from."),
  childChurchId: z.string().trim().min(1, "Choose the church this relationship points to."),
  type: z.string().trim().min(1, "Choose the kind of relationship."),
  notes: z.string().trim().max(500).nullable().optional(),
});

const seatInput = z.object({
  staffId: z.string().trim().min(1, "Choose the staff member."),
  level: z.string().trim().min(1, "Choose a level for this seat."),
  regionId: z.string().trim().nullable().optional(),
  districtId: z.string().trim().nullable().optional(),
  churchId: z.string().trim().nullable().optional(),
  title: z.string().trim().max(120).nullable().optional(),
});

/** A seat handed to a colleague: one colleague, one rung, one place. */
const delegationInput = z.object({
  targetStaffId: z.string().trim().min(1, "Choose the staff member who receives this seat."),
  level: z.enum(["church", "district"], {
    message: "Choose whether this seat covers one church or one district.",
  }),
  placeId: z.string().trim().min(1, "Choose the place this seat covers."),
  title: z.string().trim().max(120).nullable().optional(),
});

/** POST /api/platform/organization/hierarchy — regions, districts and placements. */
platformOrganizationApi.post("/hierarchy", async (c) => {
  await requireDevAccess("read");
  const { listRegions, listChurchPlacements } = await import(
    "@/features/organization/organization.server"
  );
  const [regions, churches] = await Promise.all([listRegions(), listChurchPlacements()]);
  return c.json({ regions, churches });
});

/** POST /api/platform/organization/region/create */
platformOrganizationApi.post("/region/create", async (c) => {
  const staff = await requireDevAccess();
  const data = createRegionInput.parse(await readBody(c));
  const { createRegion } = await import("@/features/organization/organization.server");
  return c.json(
    await createRegion({
      name: data.name,
      description: data.description ?? null,
      countryCode: data.countryCode ?? null,
      actor: staff.email,
    }),
    201,
  );
});

/** POST /api/platform/organization/district/create */
platformOrganizationApi.post("/district/create", async (c) => {
  const staff = await requireDevAccess();
  const data = createDistrictInput.parse(await readBody(c));
  const { createDistrict } = await import("@/features/organization/organization.server");
  return c.json(
    await createDistrict({
      regionId: data.regionId,
      name: data.name,
      description: data.description ?? null,
      actor: staff.email,
    }),
    201,
  );
});

/** POST /api/platform/organization/church/place — move a church, or clear its district. */
platformOrganizationApi.post("/church/place", async (c) => {
  const staff = await requireDevAccess();
  const data = placeChurchInput.parse(await readBody(c));
  const { setChurchDistrict } = await import("@/features/organization/organization.server");
  return c.json(await setChurchDistrict({ ...data, actor: staff.email }));
});

/** POST /api/platform/organization/relationships — every bond, both churches named. */
platformOrganizationApi.post("/relationships", async (c) => {
  await requireDevAccess("read");
  const { listChurchRelationships } = await import(
    "@/features/organization/organization.server"
  );
  return c.json(await listChurchRelationships());
});

/**
 * POST /api/platform/organization/relationship/create
 *
 * A rule refusal answers 409 with the sentence, so the console can show it as
 * guidance next to the form instead of as a crash.
 */
platformOrganizationApi.post("/relationship/create", async (c) => {
  const staff = await requireDevAccess();
  const data = relationshipInput.parse(await readBody(c));
  const { createChurchRelationship } = await import(
    "@/features/organization/organization.server"
  );
  const result = await createChurchRelationship({
    parentChurchId: data.parentChurchId,
    childChurchId: data.childChurchId,
    type: data.type,
    notes: data.notes ?? null,
    actor: staff.email,
  });
  if (!result.ok) return c.json({ error: result.reason }, 409);
  return c.json(result, 201);
});

/** POST /api/platform/organization/relationship/end — history stays, nobody is deleted. */
platformOrganizationApi.post("/relationship/end", async (c) => {
  const staff = await requireDevAccess();
  const data = z
    .object({ id: z.string().trim().min(1, "Choose the relationship.") })
    .parse(await readBody(c));
  const { endChurchRelationship } = await import(
    "@/features/organization/organization.server"
  );
  return c.json(await endChurchRelationship({ id: data.id, actor: staff.email }));
});

/** POST /api/platform/organization/seats — who reaches which place. */
platformOrganizationApi.post("/seats", async (c) => {
  await requireDevAccess("read");
  const { listOrganizationalSeats } = await import(
    "@/features/organization/organization.server"
  );
  return c.json(await listOrganizationalSeats());
});

/** POST /api/platform/organization/seat/save */
platformOrganizationApi.post("/seat/save", async (c) => {
  const staff = await requireDevAccess();
  const data = seatInput.parse(await readBody(c));
  const { saveOrganizationalSeat } = await import(
    "@/features/organization/organization.server"
  );
  const result = await saveOrganizationalSeat({
    staffId: data.staffId,
    level: data.level,
    regionId: data.regionId ?? null,
    districtId: data.districtId ?? null,
    churchId: data.churchId ?? null,
    title: data.title ?? null,
    actor: staff.email,
  });
  if (!result.ok) return c.json({ error: result.reason }, 409);
  return c.json(result, 201);
});

/** POST /api/platform/organization/seat/revoke */
platformOrganizationApi.post("/seat/revoke", async (c) => {
  const staff = await requireDevAccess();
  const data = z
    .object({ id: z.string().trim().min(1, "Choose the seat.") })
    .parse(await readBody(c));
  const { revokeOrganizationalSeat } = await import(
    "@/features/organization/organization.server"
  );
  return c.json(await revokeOrganizationalSeat({ id: data.id, actor: staff.email }));
});

/**
 * POST /api/platform/organization/delegation
 *
 * Hands a seat to a colleague, refused unless it reaches no further than the
 * asking leader's own places -- a mother church administrator governs the
 * branches in its organization and never another organization's.
 *
 * The rung is re-read from the database when the form is submitted, so a church
 * moved into the district after the page loaded is still inside the seat.
 */
platformOrganizationApi.post("/delegation", async (c) => {
  const staff = await requireDevAccess();
  const data = delegationInput.parse(await readBody(c));
  const { placeCoverage, grantDelegatedSeat } = await import(
    "@/features/organization/organization.server"
  );
  const coverage = await placeCoverage(data.level, data.placeId);
  if (!coverage) {
    return c.json(
      {
        error: data.level === "district" ? "That district was not found." : "That church was not found.",
      },
      409,
    );
  }
  const result = await grantDelegatedSeat({
    actorStaffId: String((staff as { id?: string }).id ?? ""),
    targetStaffId: data.targetStaffId,
    level: data.level,
    placeId: data.placeId,
    title: data.title ?? null,
    actor: staff.email,
  });
  if (!result.ok) return c.json({ error: result.reason }, 409);
  return c.json(
    { id: result.id, placeName: coverage.placeName, churchCount: coverage.churchIds.length },
    201,
  );
});

/** The places a delegation may cover, for the console's picker. */
platformOrganizationApi.post("/delegation/places", async (c) => {
  const staff = await requireDevAccess("read");
  const { listChurchPlacements, listRegions, staffReach } = await import(
    "@/features/organization/organization.server"
  );
  const staffReachResult = await staffReach(String((staff as { id?: string }).id ?? ""));
  const [places, regions] = await Promise.all([listChurchPlacements(), listRegions()]);
  return c.json({ places, regions, visibleChurchIds: staffReachResult.visibleChurchIds });
});

/**
 * POST /api/platform/organization/place/status
 *
 * Archive or restore a region or district. Nothing is deleted: the row keeps its
 * id, so a retired place can be brought back and its churches keep their parish.
 * A refusal is a 409 with the sentence a person can act on.
 */
platformOrganizationApi.post("/place/status", async (c) => {
  const staff = await requireDevAccess();
  const data = z
    .object({
      id: z.string().trim().min(1, "Choose the place."),
      level: z.enum(["region", "district"], { message: "Choose a region or a district." }),
      status: z.enum(["active", "archived"], { message: "Choose active or archived." }),
    })
    .parse(await readBody(c));
  const { setPlaceStatus } = await import("@/features/organization/organization.server");
  const result = await setPlaceStatus({ ...data, actor: staff.email });
  if (!result.ok) return c.json({ error: result.reason }, 409);
  return c.json(result.place);
});

/**
 * POST /api/platform/organization/place/history
 *
 * What happened to one place. Moves of churches into and out of a district are
 * found through the before/after snapshots, so a district does not look untouched
 * while churches came and went.
 */
platformOrganizationApi.post("/place/history", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({ id: z.string().trim().min(1, "Choose the place.") })
    .parse(await readBody(c));
  const { listPlaceHistory } = await import("@/features/organization/organization.server");
  return c.json(await listPlaceHistory({ id: data.id }));
});

platformOrganizationApi.post("/organization/churches", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({ organizationId: z.string().trim().min(1, "Choose the organization.") })
    .parse(await readBody(c));
  const { listOrganizationChurches } = await import("@/features/organization/organization.server");
  return c.json(await listOrganizationChurches(data.organizationId));
});

/** POST /api/platform/organization/organizations — every organization and its size. */
platformOrganizationApi.post("/organizations", async (c) => {
  await requireDevAccess("read");
  const { listOrganizations } = await import("@/features/organization/organization.server");
  return c.json(await listOrganizations());
});

platformOrganizationApi.post("/organization/create", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      name: z.string().trim().min(2, "An organization name is required."),
      slug: z.string().trim().min(3, "The address must be at least 3 characters."),
      governance: z.string().trim().optional(),
      description: z.string().trim().max(500).nullable().optional(),
      countryCode: z.string().trim().max(2).nullable().optional(),
    })
    .parse(await readBody(c));
  const { createOrganization } = await import("@/features/organization/organization.server");
  const result = await createOrganization({
    name: data.name,
    slug: data.slug,
    ...(data.governance ? { governance: data.governance } : {}),
    description: data.description ?? null,
    countryCode: data.countryCode ?? null,
    actor: staff.email,
  });
  return c.json(result);
});

/** POST /api/platform/organization/church/organize — link, move or detach a church. */
platformOrganizationApi.post("/church/organize", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      churchId: z.string().trim().min(1, "Choose the church."),
      organizationId: z.string().trim().min(1).nullable(),
    })
    .parse(await readBody(c));
  const { setChurchOrganization } = await import("@/features/organization/organization.server");
  return c.json(await setChurchOrganization({ ...data, actor: staff.email }));
});

/** POST /api/platform/organization/headquarters — name or clear the mother church. */
platformOrganizationApi.post("/headquarters", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      organizationId: z.string().trim().min(1, "Choose the organization."),
      churchId: z.string().trim().min(1).nullable(),
    })
    .parse(await readBody(c));
  const { setOrganizationHeadquarters } = await import("@/features/organization/organization.server");
  return c.json(await setOrganizationHeadquarters({ ...data, actor: staff.email }));
});

/**
 * POST /api/platform/organization/update — rename an organization or change its model.
 *
 * `write`, because the governance model decides whether every unit below may set
 * its own policy. The slug is not editable here: it is the address churches are
 * reached by.
 */
platformOrganizationApi.post("/organization/update", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      organizationId: z.string().trim().min(1, "Choose the organization."),
      name: z.string().trim().min(2, "An organization name is required.").optional(),
      governance: z.string().trim().optional(),
      description: z.string().trim().max(500).nullable().optional(),
    })
    .parse(await readBody(c));
  const { updateOrganization } = await import("@/features/organization/organization.server");
  const result = await updateOrganization({
    organizationId: data.organizationId,
    ...(data.name === undefined ? {} : { name: data.name }),
    ...(data.governance === undefined ? {} : { governance: data.governance }),
    ...(data.description === undefined ? {} : { description: data.description }),
    actor: staff.email,
  });
  return c.json(result);
});

/**
 * POST /api/platform/organization/church/organize/bulk — link many churches at once.
 *
 * Grouping a whole district by hand is one round trip per church. This does it in
 * one call with one audit entry, and reports how many churches left another
 * organization so the console can say it rather than hide it.
 */
platformOrganizationApi.post("/church/organize/bulk", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      churchIds: z
        .array(z.string().trim().min(1, "Choose the churches."))
        .min(1, "Choose at least one church."),
      organizationId: z.string().trim().min(1).nullable(),
    })
    .parse(await readBody(c));
  const { setChurchesOrganization } = await import(
    "@/features/organization/organization.server"
  );
  return c.json(
    await setChurchesOrganization({
      churchIds: data.churchIds,
      organizationId: data.organizationId,
      actor: staff.email,
    }),
  );
});

/** POST /api/platform/organization/reach — what the signed-in staff member reaches. */
platformOrganizationApi.post("/reach", async (c) => {
  const staff = await requireDevAccess("read");
  const { staffReach } = await import("@/features/organization/organization.server");
  return c.json(await staffReach(staff.id));
});

/** POST /api/platform/organization/policies — how the rules bind one unit right now. */
platformOrganizationApi.post("/policies", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({
      organizationId: z.string().trim().min(1, "Choose the organization."),
      churchId: z.string().trim().min(1).nullable().optional(),
    })
    .parse(await readBody(c));
  const { listPolicies } = await import("@/features/organization/organization.server");
  return c.json(
    await listPolicies({
      organizationId: data.organizationId,
      churchId: data.churchId ?? null,
    }),
  );
});

/**
 * POST /api/platform/organization/policy/save — set one rule and record it.
 *
 * `write` access, because this decides what a whole network of churches may do.
 */
platformOrganizationApi.post("/policy/save", async (c) => {
  const staff = await requireDevAccess("write");
  const data = z
    .object({
      organizationId: z.string().trim().min(1, "Choose the organization."),
      churchId: z.string().trim().min(1).nullable().optional(),
      policyKey: z.string().trim().min(1, "Choose the policy."),
      state: z.string().trim().min(1, "Choose inherited, customized or restricted."),
      note: z.string().trim().max(500).nullable().optional(),
    })
    .parse(await readBody(c));
  const { savePolicy } = await import("@/features/organization/organization.server");
  const result = await savePolicy({
    organizationId: data.organizationId,
    churchId: data.churchId ?? null,
    policyKey: data.policyKey,
    state: data.state,
    note: data.note ?? null,
    actor: staff.email,
  });
  if (!result.ok) return c.json({ error: result.reason }, 409);
  return c.json(result);
});

/** POST /api/platform/organization/policy/history — every recorded change. */
platformOrganizationApi.post("/policy/history", async (c) => {
  await requireDevAccess("read");
  const data = z
    .object({
      organizationId: z.string().trim().min(1, "Choose the organization."),
      churchId: z.string().trim().min(1).nullable().optional(),
    })
    .parse(await readBody(c));
  const { listPolicyHistory } = await import("@/features/organization/organization.server");
  return c.json(
    await listPolicyHistory({
      organizationId: data.organizationId,
      churchId: data.churchId ?? null,
    }),
  );
});

platformOrganizationApi.onError((err, c) => {
  const message = messageFor(err);
  return c.json({ error: message }, refusalStatus(message));
});
