import { useEffect } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Check,
  ClipboardCheck,
  FolderLock,
  KeyRound,
  Plus,
  ScrollText,
  ShieldCheck,
  ToggleRight,
} from "lucide-react";
import { consoleHostName } from "@/lib/platform-domain";
import { PLATFORM_SUPPORT_EMAIL } from "@/lib/support-contact";
import { siteUrl } from "@/lib/seo";
import "@/styles/console-site.css";

/**
 * The console site's front page — `dev.coss.life`.
 *
 * The console used to be a folder inside the product's own site (`coss.life/dev`),
 * which meant it wore the church app's shell and shared its address space. It is
 * a separate property now: its own address, its own front page, its own palette
 * (see src/styles/console-site.css), and the console workspace at `/console`.
 *
 * Everything written here is a feature that exists in this app today: the
 * request form and its approval flow, per-church module switches, the five
 * default roles with per-person grants, the audit log, the organization tree,
 * private file storage, the notification queue and the health panel. No customer
 * counts, prices or promises are invented — the only figure printed is ₱0, which
 * is the platform's own rule that churches never pay for the core modules.
 */

const FONTS =
  "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700&family=Inter:wght@400;500;600&display=swap";
const AOS_CSS = "https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.css";
const AOS_JS = "https://cdn.jsdelivr.net/npm/aos@2.3.4/dist/aos.js";

type AosApi = {
  init: (options: Record<string, unknown>) => void;
  refresh: (hard?: boolean) => void;
};

let aosLoading: Promise<void> | null = null;

/** Load AOS once, whichever page mounts first. */
function loadAos(): Promise<void> {
  if (aosLoading) return aosLoading;
  aosLoading = new Promise<void>((resolve, reject) => {
    if (!document.querySelector("link[data-ccs-aos]")) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = AOS_CSS;
      css.setAttribute("data-ccs-aos", "true");
      document.head.appendChild(css);
    }
    const ready = () => resolve();
    if (document.querySelector("script[data-ccs-aos]")) {
      ready();
      return;
    }
    const script = document.createElement("script");
    script.src = AOS_JS;
    script.async = true;
    script.setAttribute("data-ccs-aos", "true");
    script.addEventListener("load", ready);
    script.addEventListener("error", () => reject(new Error("aos-unavailable")));
    document.head.appendChild(script);
  });
  return aosLoading;
}

