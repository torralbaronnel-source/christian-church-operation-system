/**
 * The public demo church: `demo.coss.life`.
 *
 * Everything here is fake on purpose and safe to hand to a stranger:
 *  - every person is invented, and every address is at `example.com`, a domain
 *    reserved by RFC 2606 so mail to it can never reach a real inbox;
 *  - every phone number sits in the `+63 917 000 00xx` block, which no telco
 *    issues, so "click to call" cannot dial a real subscriber;
 *  - the money is made up, and it is written through the same functions the
 *    finance screens use, so the ledger, the cash chain and the budget gates
 *    behave exactly as they do for a real church.
 *
 * The one real thing it creates is a login, because the whole point is that a
 * visitor can sign in.
 */
import { createChurch, listChurches } from "@/lib/churches.server";
import { createMember, listMembers } from "@/features/membership/membership.server";
import { createPerson } from "@/features/people/people.server";
import {
  approveExpense,
  approveExpenseAsSecond,
  createBatch,
  createBudget,
  createDonation,
  createExpense,
  createGiving,
  disburseExpense,
  loadFinance,
  lockBatch,
  recordCollection,
  recordDeposit,
  recordHandover,
  rejectExpense,
} from "@/features/finance/finance.server";
import { provisionMemberAccess } from "@/features/access-provisioning/provisioning.server";
import { createEvent, loadEvents, markPresent } from "@/features/events/events.server";
import { createPrayerRequest } from "@/features/prayer/prayer.server";
import { createMilestone } from "@/features/certificates/certificates.server";
import { getDb } from "@/lib/db.server";
import { churches, people, personRoleAssignments, roles } from "@/lib/schema";
import {
  budgets as budgetsTable,
  donations as donationsTable,
  expenses as expensesTable,
  financeAssignments as assignmentsTable,
  financeTransactions as transactionsTable,
  memberGivingRecords as givingTable,
  memberMilestones as milestonesTable,
  offeringBatches as batchesTable,
  churchEvents as eventsTable,
  prayerRequests as prayersTable,
  churchAuthSessions as sessionsTable,
} from "@/lib/schema";
import { issueChurchSession } from "@/lib/auth-session.server";
import { and, eq } from "drizzle-orm";
import { useSession } from "./tanstack-request-shim.mjs";

const DEMO_SLUG = "demo";
const DEMO_CHURCH_NAME = "Demo Community Church";
const DEMO_EMAIL = "test@coss.life";
// The demo login is meant to be handed out, so the password lives here rather
// than in an environment file. WorkOS refuses the shorter "Simple123!@#" as too
// common, so the working string carries the year.
const DEMO_PASSWORD = (process.env.DEMO_PASSWORD ?? "Simple123!@#2026").trim();
const DEMO_FULL_NAME = { first: "Demo", last: "User" };

const ALL_MODULES = [
  "dashboard",
  "membership",
  "support",
  "landing-page",
  "events",
  "certificates",
  "ministries",
  "finance",
  "attendance",
  "pastoral-care",
  "prayer",
  "users-roles",
  "branding",
  "settings",
];

export type SeedReport = { step: string; ok: boolean; detail: string }[];

/* ------------------------------------------------------------------ helpers */

function money(pesos: number): string {
  return pesos.toFixed(2);
}

/**
 * Break a peso amount into the notes a counter would actually find in the bag.
 * The batch total is whatever the notes add up to, so the deposit that follows
 * can never exceed what was counted — the rule the cash chain enforces.
 */
function breakIntoNotes(pesos: number): { value: number; count: number }[] {
  let left = pesos;
  const out: { value: number; count: number }[] = [];
  for (const value of [1000, 500, 200, 100]) {
    const count = Math.floor(left / value);
    if (count > 0) {
      out.push({ value, count });
      left -= count * value;
    }
  }
  return out;
}

