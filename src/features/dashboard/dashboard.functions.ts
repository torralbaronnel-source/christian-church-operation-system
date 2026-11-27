import { apiRequest } from "@/lib/api-client";
import type { DashboardSnapshot } from "./dashboard.server";

/** The dashboard's single read. One call, so the first screen loads once. */
export const dashboardSnapshotFn = (input: { data: { churchId?: string | undefined } }) =>
  apiRequest<DashboardSnapshot>("/api/dashboard/snapshot", {
    method: "POST",
    body: input.data ?? {},
  });
