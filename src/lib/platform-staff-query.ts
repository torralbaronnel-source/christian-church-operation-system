import { queryOptions } from '@tanstack/react-query';
import { apiUrl } from './api-base';
import type { PlatformStaff } from './platform-access';
export function platformStaffQuery() {
  return queryOptions({ queryKey: ['platform', 'staff'], queryFn: async (): Promise<PlatformStaff[]> => {
    const response = await fetch(apiUrl('/api/platform-auth/staff'), { credentials: 'include' });
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw new Error('Could not load platform staff.');
    return await response.json() as PlatformStaff[];
  } });
}
