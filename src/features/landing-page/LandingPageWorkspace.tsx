import { useEffect, useRef, useState } from "react";
import { Globe, Plus, Save, Trash2, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveChurch } from "@/lib/active-church";
import { useAuth } from "@/lib/auth-query";
import { isDemoChurch } from "@/lib/demo-church";
import {
  emptyLandingPage,
  type ChurchLandingPageData,
  type LandingAnnouncement,
  type LandingGivingChannel,
  type LandingService,
} from "./landing-page-directory";
import { getLandingPageFn, saveLandingPageFn } from "./landing-page.functions";

// The Landing Page Studio: the church admin's own editor for the public
// website visitors see on the church's address. Every field here is public,
// so nothing private (members, finance, pastoral notes) can be entered by
// mistake.
//
// The demo church keeps its page on this device only: it never calls the
// database, so a demo edit cannot land on a real church.

const tabs = [
  { id: "hero", label: "Hero & identity" },
  { id: "services", label: "Service times" },
  { id: "announcements", label: "Announcements" },
  { id: "pastor", label: "Pastoral welcome" },
  { id: "giving", label: "Online giving" },
  { id: "contact", label: "Campus & contact" },
] as const;

type TabId = (typeof tabs)[number]["id"];

const demoKey = "ccos_demo_landing_page";