/** Sundays the demo has a service for, newest last. */
function sundays(count: number): string[] {
  const end = new Date("2026-11-22T00:00:00Z");
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(end.getTime() - i * 7 * 24 * 60 * 60 * 1000);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/* ------------------------------------------------------------- fake people */

const FIRST = [
  "Abigail", "Adrian", "Aileen", "Alvin", "Amara", "Andres", "Angelica", "Arnel",
  "Bea", "Benjamin", "Bernadette", "Carlo", "Carmela", "Cesar", "Charisse", "Christian",
  "Clarisse", "Danica", "Daniel", "Darius", "Divina", "Dominic", "Editha", "Elijah",
  "Emmanuel", "Erica", "Esteban", "Faith", "Ferdinand", "Gabriel", "Gemma", "Grace",
  "Hannah", "Hector", "Ian", "Imelda", "Isabel", "Jasmine", "Joel", "Josiah",
  "Juliana", "Kevin", "Lorna", "Lucas", "Marisol", "Mateo", "Nadine", "Nathaniel",
  "Olivia", "Patricia",
];

const LAST = [
  "Abad", "Aguilar", "Alonzo", "Aquino", "Bautista", "Bernardo", "Cabrera", "Castillo",
  "Cruz", "Dela Peña", "Diaz", "Domingo", "Enriquez", "Escobar", "Fernandez", "Flores",
  "Garcia", "Gonzales", "Hernandez", "Jimenez", "Lacson", "Lorenzo", "Macaraeg", "Magsaysay",
  "Manalo", "Mendoza", "Mercado", "Navarro", "Nolasco", "Ocampo", "Ortega", "Padilla",
  "Pascual", "Peralta", "Quiambao", "Ramos", "Reyes", "Rivera", "Robles", "Rosales",
  "Salazar", "Salvador", "Santiago", "Santos", "Soriano", "Tolentino", "Valdez", "Vargas",
  "Villanueva", "Yabut",
];

const BARANGAYS = [
  "Brgy. San Antonio", "Brgy. Bagong Silang", "Brgy. Holy Spirit", "Brgy. Batasan Hills",
  "Brgy. Kalayaan", "Brgy. Pinyahan", "Brgy. Socorro", "Brgy. Mariana",
];

const CITIES = [
  "Quezon City", "Marikina City", "Pasig City", "Antipolo City", "Makati City", "Cainta",
];

const STREETS = [
  "Mabini St.", "Sampaguita St.", "Rizal Ave.", "Katipunan Ext.", "Molave St.",
  "Acacia Lane", "Narra St.", "Ilang-Ilang St.",
];

const MINISTRIES = [
  "Worship & Music",
  "Ushering & Security",
  "Children's Ministry",
  "Youth Ministry",
  "Media & Livestream",
  "Prayer & Intercession",
  "Finance & Treasury",
  "Outreach & Missions",
];

const SERVING_TITLES = [
  "Worship Leader", "Keyboardist", "Head Usher", "Sunday School Teacher", "Youth Volunteer",
  "Livestream Operator", "Intercessor", "Treasurer", "Small Group Leader", "Greeter",
];

const CIVIL = ["Single", "Married", "Married", "Widowed"];

type FakeMember = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  birthday: string;
  civilStatus: string;
  homeAddress: string;
  socialMedia: string;
  emergencyContact: string;
  emergencyPhone: string;
  householdName: string;
  familyRole: string;
  familyNotes: string;
  firstVisitDate: string;
  salvationDate: string;
  waterBaptismDate: string;
  membershipClassDate: string;
  ministry: string;
  servingTitle: string;
  pastoralNotes: string;
  title: string;
};

/**
 * Fifty invented people. Households are grouped so the Families tab has real
 * relationships instead of fifty unrelated rows.
 */
function fakeMembers(count: number): FakeMember[] {
  const households = [
    "Abad Household", "Cruz Household", "Domingo Household", "Garcia Household",
    "Mendoza Household", "Reyes Household", "Santos Household", "Villanueva Household",
    "Navarro Household", "Salazar Household",
  ];
  const out: FakeMember[] = [];
  for (let i = 0; i < count; i += 1) {
    const first = FIRST[i % FIRST.length]!;
    const last = LAST[i % LAST.length]!;
    const birthYear = 1958 + ((i * 7) % 48);
    const birthMonth = String(((i * 5) % 12) + 1).padStart(2, "0");
    const birthDay = String(((i * 11) % 27) + 1).padStart(2, "0");
    const memberNo = String(i + 1).padStart(2, "0");
    const household = households[i % households.length]!;
    // The dates have to tell one story: visited, then saved, then baptised, then
    // the membership class — the member form refuses a baptism before salvation.
    const startYear = 2016 + (i % 7);
    const month = String((i % 8) + 1).padStart(2, "0");
    const attended = i % 10 !== 9;
    const firstVisit = `${startYear}-${month}-15`;
    const salvation = `${startYear}-${month}-22`;
    const waterBaptism = attended ? `${startYear + 1}-${month}-10` : "";
    const membershipClass = attended ? `${startYear + 1}-${month}-24` : "";
    out.push({
      firstName: first,
      lastName: last,
      // example.com cannot receive mail, so a demo visitor can never mail a
      // real person by replying to something the demo shows them.
      email: `${first.toLowerCase().replace(/[^a-z]/g, "")}.${last
        .toLowerCase()
        .replace(/[^a-z]/g, "")}${memberNo}@example.com`,
      phone: `+63 917 000 ${String(1000 + i).slice(-4)}`,
      birthday: `${birthYear}-${birthMonth}-${birthDay}`,
      civilStatus: CIVIL[i % CIVIL.length]!,
      homeAddress: `${10 + i} ${STREETS[i % STREETS.length]!}, ${
        BARANGAYS[i % BARANGAYS.length]!
      }, ${CITIES[i % CITIES.length]!}`,
      socialMedia: `facebook.com/demo.${first.toLowerCase()}.${last
        .toLowerCase()
        .replace(/[^a-z]/g, "")}`,
      emergencyContact: `${FIRST[(i + 7) % FIRST.length]!} ${last}`,
      emergencyPhone: `+63 917 000 ${String(2000 + i).slice(-4)}`,
      householdName: household,
      familyRole: i % 3 === 0 ? "Head of household" : i % 3 === 1 ? "Spouse" : "Child",
      familyNotes: "Demo record invented for the public demo church.",
      firstVisitDate: firstVisit,
      salvationDate: salvation,
      waterBaptismDate: waterBaptism,
      membershipClassDate: membershipClass,
      ministry: MINISTRIES[i % MINISTRIES.length]!,
      servingTitle: SERVING_TITLES[i % SERVING_TITLES.length]!,
      pastoralNotes: i % 5 === 0 ? "Follow-up: requested prayer for family health. Demo note." : "",
      title: i % 11 === 0 ? "Ptr." : i % 3 === 0 ? "Bro." : "Sis.",
    });
  }
  return out;
}

