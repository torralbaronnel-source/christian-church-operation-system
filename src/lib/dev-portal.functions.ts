import { createServerFn } from '@tanstack/react-start';
import { getCookie } from '@tanstack/react-start/server';
import { devCookieName, getDevStaff } from './dev-access.server';
import type { PlatformStaff } from './platform-access';
export type DevAccessState = { enforced: boolean; authenticated: boolean; staff: PlatformStaff | null };
export const getDevAccess = createServerFn({ method: 'GET' }).handler(async (): Promise<DevAccessState> => {
  const staff = await getDevStaff(getCookie(devCookieName));
  return { enforced: true, authenticated: Boolean(staff), staff };
});
