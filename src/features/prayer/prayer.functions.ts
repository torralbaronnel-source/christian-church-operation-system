import { apiRequest } from "@/lib/api-client";
import type { PrayerRecord, PrayerResult, PrayerSubmission } from "./prayer.server";
import type { PrayerTab } from "./prayer-directory";

// Client-callable functions for Prayer Requests, travelling to `ccos-api`.
//
// None of these decide anything: the church still comes from the session, the
// wall a request lives on is read from the database, and the guest calls take a
// church address rather than an id, so a browser cannot name a tenant.

type ChurchRef = { churchId?: string | null | undefined };

export const listPrayerTabFn = (input: { data: ChurchRef & { tab: PrayerTab } }) =>
  apiRequest<PrayerResult<PrayerRecord[]>>("/api/prayer/list", {
    method: "POST",
    body: input.data,
  });

export const submitPrayerRequestFn = (input: {
  data: ChurchRef & PrayerSubmission & { requesterName?: string | undefined };
}) =>
  apiRequest<PrayerResult<PrayerRecord>>("/api/prayer/submit", {
    method: "POST",
    body: input.data,
  });

export const prayForRequestFn = (input: { data: ChurchRef & { id: string } }) =>
  apiRequest<PrayerResult<{ prayerCount: number; alreadyPrayed: boolean }>>("/api/prayer/pray", {
    method: "POST",
    body: input.data,
  });

export const recordPraiseReportFn = (input: { data: ChurchRef & { id: string; praiseReport: string } }) =>
  apiRequest<PrayerResult<PrayerRecord>>("/api/prayer/praise", {
    method: "POST",
    body: input.data,
  });

export const setPrayerApprovalFn = (input: { data: ChurchRef & { id: string; approved: boolean } }) =>
  apiRequest<PrayerResult<PrayerRecord>>("/api/prayer/approve", {
    method: "POST",
    body: input.data,
  });

export const savePrayerPastoralNoteFn = (input: {
  data: ChurchRef & { id: string; notes: string; assignedPastorId?: string | null | undefined };
}) =>
  apiRequest<PrayerResult<PrayerRecord>>("/api/prayer/pastoral-note", {
    method: "POST",
    body: input.data,
  });

export const prayerSheetFn = (input?: { data?: ChurchRef }) =>
  apiRequest<PrayerResult<{ churchName: string; text: string }>>("/api/prayer/sheet", {
    method: "POST",
    body: input?.data ?? {},
  });

// --- The church's own website: no account, so the address is named, not an id. ---

export const publicSubmitPrayerFn = (input: {
  data: PrayerSubmission & { slug: string; requesterName: string };
}) =>
  apiRequest<PrayerResult<{ id: string; quarantined: boolean; note?: string }>>(
    `/api/public/churches/${encodeURIComponent(input.data.slug)}/prayer-requests`,
    { method: "POST", body: input.data },
  );

export const publicPrayerWallFn = (input: { data: { slug: string } }) =>
  apiRequest<PrayerResult<PrayerRecord[]>>(
    `/api/public/churches/${encodeURIComponent(input.data.slug)}/prayer-wall`,
    { method: "POST", body: {} },
  );

export const publicPrayFn = (input: { data: { slug: string; id: string } }) =>
  apiRequest<PrayerResult<{ prayerCount: number; alreadyPrayed: boolean }>>(
    `/api/public/churches/${encodeURIComponent(input.data.slug)}/pray`,
    { method: "POST", body: { id: input.data.id } },
  );
