import { queryOptions, keepPreviousData } from "@tanstack/react-query";

export type MemberStatus = "Active" | "Pending" | "Inactive" | "Transferred";

export interface Member {
  id: string;
  name: string;
  email: string;
  phone: string;
  church: string;
  district: string;
  region: string;
  team: string;
  status: MemberStatus;
  joined: string;
}

const first = ["Maria", "Jose", "Ana", "Juan", "Grace", "Mark", "Joy", "Paolo", "Faith", "Daniel", "Hope", "Miguel", "Ruth", "Samuel", "Leah", "Carlo"];
const last = ["Santos", "Reyes", "Cruz", "Bautista", "Garcia", "Mendoza", "Torres", "Ramos", "Flores", "Aquino", "Villanueva", "Castillo"];
const churches = [
  ["Grace Fellowship", "North District", "Luzon"],
  ["Living Waters", "North District", "Luzon"],
  ["Cornerstone", "Central District", "Visayas"],
  ["New Hope", "Central District", "Visayas"],
  ["Bethel Chapel", "South District", "Mindanao"],
] as const;
const teams = ["Worship", "Youth Batch 2024", "Ushering", "Media", "Youth Batch 2025", "Outreach"];
const statuses: MemberStatus[] = ["Active", "Active", "Active", "Pending", "Inactive", "Transferred"];

// Sample data only — replaced by the real member directory once the backend is connected.
const ALL: Member[] = Array.from({ length: 487 }, (_, i) => {
  const f = first[(i * 7) % first.length]!;
  const l = last[(i * 5) % last.length]!;
  const c = churches[i % churches.length]!;
  return {
    id: `M-${String(1000 + i)}`,
    name: `${f} ${l}`,
    email: `${f}.${l}${i}@example.com`.toLowerCase(),
    phone: `+63 9${String(100000000 + i * 7919).slice(0, 9)}`,
    church: c[0],
    district: c[1],
    region: c[2],
    team: teams[(i * 3) % teams.length]!,
    status: statuses[(i * 11) % statuses.length]!,
    joined: new Date(2019, i % 12, (i % 27) + 1).toISOString().slice(0, 10),
  };
});

export const PAGE_SIZE = 25;

export interface MemberPage {
  rows: Member[];
  total: number;
  page: number;
  pageCount: number;
}

export async function fetchMembers(p: { page: number; q: string; status: string }): Promise<MemberPage> {
  await new Promise((r) => setTimeout(r, 150));
  const q = p.q.trim().toLowerCase();
  const filtered = ALL.filter(
    (m) =>
      (!p.status || m.status === p.status) &&
      (!q || m.name.toLowerCase().includes(q) || m.email.includes(q) || m.church.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(Math.max(1, p.page), pageCount);
  return { rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), total: filtered.length, page, pageCount };
}

export const membersQuery = (p: { page: number; q: string; status: string }) =>
  queryOptions({
    queryKey: ["members", p],
    queryFn: () => fetchMembers(p),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const statsQuery = () =>
  queryOptions({
    queryKey: ["member-stats"],
    staleTime: 60_000,
    queryFn: async () => {
      const by = (s: MemberStatus) => ALL.filter((m) => m.status === s).length;
      return { total: ALL.length, active: by("Active"), pending: by("Pending"), churches: churches.length };
    },
  });