/** The console's mark: the ring, the arc and the cross, in this page's palette. */
function ConsoleMark({ size = 26 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role="img"
      aria-label="COSS.life console"
      fill="none"
    >
      <circle cx="16" cy="16" r="12" stroke="currentColor" strokeWidth="2.4" opacity="0.85" />
      <path d="M16 3 A13 13 0 0 1 27.5 11.5" stroke="#0d9488" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M16 10.5v11M11.5 15h9" stroke="#0d9488" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

const steps = [
  {
    title: "A church sends a request",
    body: "The form at coss.life/get-started asks for the church's name, the address they want and who will run it. Every request lands in the console's Portal Requests desk, not in someone's inbox.",
  },
  {
    title: "You approve and provision",
    body: "Check the address, approve, then choose the modules, the branding and the sign-in. The church gets its free <slug>.coss.life address, or points its own domain at the platform.",
  },
  {
    title: "You keep watch",
    body: "Overview counts, portal requests, the audit history and a health panel that reports the database, the notification queue and the three scheduled runs — so a problem is visible before a church reports it.",
  },
];

const faqs = [
  {
    q: "Who can open the console?",
    a: "Platform staff only — a platform owner, admin, support or read-only seat, signed in through WorkOS and checked again on every operation. A church administrator's own sign-in never opens it, and the console is not served on a church's address at all.",
  },
  {
    q: "What happened to coss.life/dev?",
    a: `It forwards to ${consoleHostName()} and keeps whatever it carried — the open section, the chosen church, the filters. Nothing is rendered at the old address, so a half-forwarded page can never show console data.`,
  },
  {
    q: "Does this change what a church's staff see?",
    a: "No. Church staff keep signing in on their own address and keep their own roles. The console is a second, separate surface: it manages churches, it does not give a church's people more power over another church.",
  },
  {
    q: "How does a church get an address?",
    a: "Through the request form at coss.life/get-started. Approved churches are provisioned here and get a free <slug>.coss.life address; a church that already owns a domain can point it at the platform instead.",
  },
  {
    q: "Is COSS.life really free for churches?",
    a: "Yes — the core modules stay free, and no church is asked for a subscription to keep its records. The platform runs on Cloudflare's free tiers, Turso and Resend, and is kept alive by people and organisations who choose to support it.",
  },
  {
    q: "Where do a church's files and records live?",
    a: "Each church is its own tenant, with its own rows and its own private storage space. Files are served through short-lived links from a private bucket, and the console never treats a file path as permission.",
  },
];

export function ConsoleSite() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `CCOS Console — ${consoleHostName()}`;
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        "content",
        "The platform console behind COSS.life: approve church requests, provision tenants, switch modules, set branding and watch system health.",
      );

    const reduce = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let live = true;
    loadAos()
      .then(() => {
        const aos = (window as unknown as { AOS?: AosApi }).AOS;
        if (!aos || !live) return;
        aos.init({
          once: true,
          duration: 600,
          easing: "ease-out-cubic",
          offset: 60,
          // Same switch as the stylesheet: no movement for anyone who asked for none.
          disable: reduce,
        });
        document.documentElement.classList.add("ccs-aos-ready");
        aos.refresh(true);
      })
      .catch(() => {
        // The stylesheet keeps every section visible when AOS never arrives.
      });

    return () => {
      live = false;
      document.documentElement.classList.remove("ccs-aos-ready");
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="ccs-root">
      <a href="#main" className="sr-only">
        Skip to content
      </a>

      <header className="ccs-top">
        <div className="ccs-wrap ccs-top-inner">
          <Link className="ccs-brand" to="/">
            <span style={{ color: "var(--brand)" }}>
              <ConsoleMark />
            </span>
            CCOS Console
            <span>{consoleHostName()}</span>
          </Link>
          <nav className="ccs-top-links" aria-label="Console site">
            <a href="#how-it-works">How it works</a>
            <a href="#features">Inside the console</a>
            <a href="#cost">Cost</a>
            <a href="#faq">FAQ</a>
          </nav>
          <Link to="/console" className="ccs-btn ccs-btn-primary">
            Open the console
            <ArrowRight size={16} strokeWidth={1.75} />
          </Link>
        </div>
      </header>

      <main id="main">
        {/* ------------------------------------------------------------ hero */}
        <section className="ccs-hero">
          <div className="ccs-wrap ccs-hero-grid">
            <div data-aos="fade-up">
              <p className="ccs-eyebrow">Platform console</p>
              <h1>
                The desk behind <em>every church</em> on COSS.life
              </h1>
              <p className="ccs-lede">
                Requests, addresses, modules, staff, branding, audit and system health — in one
                place, on its own address. It opens for platform staff only, and it is where a
                church is set up before that church ever signs in.
              </p>
              <div className="ccs-hero-actions">
                <Link to="/console" className="ccs-btn ccs-btn-primary">
                  Open the console
                  <ArrowRight size={16} strokeWidth={1.75} />
                </Link>
                <a href="#how-it-works" className="ccs-btn ccs-btn-ghost">
                  See how a church is set up
                </a>
              </div>
              <ul className="ccs-facts">
                <li>
                  <Check size={15} strokeWidth={1.75} />
                  Staff sign-in is separate from church roles
                </li>
                <li>
                  <Check size={15} strokeWidth={1.75} />
                  Every change is written to the audit log
                </li>
                <li>
                  <Check size={15} strokeWidth={1.75} />
                  Free for churches
                </li>
              </ul>
            </div>

            {/* The product's own screen, built here in HTML and CSS — and it runs
                past the hero's right edge on a desktop. */}
            <div className="ccs-mock-frame" data-aos="fade-up" data-aos-delay="120">
              <figure style={{ margin: 0 }}>
                <div className="ccs-mock" role="img" aria-label="The console's overview screen: church counts, pending requests and a table of church tenants with their addresses and status.">
                  <div className="ccs-mock-bar">
                    <span className="ccs-mock-dots">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="ccs-mock-url">
                      {consoleHostName()}/console?section=overview
                    </span>
                  </div>
                  <div className="ccs-mock-body">
                    <div className="ccs-mock-nav">
                      <p className="on">
                        <Activity size={12} strokeWidth={1.75} /> Overview
                      </p>
                      <p>
                        <ClipboardCheck size={12} strokeWidth={1.75} /> Requests
                      </p>
                      <p>
                        <ShieldCheck size={12} strokeWidth={1.75} /> Churches
                      </p>
                      <p>
                        <KeyRound size={12} strokeWidth={1.75} /> Admins
                      </p>
                      <p>
                        <ScrollText size={12} strokeWidth={1.75} /> Audit
                      </p>
                    </div>
                    <div className="ccs-mock-main">
                      <div className="ccs-mock-head">
                        Overview <span>Live</span>
                      </div>
                      <div className="ccs-mock-stats">
                        <div className="ccs-mock-stat">
                          <b>12</b>
                          <small>Churches</small>
                        </div>
                        <div className="ccs-mock-stat">
                          <b>3</b>
                          <small>Requests</small>
                        </div>
                        <div className="ccs-mock-stat">
                          <b>OK</b>
                          <small>Health</small>
                        </div>
                      </div>
                      <div className="ccs-mock-table">
                        <div className="ccs-mock-row head">
                          <span>Church</span>
                          <span>Status</span>
                        </div>
                        <div className="ccs-mock-row">
                          <span>
                            <b>Grace Manila</b>
                            <em>grace.coss.life</em>
                          </span>
                          <span className="ccs-pill ok">Active</span>
                        </div>
                        <div className="ccs-mock-row">
                          <span>
                            <b>Living Waters</b>
                            <em>living-waters.coss.life</em>
                          </span>
                          <span className="ccs-pill ok">Active</span>
                        </div>
                        <div className="ccs-mock-row">
                          <span>
                            <b>Hope QC</b>
                            <em>hopeqc.coss.life</em>
                          </span>
                          <span className="ccs-pill wait">Pending</span>
                        </div>
                      </div>
                      <p className="ccs-mock-note">
                        Console overview — sample data, drawn in HTML and CSS.
                      </p>
                    </div>
                  </div>
                </div>
              </figure>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ how it works */}
        <section className="ccs-section" id="how-it-works">
          <div className="ccs-wrap" data-aos="fade-up">
            <p className="ccs-eyebrow">How it works</p>
            <h2 style={{ fontSize: "clamp(1.6rem, 4vw, 2.3rem)", marginTop: 16 }}>
              From a request to a running church
            </h2>
            <p className="ccs-lede" style={{ marginTop: 14, maxWidth: "46rem" }}>
              Three steps, all of them inside the console. The church does nothing but send the
              form and sign in afterwards.
            </p>
            <ol className="ccs-steps">
              {steps.map((step) => (
                <li className="ccs-step" key={step.title}>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* --------------------------------------------------------- features */}
        <section className="ccs-section" id="features">
          <div className="ccs-wrap" data-aos="fade-up">
            <p className="ccs-eyebrow">Inside the console</p>
            <h2 style={{ fontSize: "clamp(1.6rem, 4vw, 2.3rem)", marginTop: 16 }}>
              Six things the desk actually does
            </h2>
            <div className="ccs-features">
              <article className="ccs-card span5" data-aos="fade-up">
                <span className="ccs-icon">
                  <ShieldCheck size={18} strokeWidth={1.75} />
                </span>
                <h3>Tenant isolation</h3>
                <p>
                  Each church keeps its own members, giving, attendance and settings. Provisioning
                  writes a church's configuration — it never merges one church's records into
                  another's.
                </p>
              </article>

              <article className="ccs-card span7" data-aos="fade-up" data-aos-delay="80">
                <span className="ccs-icon">
                  <ToggleRight size={18} strokeWidth={1.75} />
                </span>
                <h3>Module switches, per church</h3>
                <p>
                  A church only sees the rooms it was given. Switch a module off and it closes for
                  every role in that church, including its own administrator.
                </p>
                <ul className="ccs-chips">
                  <li className="on">Membership</li>
                  <li className="on">Attendance</li>
                  <li className="on">Finance</li>
                  <li className="on">Ministries</li>
                  <li>Certificates</li>
                  <li className="on">Prayer</li>
                  <li>Pastoral care</li>
                </ul>
              </article>

              <article className="ccs-card span7" data-aos="fade-up">
                <span className="ccs-icon">
                  <KeyRound size={18} strokeWidth={1.75} />
                </span>
                <h3>Roles, grants and per-person overrides</h3>
                <p>
                  Five default roles cover most churches; anything narrower is a grant on one
                  resource, plus an explicit override for one person. Access is deny-by-default, so
                  a missing grant closes a door rather than opening one.
                </p>
                <div className="ccs-card-wide-visual">
                  <div className="ccs-rail">
                    <span className="node">Role</span>
                    <span className="line" />
                    <span className="node">Grant on a page</span>
                    <span className="line" />
                    <span className="node">One person&rsquo;s override</span>
                  </div>
                </div>
              </article>

              <article className="ccs-card span5" data-aos="fade-up" data-aos-delay="80">
                <span className="ccs-icon">
                  <ScrollText size={18} strokeWidth={1.75} />
                </span>
                <h3>Audit history</h3>
                <p>
                  Provisioning, password resets, role changes and organization edits are recorded
                  with who did them and when, and the console reads that history back.
                </p>
              </article>

              <article className="ccs-card span5" data-aos="fade-up">
                <span className="ccs-icon">
                  <FolderLock size={18} strokeWidth={1.75} />
                </span>
                <h3>Private file storage</h3>
                <p>
                  Member photos, certificates, receipts and documents live in a private bucket under
                  the church's own folder, handed out through short-lived links.
                </p>
              </article>

              <article className="ccs-card span7" data-aos="fade-up" data-aos-delay="80">
                <span className="ccs-icon">
                  <Activity size={18} strokeWidth={1.75} />
                </span>
                <h3>Health and background work</h3>
                <p>
                  One notification service writes every message to the database, hands it to a
                  queue and sends it by email, with retries and a dead-letter queue behind it. The
                  health panel reports the database, the queue and the three nightly runs, so a
                  silent failure shows up as a row, not a rumour.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------------- cost */}
        <section className="ccs-section ccs-cost-band" id="cost">
          <div className="ccs-wrap" data-aos="fade-up">
            <p className="ccs-eyebrow">Cost</p>
            <h2 style={{ fontSize: "clamp(1.6rem, 4vw, 2.3rem)", marginTop: 16 }}>
              Churches pay nothing
            </h2>
            <p className="ccs-lede" style={{ marginTop: 14, maxWidth: "46rem" }}>
              The platform's rule is that a church never buys a subscription to keep its own records.
              The console is how the platform is operated, and it is not sold at all.
            </p>
            <div className="ccs-cost-grid">
              <div className="ccs-price" data-aos="fade-up">
                <h3>For a church</h3>
                <p className="ccs-figure">
                  ₱0<small>per month, for good</small>
                </p>
                <ul>
                  <li>
                    <Check size={15} strokeWidth={1.75} />
                    Every core module, no feature held back behind a tier
                  </li>
                  <li>
                    <Check size={15} strokeWidth={1.75} />
                    A free &lt;slug&gt;.coss.life address, or your own domain
                  </li>
                  <li>
                    <Check size={15} strokeWidth={1.75} />
                    Your records stay yours — backups and an export on request
                  </li>
                </ul>
                <a className="ccs-btn ccs-btn-primary" href={`${siteUrl}/get-started`}>
                  Request a church address
                  <ArrowUpRight size={16} strokeWidth={1.75} />
                </a>
              </div>

              <div className="ccs-price dark" data-aos="fade-up" data-aos-delay="80">
                <h3>For a supporter</h3>
                <p className="ccs-figure">
                  Any amount<small>one-off or monthly</small>
                </p>
                <ul>
                  <li>
                    <Check size={15} strokeWidth={1.75} />
                    Keeps the database, storage and email running
                  </li>
                  <li>
                    <Check size={15} strokeWidth={1.75} />
                    Nothing is unlocked by donating — churches never lose access
                  </li>
                  <li>
                    <Check size={15} strokeWidth={1.75} />
                    Write to {PLATFORM_SUPPORT_EMAIL} if your organisation wants to help
                  </li>
                </ul>
                <a className="ccs-btn ccs-btn-on-dark" href={`mailto:${PLATFORM_SUPPORT_EMAIL}`}>
                  Email the platform team
                  <ArrowUpRight size={16} strokeWidth={1.75} />
                </a>
              </div>
            </div>
            <p className="ccs-cost-note">
              No price list is published because nothing is sold. Costs that do exist — the
              database, the file bucket, the email service — are paid by the platform, not by a
              church.
            </p>
          </div>
        </section>

        {/* -------------------------------------------------------------- faq */}
        <section className="ccs-section" id="faq">
          <div className="ccs-wrap" data-aos="fade-up">
            <p className="ccs-eyebrow">Questions</p>
            <h2 style={{ fontSize: "clamp(1.6rem, 4vw, 2.3rem)", marginTop: 16 }}>
              What people ask about this address
            </h2>
            <div className="ccs-faq">
              {faqs.map((item) => (
                <details key={item.q}>
                  <summary>
                    {item.q}
                    <Plus size={18} strokeWidth={1.75} />
                  </summary>
                  <p className="ccs-answer">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- closing band */}
        <section className="ccs-close">
          <div className="ccs-wrap ccs-close-inner">
            <div>
              <h2>Open the console</h2>
              <p>
                Platform staff sign in once and land in the desk. If your church needs an address,
                the request form is the way in.
              </p>
            </div>
            <div className="ccs-close-actions">
              <Link to="/console" className="ccs-btn ccs-btn-on-dark">
                Open the console
                <ArrowRight size={16} strokeWidth={1.75} />
              </Link>
              <a className="ccs-btn ccs-btn-outline-dark" href={`${siteUrl}/get-started`}>
                Request a church address
                <ArrowUpRight size={16} strokeWidth={1.75} />
              </a>
            </div>
          </div>
        </section>

        <footer>
          <div className="ccs-wrap ccs-foot">
            <span>
              COSS.life — Church Operations System · console at {consoleHostName()}
            </span>
            <a href={siteUrl}>coss.life</a>
            <a href={`${siteUrl}/get-started`}>Request a church address</a>
            <a href={`mailto:${PLATFORM_SUPPORT_EMAIL}`}>Support</a>
          </div>
        </footer>
      </main>
    </div>
  );
}
