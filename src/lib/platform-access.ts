import { z } from 'zod';
export const platformRoles = ['owner', 'admin', 'moderator'] as const;
export type PlatformRole = typeof platformRoles[number];
export type PlatformStaff = { id: string; email: string; fullName: string; platformRole: PlatformRole };
export const platformRoleLabels: Record<PlatformRole, string> = { owner: 'Platform Owner', admin: 'Platform Admin', moderator: 'Platform Moderator' };
export const staffLoginSchema = z.object({ email: z.string().trim().email().max(254).transform(v => v.toLowerCase()), password: z.string().min(1).max(1024) });
export function canPlatform(role: string, action: 'read' | 'write' | 'delete' | 'manage-staff') {
  if (role === 'owner') return true;
  if (role === 'admin') return action === 'read' || action === 'write';
  return role === 'moderator' && action === 'read';
}