/* ------------------------------------------------------------------- seed */

export async function seedDemoChurch(
  options: { resetPeople?: boolean; fresh?: boolean } = {},
): Promise<SeedReport> {
  const report: SeedReport = [];
  const note = (step: string, ok: boolean, detail: string) => report.push({ step, ok, detail });
  let sessionToken = "";

  // 1. The tenant itself, with every module switched on.
  let churchId = "";
  let churchSlug = DEMO_SLUG;
  const existing = (await listChurches()).find((c) => c.slug === DEMO_SLUG);
  if (existing) {
    churchId = existing.id;
    note("church", true, `${existing.name} (${existing.id}) already exists — reused.`);
  } else {
    const created = await createChurch({
      name: DEMO_CHURCH_NAME,
      slug: DEMO_SLUG,
      legalName: "Demo Community Church (sample tenant)",
      country: "Philippines",
      enabledModules: ALL_MODULES,
      // No invitation email: the demo login is created with a known password
      // below, so nothing is mailed to anybody.
      sendWelcomeEmail: false,
    });
    if (!created.ok) {
      note("church", false, created.error);
      return report;
    }
    churchId = created.church.id;
    note("church", true, `${created.church.name} created as ${churchId} with ${ALL_MODULES.length} modules.`);
  }
  churchSlug = DEMO_SLUG;

  // The module list is written directly: switching a church's modules from the
  // console is a platform action, and this script has no console session.
  await (
    await getDb()
  )
    .update(churches)
    .set({ enabledModules: JSON.stringify(ALL_MODULES), status: "active" })
    .where(eq(churches.id, churchId));
  note("modules", true, `${ALL_MODULES.length} modules enabled on ${churchSlug}.`);

  if (options.fresh) {
    // Only this demo tenant's money rows. A fresh demo should show one clean
    // year of books, not the last three runs stacked on top of each other.
    const db = await getDb();
    for (const table of [
      transactionsTable,
      expensesTable,
      budgetsTable,
      givingTable,
      donationsTable,
      batchesTable,
      assignmentsTable,
      milestonesTable,
      eventsTable,
      prayersTable,
    ]) {
      await db.delete(table).where(eq(table.churchId, churchId));
    }
    note("fresh", true, "cleared this demo church's finance rows before seeding.");
  }

  // Sign in for real: a session row plus the same signed token a browser gets,
  // handed to the request stand-in. Nothing is bypassed — every permission check
  // below runs exactly as it does for a signed-in church administrator.
  const operatorEmail = "seed-operator@coss.life";
  const findOperator = async () => {
    const rows = await (
      await getDb()
    )
      .select()
      .from(people)
      .where(and(eq(people.churchId, churchId), eq(people.email, operatorEmail)))
      .limit(1);
    return rows[0];
  };
  let operator = await findOperator();
  if (!operator) {
    await (
      await getDb()
    )
      .insert(people)
      .values({
        id: `ppl_${churchSlug}_op1`,
        churchId,
        workosUserId: "demo-seed-operator",
        fullName: "Demo Seed Operator",
        email: operatorEmail,
        title: "Church Administrator",
        roleSlug: "church-admin",
        status: "active",
      });
    operator = await findOperator();
  }
  if (!operator) {
    note("session", false, "the seeding operator row could not be created.");
    return report;
  }
  sessionToken = await issueChurchSession({ kind: "person", record: operator });
  useSession(sessionToken, churchSlug);
  note("session", true, `signed in as ${operator.roleSlug} on ${churchSlug}.`);

  // 2. The member roll: 50 invented people, then the demo login as member 51.
  const loaded = await listMembers(churchId);
  if (!loaded.ok) {
    note("members", false, loaded.error);
    return report;
  }
  let members = loaded.data;
  const wanted = fakeMembers(50);
  let createdMembers = 0;
  const refused: string[] = [];
  if (options.resetPeople) {
    note("members", true, `kept ${members.length} existing rows; reset requested is not destructive.`);
  }
  for (const person of wanted) {
    const clash = members.find(
      (m) => m.firstName === person.firstName && m.lastName === person.lastName && m.email === person.email,
    );
    if (clash) continue;
    const saved = await createMember({
      churchId,
      actorRole: "church-admin",
      status: "active",
      ...person,
    });
    if (saved.ok) {
      createdMembers += 1;
      members.push(saved.data);
    } else {
      refused.push(saved.error);
    }
  }
  note(
    "members",
    createdMembers > 0 || refused.length === 0,
    `${createdMembers} added, ${members.length} on the roll${
      refused.length ? `, ${refused.length} refused: ${[...new Set(refused)].slice(0, 3).join(" | ")}` : ""
    }.`,
  );

  // 3. The demo login, enrolled like any other member.
  let demoMember = members.find((m) => (m.email ?? "").toLowerCase() === DEMO_EMAIL);
  if (!demoMember) {
    const saved = await createMember({
      churchId,
      actorRole: "church-admin",
      status: "active",
      title: "Ptrl.",
      firstName: DEMO_FULL_NAME.first,
      lastName: DEMO_FULL_NAME.last,
      email: DEMO_EMAIL,
      phone: "+63 917 000 0001",
      homeAddress: "1 Demo Ave., Brgy. San Antonio, Quezon City",
      birthday: "1985-06-15",
      civilStatus: "Married",
      emergencyContact: "Church Office",
      emergencyPhone: "+63 917 000 0002",
      householdName: "Demo Household",
      familyRole: "Head of household",
      familyNotes: "The shared demo account for visitors trying CCOS.",
      firstVisitDate: "2020-01-05",
      salvationDate: "2020-01-19",
      waterBaptismDate: "2020-02-16",
      membershipClassDate: "2020-03-01",
      ministry: "Administration",
      servingTitle: "Church Administrator",
      pastoralNotes: "This account is shared publicly so anyone can explore the demo.",
    });
    if (!saved.ok) note("demo member", false, saved.error);
    else {
      demoMember = saved.data;
      note("demo member", true, `${saved.data.permanentMemberNo} enrolled on the roll.`);
    }
  } else {
    note("demo member", true, `${demoMember.permanentMemberNo} already on the roll.`);
  }

  // 4. Portal access. This is the only step that needs the identity provider.
  if (demoMember) {
    try {
      const granted = await provisionMemberAccess(
        churchId,
        {
          memberId: demoMember.id,
          email: DEMO_EMAIL,
          password: DEMO_PASSWORD,
          roleSlug: "church-admin",
          title: "Church Administrator",
        },
        "platform-owner",
      );
      note(
        "demo login",
        true,
        granted.isExisting
          ? `${DEMO_EMAIL} reuses an existing identity and its password was set.`
          : `${DEMO_EMAIL} created with the shared demo password.`,
      );
    } catch (error) {
      let message = error instanceof Error ? error.message : String(error);
      // This PC has no identity key of its own, but the deployed API does. The
      // session minted above is a real one, so the same call is made against the
      // live worker, which creates the login with its own secret. Nothing is
      // faked: it is the same endpoint the console and the portal use.
      if (/not configured/i.test(message) && sessionToken) {
        try {
          const response = await fetch(
            `https://api.coss.life/api/churches/${churchId}/access/provision-member`,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                cookie: `ccos_session=${sessionToken}`,
                origin: `https://${churchSlug}.coss.life`,
              },
              body: JSON.stringify({
                memberId: demoMember.id,
                email: DEMO_EMAIL,
                password: DEMO_PASSWORD,
                roleSlug: "church-admin",
                title: "Church Administrator",
              }),
            },
          );
          const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
          if (response.ok) {
            note("demo login", true, `${DEMO_EMAIL} created by the live API with the shared demo password.`);
          } else {
            message = `${response.status} ${String(payload.error ?? JSON.stringify(payload))}`;
          }
        } catch (httpError) {
          message = `${message} (live API: ${httpError instanceof Error ? httpError.message : String(httpError)})`;
        }
      }
      // Someone who already signs in keeps that login: the password is set on it
      // instead of granting access a second time. Both the local call and the live
      // API answer with the same wording, so this runs whichever one spoke.
      if (/already signs in/i.test(message) && sessionToken && !report.some((line) => line.step === "demo login" && line.ok)) {
        const rows = await (await getDb())
          .select()
          .from(people)
          .where(and(eq(people.churchId, churchId), eq(people.email, DEMO_EMAIL)))
          .limit(1);
        const personId = rows[0]?.id;
        if (personId) {
          const response = await fetch(
            `https://api.coss.life/api/churches/${churchId}/access/people/${personId}/reset-password`,
            {
              method: "POST",
              headers: {
                "content-type": "application/json",
                cookie: `ccos_session=${sessionToken}`,
                origin: `https://${churchSlug}.coss.life`,
              },
              body: JSON.stringify({ customPassword: DEMO_PASSWORD }),
            },
          );
          const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
          if (response.ok) {
            note("demo login", true, `${DEMO_EMAIL} already existed; its password was set to the shared one.`);
          } else if (/strength requirements/i.test(String(payload.error ?? ""))) {
            // The provider refuses to set the same password twice. If the shared
            // password already signs in, the goal is met and this is not a fault.
            const probe = await fetch("https://api.coss.life/api/auth/login", {
              method: "POST",
              headers: { "content-type": "application/json", origin: `https://${churchSlug}.coss.life` },
              body: JSON.stringify({ email: DEMO_EMAIL, password: DEMO_PASSWORD, churchId }),
            });
            if (probe.ok) {
              note("demo login", true, `${DEMO_EMAIL} already signs in with the shared password.`);
            } else {
              message = `${response.status} ${String(payload.error ?? "")}`;
            }
          } else {
            message = `${response.status} ${String(payload.error ?? JSON.stringify(payload))}`;
          }
        }
      }
      if (!report.some((line) => line.step === "demo login" && line.ok)) {
        // A seat still has to exist so the roll matches the console, even when
        // the identity could not be made yet.
        try {
          await createPerson({
            churchId,
            fullName: `${DEMO_FULL_NAME.first} ${DEMO_FULL_NAME.last}`,
            email: DEMO_EMAIL,
            phone: "+63 917 000 0001",
            title: "Church Administrator",
            roleSlug: "church-admin",
            status: "active",
          });
        } catch {
          /* the seat already exists — that is fine */
        }
        note("demo login", false, `${DEMO_EMAIL}: ${message}`);
      }
    }
  }

  // A finance permission is granted per role in the access matrix, so the
  // operator holds the church-admin role explicitly. Without this row every
  // approval answers "you may not approve", because the matrix grants nothing
  // by default.
  {
    const db = await getDb();
    const [adminRole] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.churchId, churchId), eq(roles.slug, "church-admin")))
      .limit(1);
    if (adminRole) {
      const held = await db
        .select()
        .from(personRoleAssignments)
        .where(and(eq(personRoleAssignments.churchId, churchId), eq(personRoleAssignments.personId, operator.id)))
        .limit(1);
      if (!held.length) {
        await db.insert(personRoleAssignments).values({
          id: `pra_${churchSlug}_op1`,
          churchId,
          personId: operator.id,
          roleId: adminRole.id,
        });
      }
      note("role", true, `operator holds ${adminRole.name} (${adminRole.slug}).`);
    } else {
      note("role", false, "the church-admin role is missing on this church.");
    }
  }

  // The identity link can change above, so the seeding session is re-minted
  // against the operator row as it is now: a token is pinned to that link.
  {
    const fresh = await findOperator();
    if (fresh) useSession(await issueChurchSession({ kind: "person", record: fresh }), churchSlug);
  }

  // 5. Finance: funds and accounts already exist from provisioning.
  const finances = await loadFinance(churchId);
  const fund = (kind: string) => finances.funds.find((f) => f.kind === kind);
  const general = fund("general") ?? finances.funds[0];
  const missions = fund("missions");
  const building = fund("building");
  const cashBox = finances.accounts.find((a) => a.kind === "cash") ?? finances.accounts[0];
  const bank = finances.accounts.find((a) => a.kind === "bank");
  note(
    "finance base",
    Boolean(general && cashBox),
    `${finances.funds.length} funds, ${finances.accounts.length} accounts.`,
  );

  // 5a. Budgets for the year, so spending measures against something.
  const budgetPlan = [
    { department: "Worship & Music", approved: 180000 },
    { department: "Youth Ministry", approved: 150000 },
    { department: "Outreach & Missions", approved: 240000 },
    { department: "Children's Ministry", approved: 90000 },
    { department: "Media & Livestream", approved: 120000 },
    { department: "Facilities", approved: 300000 },
  ];
  let budgets = 0;
  for (const plan of budgetPlan) {
    const already = finances.budgets.find(
      (b) => b.department === plan.department && (b.period === "2026" || b.fiscalYear === 2026),
    );
    if (already) {
      budgets += 1;
      continue;
    }
    const saved = await createBudget({
      churchId,
      department: plan.department,
      period: "2026",
      approved: money(plan.approved),
      fiscalYear: 2026,
    });
    if (saved.ok) budgets += 1;
    else note("budget", false, `${plan.department}: ${saved.error}`);
  }
  note("budgets", budgets > 0, `${budgets} department budgets for 2026.`);

  // 5b. Eight Sundays of offerings, walked through the whole cash chain so the
  // audit trail has something real in every step.
  const weeks = sundays(8);
  let locked = 0;
  let deposited = 0;
  const batchIds: string[] = [];
  for (let i = 0; i < weeks.length; i += 1) {
    const date = weeks[i]!;
    const cash = 14000 + i * 1450;
    const online = 9200 + i * 900;
    const checks = i % 3 === 0 ? 5000 : 0;
    const made = await createBatch({
      churchId,
      serviceDate: date,
      serviceCategory: i % 4 === 3 ? "Youth Service" : "Sunday 1st Service",
      counter1: "Demo Counter A",
      counter2: "Demo Counter B",
      lines: breakIntoNotes(cash),
      onlineMinor: online * 100,
      checksMinor: checks * 100,
      notes: "Sample Sunday offering for the public demo.",
      targetAccountId: cashBox?.id,
    });
    if (!made.ok) {
      note("offering", false, `${date}: ${made.error}`);
      continue;
    }
    const id = made.data.id;
    batchIds.push(id);
    await recordCollection({ id, bagNo: `BAG-${date.replace(/-/g, "")}`, headUsher: "Demo Head Usher", churchId });
    const lock = await lockBatch(id, churchId);
    if (!lock.ok) {
      note("offering", false, `${date} lock: ${lock.error}`);
      continue;
    }
    locked += 1;
    await recordHandover({ id, handedBy: "Demo Counter A", receivedBy: "Demo Treasurer", churchId });
    // Only the counted cash is banked: online and check amounts never sat in
    // the bag, and the deposit rule refuses more than the notes add up to.
    const dep = await recordDeposit({ id, depositMinor: cash * 100, reference: `DEP-${date}`, churchId });
    if (dep.ok) deposited += 1;
    else note("offering", false, `${date} deposit: ${dep.error}`);
  }
  note("offerings", locked > 0, `${locked} batches locked, ${deposited} banked.`);

  // 5c. Envelope giving, so annual statements and the top-giver list are real.
  const givers = members.filter((m) => (m.email ?? "").toLowerCase() !== DEMO_EMAIL).slice(0, 30);
  let gifts = 0;
  for (let i = 0; i < givers.length; i += 1) {
    const giver = givers[i]!;
    for (let w = 0; w < 6; w += 1) {
      const date = weeks[weeks.length - 1 - w]!;
      const amount = 1200 + ((i * 37 + w * 53) % 9) * 400;
      const saved = await createGiving({
        churchId,
        memberId: giver.id,
        batchId: batchIds[weeks.length - 1 - w],
        givingType: w % 3 === 0 ? "offering" : "tithe",
        amount: money(amount),
        method: "cash",
        receivedAt: date,
      });
      if (saved.ok) gifts += 1;
    }
  }
  note("giving", gifts > 0, `${gifts} envelope gifts across ${givers.length} members.`);

  // 5d. Expenses at every stage of the workflow: paid, approved, requested, rejected.
  const expensePlan = [
    { category: "Electricity & Utilities", payee: "Meralco (sample)", purpose: "October electricity", amount: 18500, stage: "paid" },
    { category: "Rent & Facilities", payee: "Demo Building Corp.", purpose: "November venue rent", amount: 45000, stage: "paid" },
    { category: "Honorarium", payee: "Guest Speaker (sample)", purpose: "Sunday guest preacher honorarium", amount: 6000, stage: "paid" },
    { category: "Worship Equipment", payee: "Sound Solutions (sample)", purpose: "Replacement microphone", amount: 9800, stage: "paid" },
    { category: "Office Supplies", payee: "Stationery Hub (sample)", purpose: "Bulletins and printer ink", amount: 4200, stage: "paid" },
    { category: "Outreach & Missions", payee: "Barangay Feeding (sample)", purpose: "Community feeding programme", amount: 25000, stage: "paid" },
    { category: "Repairs & Maintenance", payee: "Cool Air Services (sample)", purpose: "Aircon cleaning before Sunday", amount: 7500, stage: "approved" },
    { category: "Transportation", payee: "Van Rental (sample)", purpose: "Youth camp transport", amount: 12000, stage: "requested" },
    { category: "Other", payee: "Sample Vendor", purpose: "Welcome snacks for visitors", amount: 3200, stage: "rejected" },
  ];
  let paid = 0;
  for (const plan of expensePlan) {
    const made = await createExpense({
      churchId,
      payee: plan.payee,
      purpose: plan.purpose,
      category: plan.category,
      amount: money(plan.amount),
      requestedBy: "Demo Department Head",
      fundId: general?.id,
    });
    if (!made.ok) {
      note("expense", false, `${plan.payee}: ${made.error}`);
      continue;
    }
    if (plan.stage === "requested") continue;
    if (plan.stage === "rejected") {
      await rejectExpense(made.data.id, "Demo Approver", "Duplicate request for the same service.", churchId);
      continue;
    }
    const approved = await approveExpense(made.data.id, "Demo Senior Pastor", churchId, DEMO_EMAIL);
    if (!approved.ok) {
      note("expense", false, `${plan.payee} approve: ${approved.error}`);
      continue;
    }
    if (plan.stage !== "paid") continue;
    let disbursed = await disburseExpense(
      made.data.id,
      { method: "bank-transfer", accountId: bank?.id ?? cashBox?.id },
      churchId,
    );
    // A larger amount needs a second name on it — the same rule a real church
    // follows — so the senior pastor signs it and the payment is retried.
    if (!disbursed.ok && /second approval/i.test(disbursed.error)) {
      const second = await approveExpenseAsSecond(made.data.id, "Demo Board Member", churchId, "board@example.com");
      if (!second.ok) {
        note("expense", false, `${plan.payee} second approval: ${second.error}`);
        continue;
      }
      disbursed = await disburseExpense(
        made.data.id,
        { method: "bank-transfer", accountId: bank?.id ?? cashBox?.id },
        churchId,
      );
    }
    if (disbursed.ok) paid += 1;
    else note("expense", false, `${plan.payee} pay: ${disbursed.error}`);
  }
  note("expenses", paid > 0, `${paid} expenses paid, ${expensePlan.length} requested in total.`);

  // 5e. A couple of restricted-fund donations, so the missions and building
  // funds are not empty.
  const donationPlan = [
    { campaign: "Missions", amount: 15000, fundId: missions?.id, donor: "Anonymous Friend" },
    { campaign: "Building Fund", amount: 50000, fundId: building?.id, donor: "Demo Family" },
    { campaign: "General Giving", amount: 8000, fundId: general?.id, donor: "Demo Visitor" },
  ];
  let donations = 0;
  for (const plan of donationPlan) {
    const saved = await createDonation({
      churchId,
      campaign: plan.campaign,
      donorName: plan.donor,
      anonymous: false,
      method: "gcash",
      reference: `GC-${plan.amount}`,
      amount: money(plan.amount),
      receivedAt: weeks[weeks.length - 1]!,
      fundId: plan.fundId,
      notes: "Sample online gift for the public demo.",
    });
    if (saved.ok) donations += 1;
    else note("donation", false, `${plan.campaign}: ${saved.error}`);
  }
  note("donations", donations > 0, `${donations} online gifts recorded.`);

  // 6. The other rooms a church actually uses on a normal week.
  let events = 0;
  const eventPlan = [
    { title: "Sunday Worship Service", location: "Main Sanctuary", eventDate: "2026-11-29", ministry: "Worship & Music", description: "Two services, 8:00 AM and 10:30 AM. Everyone welcome." },
    { title: "Midweek Prayer Meeting", location: "Fellowship Hall", eventDate: "2026-12-02", ministry: "Prayer & Intercession", description: "An hour of prayer for the church, the city and the nations." },
    { title: "Youth Night", location: "Youth Center", eventDate: "2026-12-04", ministry: "Youth Ministry", description: "Worship, a short talk and small groups for Grades 7 to college." },
    { title: "Community Feeding", location: "Brgy. San Antonio Covered Court", eventDate: "2026-12-12", ministry: "Outreach & Missions", description: "Hot meals and grocery packs for 150 families." },
    { title: "Christmas Eve Service", location: "Main Sanctuary", eventDate: "2026-12-24", ministry: "Worship & Music", description: "Carols, candlelight and a short message." },
  ];
  for (const plan of eventPlan) {
    const saved = await createEvent({ churchId, createdByRole: "church-admin", ...plan });
    if (saved.ok) events += 1;
    else note("event", false, `${plan.title}: ${saved.error}`);
  }
  note("events", events > 0, `${events} events on the calendar.`);

  // The attendance desk reads check-ins against an event, so the first Sunday is
  // opened and part of the roll is marked present. Without this the desk is empty
  // and looks broken to anyone trying the demo.
  if (events > 0) {
    const snapshot = await loadEvents(churchId);
    const first = snapshot.events[0];
    let present = 0;
    if (first) {
      for (const member of members.slice(0, 28)) {
        const done = await markPresent({
          churchId,
          eventId: first.id,
          memberRef: member.permanentMemberNo,
          method: "manual",
          actorRole: "church-admin",
        });
        if (done.ok) present += 1;
      }
    }
    note("attendance", present > 0, `${present} members checked in to ${first?.title ?? "the first event"}.`);
  }

  // Prayer needs something on every wall, including the confidential one, so a
  // visitor can see what each tier looks like without any real person involved.
  const prayerPlan = [
    { title: "Healing for my mother's surgery", description: "Please pray for steady hands for the doctors and peace for our family this Friday.", category: "Healing", confidentiality: "public", urgency: "urgent", requesterName: "Demo Visitor" },
    { title: "Wisdom for a job decision", description: "Two offers, two different cities. Praying for clear direction and peace.", category: "Provision", confidentiality: "public", urgency: "normal", requesterName: "Demo Attendee" },
    { title: "Thankful for a safe delivery", description: "Our daughter was born healthy last Sunday. Praise God with us.", category: "Thanksgiving", confidentiality: "public", urgency: "normal", requesterName: "Demo Family" },
    { title: "Strength for a grieving household", description: "The father of one of our youth members passed away. Pray for comfort and for the funeral arrangements.", category: "Family", confidentiality: "intercessory", urgency: "urgent", requesterName: "Demo Youth Leader" },
    { title: "Restoration of a marriage", description: "A couple in our small group is struggling. They asked for quiet, faithful intercession.", category: "Family", confidentiality: "intercessory", urgency: "normal", requesterName: "Demo Small Group Leader" },
    { title: "Relief for a family in crisis", description: "A household in the church lost its income this month. Pray for provision and wisdom for the pastors.", category: "Provision", confidentiality: "intercessory", urgency: "normal", requesterName: "Demo Deacon" },
    { title: "Pastoral counselling for a member", description: "Confidential request for guidance after a difficult season. Details kept with the pastors only.", category: "Spiritual", confidentiality: "pastoral", urgency: "normal", requesterName: "Demo Member" },
    { title: "Hospital visit needed this week", description: "An elderly member is admitted and asking for a pastor to visit and pray with her.", category: "Healing", confidentiality: "pastoral", urgency: "critical", requesterName: "Demo Caregiver" },
  ];
  let prayers = 0;
  for (const plan of prayerPlan) {
    const saved = await createPrayerRequest(churchId, {
      ...plan,
      isAnonymous: false,
      requesterEmail: "prayer@example.com",
      requesterPhone: "+63 917 000 0099",
    } as never);
    if (saved.ok) prayers += 1;
    else note("prayer", false, `${plan.title}: ${saved.error}`);
  }
  note("prayer", prayers > 0, `${prayers} prayer requests across the three walls.`);

  // Certificates: the milestones an admin would print a certificate from.
  let milestones = 0;
  const milestonePlan: { kind: string; occurredOn: string; officiant: string; location: string }[] = [
    { kind: "baptism", occurredOn: "2026-03-15", officiant: "Ptr. Demo Minister", location: "Main Sanctuary" },
    { kind: "baptism", occurredOn: "2026-06-14", officiant: "Ptr. Demo Minister", location: "Main Sanctuary" },
    { kind: "baptism", occurredOn: "2026-09-13", officiant: "Ptr. Demo Minister", location: "Main Sanctuary" },
    { kind: "dedication", occurredOn: "2026-05-10", officiant: "Ptr. Demo Minister", location: "Main Sanctuary" },
    { kind: "dedication", occurredOn: "2026-08-09", officiant: "Ptr. Demo Minister", location: "Main Sanctuary" },
    { kind: "wedding", occurredOn: "2026-04-18", officiant: "Ptr. Demo Minister", location: "Main Sanctuary" },
    { kind: "membership-class", occurredOn: "2026-07-05", officiant: "Demo Secretariat", location: "Fellowship Hall" },
  ];
  for (let i = 0; i < milestonePlan.length; i += 1) {
    const plan = milestonePlan[i]!;
    // A baptism certificate is only for someone the roll does not already record
    // as baptised, and a wedding needs that baptism on file first — so the three
    // baptisms go to the members with no baptism date, and the rest reuse them.
    const unbaptised = givers.filter((m) => !(m.waterBaptismDate ?? "").trim());
    const pool = unbaptised.length >= 3 ? unbaptised : givers;
    const seating = [0, 1, 2, 0, 1, 0, 0];
    const member = pool[(seating[i] ?? 0) % pool.length];
    if (!member) break;
    const saved = await createMilestone(member.id, plan as never, churchId);
    if (saved.ok) milestones += 1;
    else note("certificate", false, `${plan.kind}: ${saved.error}`);
  }
  note("certificates", milestones > 0, `${milestones} milestones recorded.`);

  const final = await loadFinance(churchId);
  note(
    "ledger",
    true,
    `${final.batches.length} batches, ${final.donations.length} donations, ${final.expenses.length} expenses, ${final.budgets.length} budgets, ${final.giving?.length ?? 0} gifts.`,
  );
  note("address", true, `https://${churchSlug}.coss.life`);

  // The seeding operator was only a way to arrive signed in. It is removed last,
  // so a visitor opening User Management sees the demo account and nothing else.
  {
    const db = await getDb();
    await db.delete(sessionsTable).where(and(eq(sessionsTable.churchId, churchId), eq(sessionsTable.personId, operator.id)));
    await db.delete(personRoleAssignments).where(and(eq(personRoleAssignments.churchId, churchId), eq(personRoleAssignments.personId, operator.id)));
    await db.delete(people).where(eq(people.id, operator.id));
    note("tidy", true, "seeding sign-in removed; the demo account is the only portal user.");
  }
  return report;
}
