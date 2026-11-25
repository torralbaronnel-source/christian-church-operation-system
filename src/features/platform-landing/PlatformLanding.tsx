import { Link } from "@tanstack/react-router";
import { useEffect, useId, useRef } from "react";
import {
  ArrowRight,
  CalendarCheck,
  Check,
  ChevronRight,
  Church,
  LayoutDashboard,
  Lock,
  QrCode,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { enterDemoMode } from "@/lib/demo-church";
import { faqStructuredData, structuredData } from "@/lib/seo";
import { CookiePreferences, CookiePreferencesLink, useCookiePreferencesDialog } from "@/components/legal/CookiePreferences";

/**
 * The platform's public product page.
 *
 * It is shown at the platform root (`coss.life`) to a visitor who is not signed
 * in, and at `/platform` for a direct link. A church's own address never shows
 * it: that address belongs to the church.
 *
 * Every claim on this page is a feature that exists in the app itself - the
 * member roll with permanent numbers, the QR pass, the cash chain, the role
 * based masking, the multi-church sign-in. Nothing here is aspirational, and no
 * price is printed because none has been set.
 */

const stroke = 1.75;

/**
 * The COSS.life emblem, drawn as vector so it stays sharp at 38px and at 300px.
 * The geometry is the supplied logo file: a navy ring, a gold arc for the upper
 * right, a gold cross and roof, three navy figures for the congregation, and a
 * teal QR motif at the front.
 */
function CossMark({ className, label = "COSS.life emblem" }: { className?: string; label?: string }) {
  const clipId = `coss-emblem-${useId().replace(/[:]/g, "")}`;
  return (
    <svg viewBox="0 0 380 380" className={className} role="img" aria-label={label}>
      <circle cx="190" cy="190" r="139" fill="none" stroke="#1e2a5a" strokeWidth="19" />
      <path d="M190 51 A139 139 0 0 1 321.2 144.1" fill="none" stroke="#e3b23c" strokeWidth="19" strokeLinecap="round" />
      <clipPath id={clipId}>
        <circle cx="190" cy="190" r="139" />
      </clipPath>
      <g clipPath={`url(#${clipId})`}>
        <path d="M181 91h18v28h27v18h-27v29h-18v-29h-27v-18h27z" fill="#e3b23c" />
        <path d="M88 207 L190 151 L292 207" fill="none" stroke="#e3b23c" strokeWidth="15" strokeLinejoin="miter" />
        <g fill="#1e2a5a">
          <circle cx="116" cy="239" r="22" />
          <path d="M79 315v-38c0-22 16-39 37-39s37 17 37 39v38z" />
          <circle cx="190" cy="225" r="25" />
          <path d="M149 317v-43c0-25 18-44 41-44s41 19 41 44v43z" />
          <circle cx="264" cy="239" r="22" />
          <path d="M227 315v-38c0-22 16-39 37-39s37 17 37 39v38z" />
        </g>
        <g fill="none" stroke="#2dd4bf" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
          <path d="M157 282v-13h13 M223 282v-13h-13 M157 296v13h13 M223 296v13h-13" />
          <rect x="169" y="274" width="13" height="13" rx="2" />
          <rect x="199" y="274" width="13" height="13" rx="2" />
          <rect x="169" y="296" width="13" height="13" rx="2" />
          <path d="M198 298h5v5h5" />
        </g>
      </g>
    </svg>
  );
}

/** The full lockup: emblem plus the COSS.life wordmark, set in live text. */
function CossLogo({ className }: { className?: string }) {
  return (
    <span className={`landing-logo ${className ?? ""}`}>
      <CossMark className="landing-logo-mark" />
      <span className="landing-logo-text">
        <span className="landing-logo-word">
          COSS<span className="landing-logo-dot">.</span>
          <span className="landing-logo-lite">life</span>
        </span>
        <span className="landing-logo-sub">Church Operations System</span>
      </span>
    </span>
  );
}

/**
 * "View live demo" enters demo mode first, so the visitor lands on the bundled
 * demo church and never on a real church's records.
 */
function DemoButton({ label = "View live demo", variant = "ghost" }: { label?: string; variant?: "ghost" | "primary" }) {
  return (
    <button
      type="button"
      className={`landing-btn landing-btn-${variant}`}
      onClick={() => {
        enterDemoMode();
        // This product page is itself the platform root, so a router visit to "/"
        // from here is a visit to the page the visitor is already standing on:
        // nothing remounts, the stored demo flag is never read, and the button
        // looks dead. A full load is the one thing that makes the demo real.
        window.location.assign("/");
      }}
    >
      {label}
      <ArrowRight className="landing-btn-icon" strokeWidth={stroke} />
    </button>
  );
}

const steps = [
  {
    n: "01",
    title: "Request your portal",
    body: "Tell us the church name and the address you want, like grace.coss.life. We review the request and open the tenant with its own address, its own records, and its own administrator.",
  },
  {
    n: "02",
    title: "Set up in one sitting",
    body: "Switch on the modules your church uses, keep the five default roles or adjust them, add your funds and cash boxes, and put your Sunday services on the calendar.",
  },
  {
    n: "03",
    title: "Open the doors on Sunday",
    body: "Members walk in under a permanent QR pass. Counters run the offering in two pairs. Follow-up, certificates and prayer requests all land in the same place, ready for Monday.",
  },
];

const features = [
  {
    span: "5",
    icon: Users,
    title: "A member roll that means something",
    body: "Every person gets a permanent member number that never gets reused, plus household links, ministry placement, birthdays and emergency contacts - the directory your secretariat already keeps on paper, in one place.",
  },
  {
    span: "7",
    icon: QrCode,
    title: "Permanent QR check-in",
    body: "One pass per member, printed or on the phone, good every Sunday. Doors scan it at the attendance desk and the count is live before the second service starts - no re-registering guests each week.",
  },
  {
    span: "7",
    icon: Wallet,
    title: "Offering that survives an audit",
    body: "Envelopes are counted by two pairs, sealed, handed over and deposited, with each step signed. Budgets warn at 75 percent, need a second approval past 90, and stop at the ceiling. Giving stays attached to the member who gave it.",
  },
  {
    span: "5",
    icon: CalendarCheck,
    title: "Ministry lineups, not group chats",
    body: "Open the Sunday slots once. Worship, Tech, Ushers and Kids pick their people and see their own lineups, and the dashboard shows what is still unstaffed.",
  },
  {
    span: "5",
    icon: Church,
    title: "Certificates and rites",
    body: "Water baptism, child dedication, wedding and membership class records keep the dates, the officiating pastor and the certificate itself, without a second spreadsheet.",
  },
  {
    span: "7",
    icon: ShieldCheck,
    title: "Permissions a church can explain",
    body: "Church Admin, Senior Pastor, Associate Pastor, Department Head and Ushers, each with its own set of rights. Contact details are masked for anyone who does not need them, on the server, and reads of visible records are logged.",
  },
];

const plans = [
  {
    name: "One congregation",
    who: "A single church finding its feet",
    items: [
      "Your own address on coss.life",
      "Member roll and permanent QR check-in",
      "Attendance, ministries and Sunday lineups",
      "Tithes, offerings and expense approvals",
      "Default roles for a small team",
    ],
  },
  {
    name: "Growing church",
    who: "Several services and many ministries",
    featured: true,
    items: [
      "Everything in one congregation",
      "Certificates, prayer requests and pastoral care",
      "Budgets per department with spending gates",
      "Your public welcome page and prayer form",
      "Church branding and a landing page you edit",
    ],
  },
  {
    name: "One body, many branches",
    who: "Multi-congregation and mission churches",
    items: [
      "Everything in growing church",
      "A tenant per branch, kept apart",
      "Staff who serve more than one church",
      "A contribution queue reviewed by the platform",
    ],
  },
];

const faqs = [
  {
    q: "Do we need our own server or IT staff?",
    a: "No. Each church gets its own address on coss.life, like yourchurch.coss.life, with its own public welcome page. Everything runs in the browser, including the attendance desk and the giving screens.",
  },
  {
    q: "What do member numbers look like?",
    a: "A permanent number in the form CCOS-2026-00001, issued once per member and never reused. It is what the QR pass carries and what a certificate prints, so it stays the same even when someone moves or returns.",
  },
  {
    q: "Who can see phone numbers and birthdays?",
    a: "Only the seats that need them. Church Admin, Senior Pastor and Associate Pastor read full contact details; department heads, ushers and members read a masked number such as 0917-***-4567, and the masking happens on the server rather than being hidden on screen.",
  },
  {
    q: "Can one person serve two churches?",
    a: "Yes. A person signs in once with one email and password, then chooses which church to enter. The role they hold in one church carries no authority in the other - each church grants its own.",
  },
  {
    q: "Is our giving kept separate from another church's?",
    a: "Yes. Every record belongs to one church, and each request is answered only for the church on that address. One church's ledger is never returned to another.",
  },
  {
    q: "What about data privacy?",
    a: "The system is built for the Philippine Data Privacy Act. Consent is recorded with a date and a version, a member can ask for their own data or for a correction, a request to be forgotten clears the personal details while keeping the giving totals, and a church can name a data protection officer.",
  },
];

/**
 * Fade-up on each section, once, the way the brief asks.
 *
 * It arms only when the browser supports the observer and the visitor has not
 * asked for reduced motion, so a page with JavaScript off or a reduced-motion
 * preference simply shows everything instead of a blank screen.
 */
function useScrollReveal() {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.dataset["motion"] = "on";
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-shown");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.06 },
    );
    for (const node of Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"))) observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return rootRef;
}

export function PlatformLanding() {
  const cookies = useCookiePreferencesDialog();
  const rootRef = useScrollReveal();

  return (
    <div className="landing" ref={rootRef}>
      <header className="landing-header">
        <div className="landing-shell landing-header-inner">
          <a href="#top" className="landing-logo-link" aria-label="COSS.life home">
            <CossLogo />
          </a>
          <nav className="landing-nav" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#plans">Plans</a>
            <a href="#faq">Questions</a>
          </nav>
          <div className="landing-actions">
            <Link to="/login" className="landing-btn landing-btn-ghost landing-btn-compact">
              Sign in
            </Link>
            <Link to="/get-started" className="landing-btn landing-btn-primary landing-btn-compact">
              Request a portal
            </Link>
          </div>
        </div>
      </header>

      <main id="top">
        {/* 1. Split hero: words left, the product's own screen right. */}
        <section className="landing-hero">
          <div className="landing-shell landing-hero-grid">
            <div data-reveal>
              <p className="landing-eyebrow">
                <ShieldCheck size={14} strokeWidth={stroke} aria-hidden />
                Built for churches in the Philippines
              </p>
              <h1 className="landing-h1">
                One system for the whole church week.
              </h1>
              <p className="landing-lede">
                Membership, Sunday lineups, QR check-in, offering and pastoral follow-up in one place -
                so your secretariat stops rebuilding the same list in five different files.
              </p>
              <div className="landing-cta-row">
                <Link to="/get-started" className="landing-btn landing-btn-primary landing-btn-lg">
                  Request your church portal
                  <ArrowRight className="landing-btn-icon" strokeWidth={stroke} aria-hidden />
                </Link>
                <DemoButton label="View live demo" />
              </div>
              <p className="landing-trust">
                <span><Check size={14} strokeWidth={stroke} aria-hidden /> No card needed to look around</span>
                <span><Check size={14} strokeWidth={stroke} aria-hidden /> Your own address on coss.life</span>
              </p>
            </div>

            {/* The bold move: on a wide screen this panel breaks past the hero's right edge. */}
            <div className="landing-mock-wrap" data-reveal>
              <div
                className="landing-mock"
                role="img"
                aria-label="A sample COSS.life dashboard: a sidebar of modules, four counters for members, attendance, ministries and upcoming events, this Sunday's ministry lineup with readiness badges, and the week's giving."
              >
                <div className="mock-bar">
                  <span className="mock-dots" aria-hidden><i /><i /><i /></span>
                  <span className="mock-url">grace.coss.life</span>
                </div>
                <div className="mock-body">
                  <div className="mock-side" aria-hidden>
                    <span className="mock-side-brand">
                      <CossMark className="mock-side-mark" label="" />
                      Grace
                    </span>
                    <span className="mock-side-item is-on"><LayoutDashboard size={13} strokeWidth={stroke} /> Dashboard</span>
                    <span className="mock-side-item"><Users size={13} strokeWidth={stroke} /> Membership</span>
                    <span className="mock-side-item"><QrCode size={13} strokeWidth={stroke} /> Attendance</span>
                    <span className="mock-side-item"><CalendarCheck size={13} strokeWidth={stroke} /> Events</span>
                    <span className="mock-side-item"><Wallet size={13} strokeWidth={stroke} /> Finance</span>
                  </div>
                  <div className="mock-main" aria-hidden>
                    <p className="mock-greeting">Good morning, Pastor</p>
                    <p className="mock-date">Sunday, 8:00 AM service</p>
                    <div className="mock-kpis">
                      <span className="mock-kpi"><i>Members</i><b>412</b></span>
                      <span className="mock-kpi"><i>Checked in</i><b>286</b></span>
                      <span className="mock-kpi"><i>Ministries</i><b>9</b></span>
                      <span className="mock-kpi"><i>Lineups ready</i><b>7/9</b></span>
                    </div>
                    <div className="mock-block">
                      <p className="mock-block-title">This Sunday&rsquo;s lineup</p>
                      <span className="mock-row"><i>Worship</i><em className="is-ready">Ready</em></span>
                      <span className="mock-row"><i>Tech &amp; media</i><em className="is-ready">Ready</em></span>
                      <span className="mock-row"><i>Ushers</i><em className="is-wait">2 open</em></span>
                    </div>
                    <div className="mock-block">
                      <p className="mock-block-title">Giving this week</p>
                      <span className="mock-bar-track"><i style={{ width: "72%" }} /></span>
                      <p className="mock-foot">Tithes and offerings counted by two pairs, sealed and handed over.</p>
                    </div>
                  </div>
                </div>
              </div>
              <p className="landing-mock-note">Sample screen from the demo church.</p>
            </div>
          </div>
        </section>

        {/* 2. How it works, three numbered steps. */}
        <section id="how" className="landing-section landing-section-alt">
          <div className="landing-shell">
            <div className="landing-head" data-reveal>
              <p className="landing-kicker">How it works</p>
              <h2 className="landing-h2">From a request to a Sunday that runs itself</h2>
            </div>
            <ol className="landing-steps">
              {steps.map((step) => (
                <li key={step.n} className="landing-step lift" data-reveal>
                  <span className="landing-step-n">{step.n}</span>
                  <h3 className="landing-h3">{step.title}</h3>
                  <p className="landing-body">{step.body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 3. Features in an uneven 5/7 grid. */}
        <section id="features" className="landing-section">
          <div className="landing-shell">
            <div className="landing-head" data-reveal>
              <p className="landing-kicker">What is inside</p>
              <h2 className="landing-h2">The work of a church office, in one system</h2>
              <p className="landing-lede">
                Each part below is a real screen you can open in the demo - not a roadmap item.
              </p>
            </div>
            <div className="landing-features">
              {features.map(({ icon: Icon, title, body, span }) => (
                <article key={title} className={`landing-feature lift landing-span-${span}`} data-reveal>
                  <span className="landing-feature-icon"><Icon size={18} strokeWidth={stroke} aria-hidden /></span>
                  <h3 className="landing-h3">{title}</h3>
                  <p className="landing-body">{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 4. Plans. No price is printed because none has been set. */}
        <section id="plans" className="landing-section landing-section-alt">
          <div className="landing-shell">
            <div className="landing-head" data-reveal>
              <p className="landing-kicker">Plans</p>
              <h2 className="landing-h2">Shape it around your church</h2>
              <p className="landing-lede">
                Every church is quoted individually after we see how many services, ministries and
                branches you run. Request a portal and we will walk through it with you.
              </p>
            </div>
            <div className="landing-plans">
              {plans.map((plan) => (
                <article
                  key={plan.name}
                  className={`landing-plan lift ${plan.featured ? "is-featured" : ""}`}
                  data-reveal
                >
                  <h3 className="landing-h3">{plan.name}</h3>
                  <p className="landing-plan-who">{plan.who}</p>
                  <ul className="landing-plan-list">
                    {plan.items.map((item) => (
                      <li key={item}>
                        <Check size={15} strokeWidth={stroke} aria-hidden />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <Link to="/get-started" className="landing-plan-cta">
                    Request this
                    <ChevronRight size={15} strokeWidth={stroke} aria-hidden />
                  </Link>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 5. Questions. */}
        <section id="faq" className="landing-section">
          <div className="landing-shell landing-faq-shell">
            <div className="landing-head" data-reveal>
              <p className="landing-kicker">Questions</p>
              <h2 className="landing-h2">The things churches ask us first</h2>
            </div>
            <div className="landing-faq" data-reveal>
              {faqs.map((item) => (
                <details key={item.q} className="landing-faq-item">
                  <summary>
                    {item.q}
                    <ChevronRight size={16} strokeWidth={stroke} aria-hidden className="landing-faq-chev" />
                  </summary>
                  <p className="landing-body">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Closing band. */}
        <section className="landing-closing">
          <div className="landing-shell landing-closing-inner" data-reveal>
            <div>
              <h2 className="landing-closing-title">Ready to see your church in it?</h2>
              <p className="landing-closing-lede">
                Open the demo with sample records, or request a portal and we will set your church up with you.
              </p>
            </div>
            <div className="landing-cta-row">
              <Link to="/get-started" className="landing-btn landing-btn-primary landing-btn-lg">
                Request your church portal
                <ArrowRight className="landing-btn-icon" strokeWidth={stroke} aria-hidden />
              </Link>
              <DemoButton label="Open the demo" />
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-shell landing-footer-inner">
          <div className="landing-footer-brand">
            <CossLogo className="landing-logo-footer" />
            <p className="landing-footer-note">
              A shared operations system for local churches, with every church&rsquo;s records kept apart.
            </p>
          </div>
          <nav className="landing-footer-links" aria-label="Footer">
            <Link to="/get-started">Request a portal</Link>
            <Link to="/login">Sign in</Link>
            <Link to="/terms">Terms</Link>
            <Link to="/privacy">Privacy</Link>
            <CookiePreferencesLink onOpen={cookies.openDialog} />
          </nav>
        </div>
        <div className="landing-shell landing-footer-legal">
          <span>&copy; 2026 COSS.life &middot; Church Operations System</span>
          <span className="landing-footer-lock">
            <Lock size={12} strokeWidth={stroke} aria-hidden /> Served over HTTPS, church records kept per tenant
          </span>
        </div>
      </footer>
      {/*
        Structured data a search engine can read: what the product is, and the
        questions answered further up the page. It is generated from the same lists
        the page draws from, so the two cannot drift apart.
      */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqStructuredData) }}
      />
      <CookiePreferences {...cookies.props} />
    </div>
  );
}