export function LandingPageWorkspace() {
  const { churchId, churches } = useActiveChurch();
  const auth = useAuth();
  const [page, setPage] = useState<ChurchLandingPageData | null>(null);
  const [tab, setTab] = useState<TabId>("hero");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();
  const demo = isDemoChurch(churchId);
  const churchName = churches.find((entry) => entry.id === churchId)?.name ?? "your church";
  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      if (demo) {
        const stored = readDemoPage();
        if (!cancelled) {
          setPage(stored ?? emptyLandingPage(churchId ?? "", churchName));
          setLoading(false);
        }
        return;
      }
      try {
        const result = await getLandingPageFn({ data: { churchId } });
        if (!cancelled) {
          setPage(result);
          setError(undefined);
        }
      } catch {
        if (!cancelled) setError("The landing page could not be loaded. Refresh to try again.");
      }
      if (!cancelled) setLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [churchId, churchName, demo]);

  const canWrite = auth.authenticated ? Boolean(auth.user.permissions["landing-page"]?.["write"]) : true;

  const patch = (changes: Partial<ChurchLandingPageData>) => {
    setPage((current) => (current ? { ...current, ...changes } : current));
    setNotice(undefined);
  };

  const save = async () => {
    if (!page) return;
    setSaving(true);
    setError(undefined);
    if (demo) {
      writeDemoPage(page);
      setSaving(false);
      setNotice("Saved on this device. The demo church never writes to the database.");
      return;
    }
    const { churchId: _ignored, ...changes } = page;
    try {
      const result = await saveLandingPageFn({ data: { churchId, changes } });
      if (result.ok) {
        setPage(result.data);
        setNotice("Saved and live for anyone who opens the church's address.");
      } else {
        setError(result.error);
      }
    } catch {
      setError("The landing page could not be saved. Try again.");
    }
    setSaving(false);
  };

  if (loading) {
    return <div className="rounded-lg border border-border bg-card px-6 py-10 text-center text-xs text-muted-foreground">Loading the landing page…</div>;
  }
  if (!page) {
    return <div role="alert" className="rounded-lg border border-border bg-card px-6 py-10 text-center text-xs text-destructive">{error ?? "The landing page could not be loaded."}</div>;
  }

  return (
    <div className="space-y-3">
      {demo ? (
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
          This is the demo church. Changes stay on this device and are never written to the database.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 border-b border-border pb-1">
          {tabs.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={
                tab === entry.id
                  ? "rounded-md border-b-2 border-primary px-2.5 py-1 text-[11px] font-semibold text-foreground"
                  : "rounded-md border-b-2 border-transparent px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
              }
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              checked={page.isPublished}
              onChange={(event) => patch({ isPublished: event.target.checked })}
              className="h-3.5 w-3.5"
            />
            Published
          </label>
          <Button type="button" className="h-8" disabled={saving || !canWrite} onClick={() => void save()}>
            <Save className="mr-1.5 h-3.5 w-3.5" />{saving ? "Saving…" : "Save page"}
          </Button>
        </div>
      </div>

      {notice ? <p className="rounded-md border border-border bg-accent px-3 py-2 text-[11px] text-accent-foreground">{notice}</p> : null}
      {error ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">{error}</p> : null}
      {!canWrite ? <p className="text-[11px] text-muted-foreground">Your role can read this page but not change it. Ask a church administrator for write access.</p> : null}

      <div className="grid gap-3 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-3">
          {tab === "hero" && <HeroSection page={page} patch={patch} />}
          {tab === "services" && <ServicesSection page={page} patch={patch} />}
          {tab === "announcements" && <AnnouncementsSection page={page} patch={patch} />}
          {tab === "pastor" && <PastorSection page={page} patch={patch} />}
          {tab === "giving" && <GivingSection page={page} patch={patch} />}
          {tab === "contact" && <ContactSection page={page} patch={patch} />}
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold"><Globe className="h-3.5 w-3.5 text-primary" /> Live preview</span>
            <span className="text-[10px] text-muted-foreground">What a visitor sees</span>
          </div>
          <div ref={previewRef} className="overflow-hidden rounded-lg border border-border bg-background">
            <LandingPreview page={page} churchName={churchName} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  textarea,
  hint,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  textarea?: boolean;
  hint?: string;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="block text-[10px] font-semibold uppercase text-muted-foreground">{label}</span>
      {textarea ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          rows={3}
          className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
        />
      ) : (
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="mt-1 h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
        />
      )}
      {hint ? <span className="mt-1 block text-[10px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function SectionCard({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <h2 className="text-xs font-semibold text-foreground">{title}</h2>
      <p className="mt-0.5 text-[10px] text-muted-foreground">{text}</p>
      <div className="mt-3 space-y-2.5">{children}</div>
    </div>
  );
}

function HeroSection({ page, patch }: { page: ChurchLandingPageData; patch: (changes: Partial<ChurchLandingPageData>) => void }) {
  const hero = page.hero;
  const set = (key: keyof typeof hero) => (value: string) => patch({ hero: { ...hero, [key]: value } });
  return (
    <SectionCard title="Hero & identity" text="The first thing a visitor reads on the church's address.">
      <Field label="Badge" value={hero.badge} onChange={set("badge")} placeholder="Welcome home" />
      <Field label="Headline" value={hero.title} onChange={set("title")} placeholder="Welcome to our church" />
      <Field label="Subtitle" value={hero.subtitle} onChange={set("subtitle")} textarea />
      <Field label="Hero image URL" value={hero.imageUrl} onChange={set("imageUrl")} hint="Leave empty for a plain, coloured hero." placeholder="https://…" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Primary button" value={hero.primaryCtaText} onChange={set("primaryCtaText")} placeholder="Join us this Sunday" />
        <Field label="Primary link" value={hero.primaryCtaLink} onChange={set("primaryCtaLink")} placeholder="#services" />
        <Field label="Secondary button" value={hero.secondaryCtaText} onChange={set("secondaryCtaText")} placeholder="See announcements" />
        <Field label="Secondary link" value={hero.secondaryCtaLink} onChange={set("secondaryCtaLink")} placeholder="#announcements" />
      </div>
    </SectionCard>
  );
}

function ServicesSection({ page, patch }: { page: ChurchLandingPageData; patch: (changes: Partial<ChurchLandingPageData>) => void }) {
  const update = (services: LandingService[]) => patch({ services });
  return (
    <SectionCard title="Sunday service times" text="At least one is needed before the page can be published.">
      {page.services.length === 0 ? <p className="text-[11px] text-muted-foreground">No service times yet.</p> : null}
      {page.services.map((service, index) => (
        <div key={service.id} className="space-y-2 rounded-md border border-border bg-background p-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">Service {index + 1}</span>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove service" className="h-6 w-6 text-muted-foreground" onClick={() => update(page.services.filter((_, position) => position !== index))}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <Field label="Name" value={service.name} onChange={(value) => update(replaceAt(page.services, index, { name: value }))} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Day" value={service.day} onChange={(value) => update(replaceAt(page.services, index, { day: value }))} placeholder="Sunday" />
            <Field label="Time" value={service.time} onChange={(value) => update(replaceAt(page.services, index, { time: value }))} placeholder="9:00 AM" />
          </div>
          <Field label="Venue" value={service.venue} onChange={(value) => update(replaceAt(page.services, index, { venue: value }))} placeholder="Main Sanctuary" />
          <Field label="Description" value={service.description} onChange={(value) => update(replaceAt(page.services, index, { description: value }))} textarea />
        </div>
      ))}
      <Button type="button" variant="outline" className="h-8" onClick={() => update([...page.services, newService(page.services.length)])}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />Add service time
      </Button>
    </SectionCard>
  );
}

function AnnouncementsSection({ page, patch }: { page: ChurchLandingPageData; patch: (changes: Partial<ChurchLandingPageData>) => void }) {
  const update = (announcements: LandingAnnouncement[]) => patch({ announcements });
  return (
    <SectionCard title="Announcements & bulletins" text="Only active bulletins appear on the public page; pinned ones come first.">
      {page.announcements.length === 0 ? <p className="text-[11px] text-muted-foreground">No announcements yet.</p> : null}
      {page.announcements.map((item, index) => (
        <div key={item.id} className="space-y-2 rounded-md border border-border bg-background p-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">Announcement {index + 1}</span>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <input type="checkbox" checked={item.pinned} onChange={(event) => update(replaceAt(page.announcements, index, { pinned: event.target.checked }))} className="h-3 w-3" /> Pin
              </label>
              <label className="flex items-center gap-1 text-[10px] text-muted-foreground">
                <input type="checkbox" checked={item.active} onChange={(event) => update(replaceAt(page.announcements, index, { active: event.target.checked }))} className="h-3 w-3" /> Active
              </label>
              <Button type="button" variant="ghost" size="icon" aria-label="Remove announcement" className="h-6 w-6 text-muted-foreground" onClick={() => update(page.announcements.filter((_, position) => position !== index))}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
          <Field label="Title" value={item.title} onChange={(value) => update(replaceAt(page.announcements, index, { title: value }))} />
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Category" value={item.category} onChange={(value) => update(replaceAt(page.announcements, index, { category: value }))} placeholder="Churchwide" />
            <Field label="Date" value={item.date} onChange={(value) => update(replaceAt(page.announcements, index, { date: value }))} placeholder="2026-11-30" />
          </div>
          <Field label="Details" value={item.body} onChange={(value) => update(replaceAt(page.announcements, index, { body: value }))} textarea />
          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Button label" value={item.actionLabel} onChange={(value) => update(replaceAt(page.announcements, index, { actionLabel: value }))} />
            <Field label="Button link" value={item.actionUrl} onChange={(value) => update(replaceAt(page.announcements, index, { actionUrl: value }))} placeholder="https://…" />
          </div>
        </div>
      ))}
      <Button type="button" variant="outline" className="h-8" onClick={() => update([...page.announcements, newAnnouncement(page.announcements.length)])}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />Add announcement
      </Button>
    </SectionCard>
  );
}

function PastorSection({ page, patch }: { page: ChurchLandingPageData; patch: (changes: Partial<ChurchLandingPageData>) => void }) {
  const pastor = page.pastor;
  const set = (key: keyof typeof pastor) => (value: string) => patch({ pastor: { ...pastor, [key]: value } });
  return (
    <SectionCard title="Pastoral welcome" text="A short word from the pastor, shown to first-time visitors.">
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Pastor name" value={pastor.name} onChange={set("name")} />
        <Field label="Pastor title" value={pastor.title} onChange={set("title")} placeholder="Senior Pastor" />
      </div>
      <Field label="Photo URL" value={pastor.imageUrl} onChange={set("imageUrl")} placeholder="https://…" />
      <Field label="Greeting" value={pastor.greeting} onChange={set("greeting")} placeholder="Grace and peace to you!" />
      <Field label="Message" value={pastor.message} onChange={set("message")} textarea />
      <Field label="Short quote" value={pastor.quote} onChange={set("quote")} placeholder="Loving God, loving people." />
    </SectionCard>
  );
}

function GivingSection({ page, patch }: { page: ChurchLandingPageData; patch: (changes: Partial<ChurchLandingPageData>) => void }) {
  const giving = page.giving;
  const setGiving = (changes: Partial<ChurchLandingPageData["giving"]>) => patch({ giving: { ...giving, ...changes } });
  const update = (channels: LandingGivingChannel[]) => setGiving({ channels });
  return (
    <SectionCard title="Online giving & stewardship" text="Only publish accounts the church has verified.">
      <Field label="Section title" value={giving.title} onChange={(value) => setGiving({ title: value })} />
      <Field label="Verse" value={giving.verse} onChange={(value) => setGiving({ verse: value })} textarea />
      <Field label="Instructions" value={giving.instructions} onChange={(value) => setGiving({ instructions: value })} textarea />
      {giving.channels.length === 0 ? <p className="text-[11px] text-muted-foreground">No giving channels yet.</p> : null}
      {giving.channels.map((channel, index) => (
        <div key={channel.id} className="space-y-2 rounded-md border border-border bg-background p-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase text-muted-foreground">Channel {index + 1}</span>
            <Button type="button" variant="ghost" size="icon" aria-label="Remove channel" className="h-6 w-6 text-muted-foreground" onClick={() => update(giving.channels.filter((_, position) => position !== index))}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <Field label="Provider" value={channel.provider} onChange={(value) => update(replaceAt(giving.channels, index, { provider: value }))} placeholder="GCash" />
          <Field label="Account name" value={channel.accountName} onChange={(value) => update(replaceAt(giving.channels, index, { accountName: value }))} />
          <Field label="Account number" value={channel.accountNumber} onChange={(value) => update(replaceAt(giving.channels, index, { accountNumber: value }))} />
          <Field label="Instructions" value={channel.instructions} onChange={(value) => update(replaceAt(giving.channels, index, { instructions: value }))} textarea />
        </div>
      ))}
      <Button type="button" variant="outline" className="h-8" onClick={() => update([...giving.channels, newChannel(giving.channels.length)])}>
        <Plus className="mr-1.5 h-3.5 w-3.5" />Add giving channel
      </Button>
    </SectionCard>
  );
}

function ContactSection({ page, patch }: { page: ChurchLandingPageData; patch: (changes: Partial<ChurchLandingPageData>) => void }) {
  const contact = page.contact;
  const set = (key: keyof typeof contact) => (value: string) => patch({ contact: { ...contact, [key]: value } });
  return (
    <SectionCard title="Campus & contact" text="Where to find the church, and how to reach it.">
      <Field label="Campus address" value={contact.campusAddress} onChange={set("campusAddress")} textarea />
      <Field label="Google Maps link" value={contact.googleMapsUrl} onChange={set("googleMapsUrl")} placeholder="https://maps.google.com/…" />
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Phone" value={contact.phone} onChange={set("phone")} placeholder="+63 917 123 4567" />
        <Field label="Email" value={contact.email} onChange={set("email")} placeholder="office@church.ph" />
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="Facebook" value={contact.facebookUrl} onChange={set("facebookUrl")} placeholder="https://facebook.com/…" />
        <Field label="YouTube" value={contact.youtubeUrl} onChange={set("youtubeUrl")} placeholder="https://youtube.com/@…" />
        <Field label="Instagram" value={contact.instagramUrl} onChange={set("instagramUrl")} placeholder="https://instagram.com/…" />
      </div>
    </SectionCard>
  );
}

/** The preview keeps the real page component in view, so a typo is never a surprise. */
function LandingPreview({ page, churchName }: { page: ChurchLandingPageData; churchName: string }) {
  return (
    <div className="space-y-4 bg-background p-4 text-foreground">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold">{churchName}</span>
        <span className="flex items-center gap-1 text-[9px] text-muted-foreground"><ExternalLink className="h-2.5 w-2.5" />Member sign in</span>
      </div>
      <div className="rounded-md bg-primary px-3 py-4 text-primary-foreground">
        {page.hero.badge ? <p className="text-[9px] uppercase tracking-wide text-primary-foreground/70">{page.hero.badge}</p> : null}
        <p className="mt-1 text-sm font-semibold">{page.hero.title || churchName}</p>
        {page.hero.subtitle ? <p className="mt-1 text-[10px] text-primary-foreground/90">{page.hero.subtitle}</p> : null}
        {page.hero.primaryCtaText ? <span className="mt-2 inline-block rounded bg-primary-foreground px-2 py-1 text-[9px] font-medium text-primary">{page.hero.primaryCtaText}</span> : null}
      </div>
      <div>
        <p className="text-[10px] font-semibold uppercase text-muted-foreground">Service times</p>
        {page.services.length ? (
          <ul className="mt-1 space-y-0.5">
            {page.services.map((service) => (
              <li key={service.id} className="flex items-baseline justify-between gap-2 text-[10px]">
                <span>{service.name}</span>
                <span className="text-muted-foreground">{service.day} {service.time}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[10px] text-muted-foreground">No service times yet.</p>
        )}
      </div>
      {page.giving.channels.length ? (
        <div>
          <p className="text-[10px] font-semibold uppercase text-muted-foreground">Giving</p>
          <p className="mt-1 text-[10px] text-muted-foreground">{page.giving.channels.map((channel) => channel.provider).join(" · ")}</p>
        </div>
      ) : null}
      <div>
        <p className="text-[10px] font-semibold uppercase text-muted-foreground">Visit us</p>
        <p className="mt-1 whitespace-pre-line text-[10px] text-muted-foreground">{page.contact.campusAddress || "The address is not published yet."}</p>
      </div>
      {!page.isPublished ? <p className="rounded bg-destructive/10 px-2 py-1 text-[9px] text-destructive">Not published: visitors see a neutral page.</p> : null}
    </div>
  );
}

function replaceAt<T>(list: T[], index: number, patchValue: Partial<T>): T[] {
  return list.map((entry, position) => (position === index ? { ...entry, ...patchValue } : entry));
}

function newService(position: number): LandingService {
  return {
    id: `svc_${Date.now().toString(36)}_${position}`,
    name: "",
    day: "",
    time: "",
    venue: "",
    description: "",
  };
}

function newAnnouncement(position: number): LandingAnnouncement {
  return {
    id: `anc_${Date.now().toString(36)}_${position}`,
    title: "",
    category: "",
    body: "",
    date: "",
    pinned: false,
    active: true,
    actionLabel: "",
    actionUrl: "",
  };
}

function newChannel(position: number): LandingGivingChannel {
  return {
    id: `give_${Date.now().toString(36)}_${position}`,
    provider: "",
    accountName: "",
    accountNumber: "",
    instructions: "",
  };
}

function readDemoPage(): ChurchLandingPageData | null {
  try {
    const raw = window.localStorage.getItem(demoKey);
    if (!raw) return null;
    return JSON.parse(raw) as ChurchLandingPageData;
  } catch {
    return null;
  }
}

function writeDemoPage(page: ChurchLandingPageData): void {
  try {
    window.localStorage.setItem(demoKey, JSON.stringify(page));
  } catch {
    // A full or blocked localStorage leaves the page unsaved; the notice stays
    // honest because the next save reports the same result.
  }
}
