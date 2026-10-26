import { queryOptions } from "@tanstack/react-query";

export type EventType = "Service" | "Youth" | "Outreach" | "Training" | "Conference";

export interface ChurchEvent {
  id: string;
  title: string;
  type: EventType;
  date: string;
  time: string;
  church: string;
  capacity: number;
  registered: number;
}

const types: EventType[] = ["Service", "Youth", "Outreach", "Training", "Conference"];
const titles: Record<EventType, string[]> = {
  Service: ["Sunday Worship", "Midweek Prayer"],
  Youth: ["Youth Night", "Youth Camp Briefing"],
  Outreach: ["Community Feeding", "Hospital Visit"],
  Training: ["Leaders Training", "Ushering Workshop"],
  Conference: ["Regional Conference", "Pastors Summit"],
};
const churches = ["Grace Fellowship", "Living Waters", "Cornerstone", "New Hope", "Bethel Chapel"];

// Sample data only — replaced once the backend is connected.
const ALL: ChurchEvent[] = Array.from({ length: 24 }, (_, i) => {
  const t = types[(i * 3) % types.length]!;
  const d = new Date(2026, 9, 20 + i);
  const capacity = 50 + ((i * 37) % 250);
  return {
    id: `E-${200 + i}`,
    title: titles[t][i % 2]!,
    type: t,
    date: d.toISOString().slice(0, 10),
    time: ["08:00", "10:00", "15:00", "18:30"][i % 4]!,
    church: churches[i % churches.length]!,
    capacity,
    registered: Math.round(capacity * (0.3 + ((i * 13) % 70) / 100)),
  };
});

export const EVENT_TYPES = types;

export const eventsQuery = (p: { type: string }) =>
  queryOptions({
    queryKey: ["events", p],
    staleTime: 60_000,
    queryFn: async () => {
      await new Promise((r) => setTimeout(r, 100));
      return ALL.filter((e) => !p.type || e.type === p.type);
    },
  });

export const eventQuery = (id: string) =>
  queryOptions({
    queryKey: ["event", id],
    staleTime: 60_000,
    queryFn: async () => ALL.find((e) => e.id === id) ?? ALL[0]!,
  });

export const ALL_EVENTS = ALL;
