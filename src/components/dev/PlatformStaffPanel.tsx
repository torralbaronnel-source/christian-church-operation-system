import { useQuery, useQueryClient } from '@tanstack/react-query';
import { platformStaffQuery } from '@/lib/platform-staff-query';
import { apiUrl } from '@/lib/api-base';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { platformRoles, platformRoleLabels, type PlatformRole } from '@/lib/platform-access';
export function PlatformStaffPanel() {
  const queryClient = useQueryClient();
  const { data: staff = [], error: loadError } = useQuery(platformStaffQuery());
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PlatformRole>('moderator');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  async function save(email: string, platformRole: PlatformRole) {
    setBusy(true); setNotice('');
    try {
      const response = await fetch(apiUrl('/api/platform-auth/staff'), { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, platformRole }) });
      if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Staff access is temporarily unavailable.');
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not save staff access.');
      await queryClient.invalidateQueries({ queryKey: platformStaffQuery().queryKey }); setEmail(''); setNotice('Staff access saved.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save staff access.'); }
    finally { setBusy(false); }
  }
  return <section className="mt-6 border-t border-border pt-6">
    <h2 className="text-sm font-semibold">Platform staff</h2>
    <div className="mt-3 divide-y divide-border">{staff.map(person => <div key={person.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="text-sm font-medium">{person.fullName}</p><p className="break-all text-xs text-muted-foreground">{person.email}</p></div><select aria-label={`Role for ${person.fullName}`} value={person.platformRole} disabled={busy} onChange={event => void save(person.email, event.target.value as PlatformRole)} className="h-9 rounded-md border border-input bg-background px-2 text-xs">{platformRoles.map(role => <option key={role} value={role}>{platformRoleLabels[role]}</option>)}</select></div>)}</div>
    <form className="mt-4 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); void save(email, role); }}>
      <div className="min-w-0 flex-1 space-y-1"><label htmlFor="new-staff-email" className="text-xs">Staff email</label><Input id="new-staff-email" type="email" value={email} onChange={event => setEmail(event.target.value)} required /></div>
      <select aria-label="New staff role" value={role} onChange={event => setRole(event.target.value as PlatformRole)} className="h-10 rounded-md border border-input bg-background px-2 text-xs">{platformRoles.map(role => <option key={role} value={role}>{platformRoleLabels[role]}</option>)}</select>
      <Button type="submit" disabled={busy || !email}>{busy ? 'Saving…' : 'Grant access'}</Button>
    </form>
    {loadError && <p role="alert" className="mt-3 text-xs text-destructive">{loadError.message}</p>}
    {notice && <p role="status" className="mt-3 text-xs text-muted-foreground">{notice}</p>}
  </section>;
}
