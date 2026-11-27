import { apiRequest } from "@/lib/api-client";
import type { ChurchRecord, ChurchStatus } from "./church-directory";
import type { ChurchResult } from "./churches.server";
import type { DomainReport } from "./church-domains.server";

// Client-callable functions for the `/dev` console, travelling to `ccos-api`.
//
// Same names and shapes as before, so the console screens needed no edit. Every
// one of these is refused without a platform staff session, which is a cookie
// separate from a church sign-in.

type ChurchRef = { churchId?: string | null | undefined };

export const listChurchesFn = (input?: { data?: Record<string, never> }) =>
  apiRequest<ChurchRecord[]>("/api/platform/churches/list", { method: "POST", body: {} });

export const createChurchFn = (input: {
  data: {
    name: string;
    slug: string;
    legalName?: string | undefined;
    country?: string | undefined;
    enabledModules?: string[] | undefined;
    admin?: { fullName: string; email: string; title?: string | undefined } | undefined;
  };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/create", { method: "POST", body: input.data });

export const updateChurchFn = (input: {
  data: {
    id: string;
    changes: {
      name?: string | undefined;
      customDomain?: string | null | undefined;
      faviconUrl?: string | null | undefined;
      logoUrl?: string | null | undefined;
      primaryColor?: string | undefined;
      accentColor?: string | undefined;
      enabledModules?: string[] | undefined;
      welcomeMessage?: string | null | undefined;
      serviceTimes?: { label: string; time: string }[] | undefined;
      campusAddress?: string | null | undefined;
      contactPhone?: string | null | undefined;
      givingUrl?: string | null | undefined;
      status?: ChurchStatus | undefined;
    };
  };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/update", { method: "POST", body: input.data });

export const inviteChurchAdminFn = (input: {
  data: {
    churchId: string;
    admin: { fullName: string; email: string; title?: string | undefined };
  };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/invite-admin", {
    method: "POST",
    body: input.data,
  });

/** Edit one admin: name, email, number, seat, status and photo, in one call. */
export const updateTenantAdminFn = (input: {
  data: {
    churchId: string;
    adminId: string;
    fullName: string;
    email: string;
    phone?: string | null | undefined;
    title: string;
    status: "invited" | "pending" | "active" | "revoked";
    avatarUrl?: string | null | undefined;
  };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/update-admin", {
    method: "POST",
    body: input.data,
  });

/** Set an admin's password directly through WorkOS — no invitation email. */
export const setTenantAdminPasswordFn = (input: {
  data: { churchId: string; adminId: string; password: string };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/set-admin-password", {
    method: "POST",
    body: input.data,
  });

/** Reconcile a church's admins onto its member roll. */
export const syncAdminMembersFn = (input: { data: { churchId: string } }) =>
  apiRequest<ChurchResult>("/api/platform/churches/sync-admin-members", {
    method: "POST",
    body: input.data,
  });

/** Remove one admin seat; their login and other churches are untouched. */
export const removeTenantAdminFn = (input: { data: { churchId: string; adminId: string } }) =>
  apiRequest<ChurchResult>("/api/platform/churches/remove-admin", {
    method: "POST",
    body: input.data,
  });

/**
 * Lock or unlock one church seat.
 *
 * The login is platform-wide, so this shuts one door: the same password still
 * opens every other church that person runs.
 */
export const lockTenantAdminFn = (input: {
  data: { churchId: string; adminId: string; locked: boolean };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/lock-admin", {
    method: "POST",
    body: input.data,
  });

/** Generate a password, set it in WorkOS and email it in one press. */
export const resetTenantAdminPasswordFn = (input: {
  data: { churchId: string; adminId: string };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/reset-admin-password", {
    method: "POST",
    body: input.data,
  });

/** Point one admin seat at the login that is kept, so one password opens all. */
export const linkTenantAdminIdentityFn = (input: {
  data: { churchId: string; adminId: string; workosUserId: string };
}) =>
  apiRequest<ChurchResult>("/api/platform/churches/link-admin-identity", {
    method: "POST",
    body: input.data,
  });

export const checkChurchDomainFn = (input: { data: { id: string } }) =>
  apiRequest<ChurchResult>("/api/platform/churches/check-domain", {
    method: "POST",
    body: input.data,
  });

export const uploadBrandImageFn = (input: {
  data: { fileName: string; contentType: string; dataBase64: string; kind: "logo" | "favicon" };
}) =>
  apiRequest<{ url: string; key: string }>("/api/platform/churches/upload-brand", {
    method: "POST",
    body: input.data,
  });

export const domainReportFn = (input: { data: { id: string } } & ChurchRef) =>
  apiRequest<DomainReport | null>("/api/platform/churches/domain-report", {
    method: "POST",
    body: input.data,
  });

export type { ChurchStatus };
