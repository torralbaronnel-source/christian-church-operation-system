import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarHeart,
  ChartNoAxesColumn,
  Facebook,
  Instagram,
  MapPin,
  Music2,
} from "lucide-react";
import { apiBase } from "@/lib/api-base";
import { CookiePreferences, CookiePreferencesLink, useCookiePreferencesDialog } from "@/components/legal/CookiePreferences";
import {
  dateBadge,
  eventDetail,
  eventsPortalUrl,
  yesTeamSocials,
} from "./yesteam-directory";
import "@/styles/yesteam.css";

/**
 * YES TEAM's public youth page: `yesteam.coss.life`.
 *
 * It replaces the standard church welcome page on that one address, because the
 * youth ministry has its own brand, its own photographs and its own tone. The
 * church still owns everything behind it — the calendar comes from the church's
 * own events table, and "See all events" goes to the church portal.
 *
 * The brand is YES TEAM throughout. The church appears once, small, in the
 * footer, as the ministry's affiliation.
 */

const PHOTOS = [
  "group-01.jpg",
  "group-02.jpg",
  "group-03.jpg",
  "group-04.jpg",
  "group-05.jpg",
  "group-06.jpg",
  "group-07.jpg",
  "group-08.jpg",
  "group-09.jpg",
  "group-10.jpg",
  "group-11.jpg",
  "group-12.jpg",
] as const;

/** The photo the hero leads with — the whole group together in front of the stage. */
const HERO_PHOTO = "hero.jpg";
const LOGO = "/brand/yesteam/logo.jpg";

/** Where the youth group meets. */
const ADDRESS = "Lote, Tikiw, San Antonio, Nueva Ecija";

/** The church this youth ministry belongs to, as the group itself states it. */
const AFFILIATION = "A ministry of Jesus Christ Forever Blessed Church";

/**
 * What we show when no event has been scheduled yet.
 *
 * These are called "gathering" times rather than events on purpose: they are the
 * group's standing schedule, not a claim that something special is happening on
 * a particular date. An administrator who wants a real event adds it in the
 * portal and it appears here instead.
 */
const STANDING_TIMES = [
  { day: "Sunday", what: "Youth Service", when: "4:00 PM" },
  { day: "Saturday", what: "Cell Group", when: "6:00 PM" },
] as const;

type PublicEvent = {
  id: string;
  title: string;
  description: string;
  /** The longer write-up, shown under the title on the card. */
  body: string;
  /** The church's own photo for this event, or empty. */
  coverImageUrl: string;
  location: string;
  eventDate: string;
  startsAt: string;
  endsAt: string;
};

type CalendarState =
  | { status: "loading" }
  | { status: "ready"; upcoming: PublicEvent[]; past: PublicEvent[] }
  | { status: "failed" };

