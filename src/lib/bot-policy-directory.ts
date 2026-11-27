// Who is asking, and whether we want them here.
//
// A user agent is a claim, not an identity: anybody can send "Googlebot". So this
// file is a **filter, not a fence**. It does the one thing a name can honestly do —
// let the crawlers we want in, and turn away the tools that are here to guess
// passwords, hunt for open doors, or copy the site. It is not what stops a flood,
// and it is not what stops a password guesser:
//
//   - a flood is absorbed by Cloudflare's own network before it reaches this
//     worker, and then counted by the request limiter
//     (`src/lib/rate-limit-directory.ts`) on the routes worth counting;
//   - password guessing is already counted per person and per address, five
//     wrong tries per quarter hour (`src/lib/password-throttle.server.ts`);
//   - a bot that sends a real browser's name is caught by those two counters,
//     because a counter does not care what you call yourself.
//
// Two rules keep this from ever hurting the church:
//
//   1. **A crawler name may only read.** Every good bot on the list is allowed
//      GET, HEAD and OPTIONS, and refused on a write. Googlebot never signs in
//      and never posts a prayer request, so a request wearing that name and
//      trying to POST is somebody borrowing the name — which is exactly the
//      password-guessing shape we care about.
//   2. **An unknown name is allowed.** Only the two lists below are decided.
//      Anything else — a browser, a phone, a script somebody wrote for their own
//      church, a privacy tool that strips the name, the health check — passes,
//      because refusing what we do not recognise would refuse real people, and
//      it would not stop a bot that simply lies about its name.

/** What kind of caller this looks like. `unstated` means "no name given". */
export type BotKind = "person" | "good" | "bad" | "unstated";

export interface BotVerdict {
  kind: BotKind;
  /** Who this is, in one line, for a log or for whoever reads this later. */
  label: string;
  /** True when the request must be refused. */
  refuse: boolean;
  /** Said to the caller. Only set when `refuse` is true. */
  reason?: string;
}

export const BAD_BOT_MESSAGE = "Automated requests are not allowed here.";

/**
 * Said when a crawler's name is used to do something a crawler never does.
 *
 * It names the real reason rather than pretending the caller was noisy: this is
 * an automated client trying to sign in or change a record.
 */
export const CRAWLER_WRITE_MESSAGE =
  "This address is a search engine's. It does not sign in or change records.";

/**
 * Crawlers and link previews we want.
 *
 * Search engines index the public pages, which is how a church is found. Link
 * previews are not SEO, but they are the share card: without them a pasted
 * coss.life link shows a blank rectangle in a chat. Uptime monitors read the
 * health check.
 *
 * Matched as a substring of the lowercased user agent, which is how these names
 * actually travel: `Mozilla/5.0 (compatible; Googlebot/2.1; +http://...)`.
 */
export const goodBotNames: string[] = [
  // Search indexes
  "googlebot",
  "google-inspectiontool",
  "googleother",
  "storebot-google",
  "feedfetcher-google",
  "adsbot-google",
  "mediapartners-google",
  "bingbot",
  "msnbot",
  "adidxbot",
  "duckduckbot",
  "duckduckgo",
  "yandexbot",
  "yandex.com/bots",
  "baiduspider",
  "applebot",
  "sogou",
  "seznambot",
  "slurp",
  "naver",
  // Link previews — the share card depends on these
  "facebookexternalhit",
  "facebookcatalog",
  "facebot",
  "twitterbot",
  "linkedinbot",
  "whatsapp",
  "telegrambot",
  "slackbot",
  "discordbot",
  "pinterest",
  "skypeuripreview",
  "embedly",
  // Monitors reading the health check
  "uptimerobot",
  "pingdom",
  "statuscake",
  "betteruptime",
  // Archives
  "archive.org_bot",
  "ia_archiver",
];

/**
 * Tools that are never a visitor.
 *
 * Kept deliberately short and specific. A name goes here only when it has no
 * honest reason to touch a church's website — vulnerability scanners, brute-force
 * clients, and bulk copiers. Generic libraries (`python-requests`, `curl`,
 * `wget`, `go-http-client`) are **not** here: they are how people write their own
 * integrations, and a church volunteer's script deserves the same door as a
 * browser. What protects against a script gone wrong is the counter, not its name.
 */
export const badBotNames: string[] = [
  // Vulnerability and door-hunting scanners
  "sqlmap",
  "nikto",
  "nmap",
  "masscan",
  "zmap",
  "zgrab",
  "nuclei",
  "wpscan",
  "acunetix",
  "netsparker",
  "appscan",
  "openvas",
  "arachni",
  "skipfish",
  "w3af",
  "whatweb",
  "metasploit",
  "dirbuster",
  "gobuster",
  "feroxbuster",
  "ffuf",
  "jorgee",
  // Brute-force clients
  "hydra",
  "brutus",
  "patator",
  "medusa",
  // Bulk copiers that ignore robots
  "scrapy",
  "httrack",
  "webcopier",
];

/** A request that may read, and that a crawler is allowed to make. */
function isReadMethod(method: string): boolean {
  const verb = method.toUpperCase();
  return verb === "GET" || verb === "HEAD" || verb === "OPTIONS";
}

/**
 * What we make of this request.
 *
 * `userAgent` is whatever the header held, or null/undefined when absent. The
 * method decides whether a crawler's name is being used for something a crawler
 * never does.
 */
export function botVerdict(input: {
  userAgent: string | null | undefined;
  method: string;
}): BotVerdict {
  const name = (input.userAgent ?? "").trim().toLowerCase();

  if (!name) {
    // A browser always sends one, so an empty name is unusual — but stripping it
    // is a legitimate privacy choice, and our own health check and tests send
    // nothing at all. Refusing here would refuse real people and prove nothing:
    // a bot that wants to hide simply picks a browser's name instead.
    return {
      kind: "unstated",
      label: "no name given",
      refuse: false,
    };
  }

  const bad = badBotNames.find((entry) => name.includes(entry));
  if (bad) {
    return {
      kind: "bad",
      label: `blocked tool (${bad})`,
      refuse: true,
      reason: BAD_BOT_MESSAGE,
    };
  }

  const good = goodBotNames.find((entry) => name.includes(entry));
  if (good) {
    if (!isReadMethod(input.method)) {
      return {
        kind: "bad",
        label: `crawler name ${good} on a write`,
        refuse: true,
        reason: CRAWLER_WRITE_MESSAGE,
      };
    }
    return {
      kind: "good",
      label: `crawler (${good})`,
      refuse: false,
    };
  }

  return { kind: "person", label: "a browser", refuse: false };
}

/**
 * Should this request be turned away before it reaches a route?
 *
 * One call, so the worker and any test ask the same question.
 */
export function botRefuses(userAgent: string | null | undefined, method: string): boolean {
  return botVerdict({ userAgent, method }).refuse;
}