export function YesTeamLanding({ slug }: { slug: string }) {
  const [calendar, setCalendar] = useState<CalendarState>({ status: "loading" });
  const portalEvents = eventsPortalUrl(slug);

  // The calendar is read once, from the public endpoint. A failure leaves the
  // page whole: it shows the group's standing times instead of an empty box, and
  // the button to the portal still works.
  useEffect(() => {
    let cancelled = false;
    const zone = readTimezone();
    fetch(`${apiBase()}/api/public/churches/${encodeURIComponent(slug)}/events`, {
      ...(zone ? { headers: { "cf-timezone": zone } } : {}),
    })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((body: { upcoming?: PublicEvent[]; past?: PublicEvent[] }) => {
        if (cancelled) return;
        setCalendar({ status: "ready", upcoming: body.upcoming ?? [], past: body.past ?? [] });
      })
      .catch(() => {
        if (!cancelled) setCalendar({ status: "failed" });
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  // Sections fade up as they arrive at the screen. The CSS keeps everything
  // visible when motion is off, so nothing can stay hidden.
  useEffect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>(".yt-root [data-reveal]"));
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof IntersectionObserver !== "function") {
      sections.forEach((section) => section.setAttribute("data-reveal", "in"));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.setAttribute("data-reveal", "in");
            observer.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -80px 0px" },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="yt-root">
      <SocialBar />
      <Hero portalEvents={portalEvents} />
      <TaglineBlock />
      <MissionVision />
      <UpcomingEvents state={calendar} portalEvents={portalEvents} />
      <PastEvents />
      <MinistryBlock />
      <CossFooter />
    </div>
  );
}

/** The visitor's timezone, so "today" is their day and not the server's. */
function readTimezone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

function Hero({ portalEvents }: { portalEvents: string }) {
  return (
    <section className="yt-hero">
      <div className="yt-blob yt-blob-a" aria-hidden />
      <div className="yt-blob yt-blob-b" aria-hidden />
      <div className="yt-shell">
        <div className="yt-hero-inner">
          <div className="yt-hero-photo">
            <img
              src={`/brand/yesteam/${HERO_PHOTO}`}
              alt="YES TEAM youth group gathered together in front of the church stage"
              width={1440}
              height={810}
              fetchPriority="high"
            />
          </div>
          <div className="yt-hero-copy">
            <img className="yt-logo" src={LOGO} alt="YES TEAM logo" width={1024} height={1024} />
            <h1 className="yt-hero-title">Yes Team</h1>
            <p className="yt-hero-sub">Transform. Empower. Soulwin.</p>
            <p className="yt-hero-lede">
              A ministry of young people who love Jesus, grow in faith, and reach their friends,
              schools and communities with His love.
            </p>
            <div className="yt-hero-cta">
              <a className="yt-btn" href="#upcoming">
                Join us <ArrowRight size={18} strokeWidth={2.2} aria-hidden />
              </a>
              <a className="yt-btn yt-btn-ghost" href={portalEvents} target="_blank" rel="noreferrer">
                See events
              </a>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * The three accounts the group actually runs, at the very top of the page.
 *
 * A bar of its own, above the hero, because a young visitor arriving from a
 * shared post looks for the group's page first. The icons come from the
 * project's own Lucide set, and TikTok is drawn as a note mark: Lucide has no
 * TikTok glyph, and a made-up one would be worse than a near one.
 */
function SocialBar() {
  const links = yesTeamSocials();
  const icons = { Facebook, Instagram, TikTok: Music2 } as const;
  if (!links.length) return null;
  return (
    <nav className="yt-social" aria-label="YES TEAM on social media">
      <div className="yt-shell yt-social-row">
        <p className="yt-social-lede">Follow Yes Team</p>
        <ul className="yt-social-list">
          {links.map((link) => {
            const Icon = icons[link.label as keyof typeof icons];
            return (
              <li key={link.label}>
                <a
                  className="yt-social-link"
                  href={link.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`YES TEAM on ${link.label}`}
                >
                  {Icon ? <Icon size={18} strokeWidth={1.9} aria-hidden /> : null}
                  <span>{link.label}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

function TaglineBlock() {
  return (
    <section className="yt-section" data-reveal>
      <div className="yt-shell">
        <p className="yt-rally">Transform. Empower. Soulwin.</p>
        <div className="yt-cols">
          <article className="yt-word">
            <h3>Transform</h3>
            <p>Lives are changed through the power of Jesus.</p>
          </article>
          <article className="yt-word">
            <h3>Empower</h3>
            <p>Young people learn to walk in the purpose God gave them.</p>
          </article>
          <article className="yt-word">
            <h3>Soulwin</h3>
            <p>We reach others, so they too can know Jesus.</p>
          </article>
        </div>
      </div>
    </section>
  );
}

function MissionVision() {
  return (
    <section className="yt-section" data-reveal>
      <div className="yt-shell">
        <div className="yt-head">
          <p className="yt-kicker">Who we are</p>
          <h2 className="yt-h2">Why YES TEAM exists</h2>
        </div>
        <div className="yt-cards">
          <article className="yt-card">
            <span className="yt-card-icon">
              <CalendarHeart size={20} strokeWidth={2} aria-hidden />
            </span>
            <h3>Our Mission</h3>
            <p>
              To lead young people to Jesus, empower them in faith, and equip them to become
              disciples who make disciples.
            </p>
          </article>
          <article className="yt-card">
            <span className="yt-card-icon">
              <ChartNoAxesColumn size={20} strokeWidth={2} aria-hidden />
            </span>
            <h3>Our Vision</h3>
            <p>
              To raise a generation of Christ-centered, purpose-driven, and soul-winning young
              people who will bring the light of Jesus to their schools, communities, and the
              world.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

function UpcomingEvents({ state, portalEvents }: { state: CalendarState; portalEvents: string }) {
  return (
    <section id="upcoming" className="yt-section" data-reveal>
      <div className="yt-shell">
        <div className="yt-head">
          <h2 className="yt-h2">Upcoming Events</h2>
          <p className="yt-sub">See what&apos;s happening at YES TEAM</p>
        </div>
        {state.status === "ready" && state.upcoming.length > 0 ? (
          <div className="yt-events">
            {state.upcoming.map((event, index) => (
              <article className="yt-event" key={event.id}>
                <div className="yt-event-media">
                  {/*
                    The church's own photo when it uploaded one; the group's
                    pictures only stand in when it did not, so a scheduled event
                    never borrows a photo of a different gathering.
                  */}
                  <img
                    src={event.coverImageUrl || `/brand/yesteam/${PHOTOS[index % PHOTOS.length]}`}
                    alt={event.coverImageUrl ? event.title : "YES TEAM youth group together after a gathering"}
                    width={1600}
                    height={1200}
                    loading="lazy"
                  />
                  <span className="yt-badge">{dateBadge(event.eventDate)}</span>
                </div>
                <div className="yt-event-body">
                  <h3>{event.title}</h3>
                  <p className="yt-event-detail">{eventDetail(event)}</p>
                  {event.description ? <p className="yt-event-detail">{event.description}</p> : null}
                  {event.body ? (
                    <div className="yt-event-story">
                      {event.body
                        .split(/\n\s*\n/)
                        .filter((paragraph) => paragraph.trim())
                        .map((paragraph, index) => (
                          <p key={index}>{paragraph.trim()}</p>
                        ))}
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : state.status === "ready" ? (
          <div className="yt-empty">
            <h3>No event on the calendar yet</h3>
            <p>Our weekly gatherings are listed below. Everything the youth group schedules in the church portal shows up here.</p>
            <ul className="yt-cols" style={{ listStyle: "none", margin: "1.25rem 0 0", padding: 0 }}>
              {STANDING_TIMES.map((entry) => (
                <li key={entry.day} className="yt-word">
                  <h3>{entry.day}</h3>
                  <p>
                    {entry.what} · {entry.when}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : state.status === "failed" ? (
          <div className="yt-empty">
            <h3>The calendar could not be loaded just now</h3>
            <p>The events are still in the church portal — open it below to see them.</p>
          </div>
        ) : (
          <div className="yt-empty">
            <p>Loading the calendar…</p>
          </div>
        )}
        <div className="yt-section-cta">
          <a className="yt-btn" href={portalEvents} target="_blank" rel="noreferrer">
            See all events <ArrowRight size={18} strokeWidth={2.2} aria-hidden />
          </a>
        </div>
      </div>
    </section>
  );
}

function PastEvents() {
  // The ministry has only its own moments to show here; every photo below is a
  // real YES TEAM gathering, and a few of them are linked to the church calendar
  // when a matching event exists.
  const shots = PHOTOS.slice(0, 9);
  return (
    <section className="yt-section" data-reveal>
      <div className="yt-shell">
        <div className="yt-head">
          <h2 className="yt-h2">Past Events</h2>
          <p className="yt-sub">Moments we will not forget</p>
        </div>
        <div className="yt-gallery">
          {shots.map((photo, index) => (
            <figure className="yt-shot" key={photo}>
              <img
                src={`/brand/yesteam/${photo}`}
                alt={`YES TEAM youth group, gathering ${index + 1} of the photo set`}
                width={1600}
                height={1200}
                loading="lazy"
              />
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Who the group is and where it meets, set in the page body rather than a
 * footer block of its own: on this address the body ends with the ministry.
 */
function MinistryBlock() {
  return (
    <section className="yt-section yt-ministry" data-reveal>
      <div className="yt-shell">
        <div className="yt-ministry-card">
          <p className="yt-footer-brand">Yes Team</p>
          <p className="yt-footer-address">
            <MapPin size={14} strokeWidth={2} aria-hidden />
            {ADDRESS}
          </p>
          <p className="yt-footer-affil">{AFFILIATION}</p>
        </div>
      </div>
    </section>
  );
}

/**
 * The real footer: COSS.life's own, with the legal pages it already publishes.
 *
 * YES TEAM's church affiliation lives above it in the page body, so the two
 * voices never mix, and the platform's terms, privacy notice and cookie choices
 * stay one click away — which a page collecting a birthday or a prayer request
 * needs anyway.
 */
function CossFooter() {
  const cookies = useCookiePreferencesDialog();
  return (
    <>
      <footer className="landing-footer yt-coss-footer">
        <div className="landing-shell landing-footer-inner">
          <div className="landing-footer-brand">
            <span className="landing-logo-word yt-footer-word">
              COSS<span className="landing-logo-dot">.</span>
              <span className="landing-logo-lite">life</span>
            </span>
            <p className="landing-footer-note">Church Operations System</p>
          </div>
          <nav className="landing-footer-links" aria-label="COSS.life footer">
            <Link to="/terms">Terms</Link>
            <Link to="/privacy">Privacy</Link>
            <Link to="/support">Support</Link>
            <CookiePreferencesLink onOpen={cookies.openDialog} />
          </nav>
        </div>
        <div className="landing-shell landing-footer-legal">
          <span>&copy; 2026 COSS.life &middot; Church Operations System</span>
        </div>
      </footer>
      <CookiePreferences {...cookies.props} />
    </>
  );
}
