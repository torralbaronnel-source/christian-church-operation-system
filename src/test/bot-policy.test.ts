// Who gets in, and who is turned away before reaching a route.
//
// The point of these tests is not that a list matches itself. It is the two things
// that decide whether this guard is safe to run in production:
//
//   1. it never refuses a real visitor — a browser, a phone, a privacy tool that
//      strips the name, our own health check, a script a church volunteer wrote;
//   2. a crawler's name buys a read and nothing else, so borrowing "Googlebot" to
//      post a sign-in attempt gains nothing.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BAD_BOT_MESSAGE,
  CRAWLER_WRITE_MESSAGE,
  badBotNames,
  botRefuses,
  botVerdict,
  goodBotNames,
} from "@/lib/bot-policy-directory";
import { botRefusal } from "@/lib/bot-guard.server";

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

function verdict(userAgent: string | null | undefined, method = "GET") {
  return botVerdict({ userAgent, method });
}

describe("a real person is never turned away", () => {
  it("lets an ordinary browser through, and calls it a person", () => {
    expect(verdict(CHROME_UA)).toMatchObject({ kind: "person", refuse: false });
  });

  it("lets a phone through", () => {
    const iphone =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
    expect(verdict(iphone).refuse).toBe(false);
  });

  it("lets a request with no name given through, rather than guessing", () => {
    // A browser always sends one, but stripping it is a legitimate privacy
    // choice, and our own health check and probes send nothing. Refusing here
    // would refuse real people and would not stop a bot that simply lies.
    for (const empty of [null, undefined, "", "   "]) {
      expect(verdict(empty)).toMatchObject({ kind: "unstated", refuse: false });
    }
  });

  it("does not treat a scripting library as a bot", () => {
    // `curl`, `wget` and `python-requests` are how people write their own
    // integrations. What protects against a script gone wrong is the counter,
    // not its name.
    for (const agent of ["curl/8.4.0", "Wget/1.21.4", "python-requests/2.31.0", "Go-http-client/2.0"]) {
      expect(verdict(agent).refuse).toBe(false);
    }
  });
});

describe("the crawlers we want are let in", () => {
  it("lets every listed crawler read", () => {
    // A loop, not a spot check: an entry with a typo in it would never match a
    // real caller, and would quietly stop a search engine indexing the site.
    for (const name of goodBotNames) {
      const result = verdict(`Mozilla/5.0 (compatible; ${name}/2.1; +http://example.com/bot)`, "GET");
      expect(result, name).toMatchObject({ kind: "good", refuse: false });
    }
  });

  it("lets a link preview read, which is what makes a shared link show a card", () => {
    expect(verdict("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)").refuse).toBe(false);
    expect(verdict("Twitterbot/1.0").refuse).toBe(false);
    expect(verdict("WhatsApp/2.23.20.0").refuse).toBe(false);
  });

  it("lets an uptime monitor read the health check", () => {
    expect(verdict("UptimeRobot/2.0").refuse).toBe(false);
  });

  it("ignores the case the name is written in", () => {
    expect(verdict("GoogleBot/2.1", "GET").kind).toBe("good");
    expect(verdict("BINGBOT/2.0", "GET").kind).toBe("good");
  });

  it("allows a read of any method that only reads", () => {
    for (const method of ["GET", "HEAD", "OPTIONS", "get"]) {
      expect(verdict("Googlebot/2.1", method).refuse, method).toBe(false);
    }
  });
});

describe("a crawler's name buys a read and nothing else", () => {
  it("refuses a crawler name used to write", () => {
    // Googlebot never signs in and never posts a prayer request. A request
    // wearing that name and trying to POST is somebody borrowing the name —
    // which is exactly the password-guessing shape worth refusing.
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
      expect(verdict("Googlebot/2.1", method), method).toMatchObject({
        kind: "bad",
        refuse: true,
        reason: CRAWLER_WRITE_MESSAGE,
      });
    }
  });

  it("says the real reason rather than pretending the caller was noisy", () => {
    expect(CRAWLER_WRITE_MESSAGE).toContain("does not sign in");
    expect(CRAWLER_WRITE_MESSAGE.endsWith(".")).toBe(true);
  });
});

describe("tools that are never a visitor are refused", () => {
  it("refuses every listed tool, whatever case it arrives in", () => {
    for (const name of badBotNames) {
      expect(verdict(`${name.toUpperCase()}/1.0`).refuse, name).toBe(true);
      expect(verdict(`${name}/1.0`, "GET").refuse, name).toBe(true);
    }
  });

  it("refuses a scanner that names itself", () => {
    expect(verdict("sqlmap/1.7.2#stable (https://sqlmap.org)")).toMatchObject({
      kind: "bad",
      refuse: true,
      reason: BAD_BOT_MESSAGE,
    });
  });

  it("refuses a door-hunting scanner on a page request too, not only on the API", () => {
    expect(verdict("Mozilla/5.0 (compatible; Nikto/2.1.6)", "GET").refuse).toBe(true);
  });

  it("names the tool in the log line rather than saying 'a bot'", () => {
    // Whoever reads the worker log later should see which tool it was.
    expect(verdict("Nikto/2.1.6").label).toContain("nikto");
  });
});

describe("one question, asked the same way everywhere", () => {
  it("agrees with the verdict helper", () => {
    expect(botRefuses("Googlebot/2.1", "GET")).toBe(false);
    expect(botRefuses("Googlebot/2.1", "POST")).toBe(true);
    expect(botRefuses("sqlmap/1.7", "GET")).toBe(true);
    expect(botRefuses(CHROME_UA, "POST")).toBe(false);
    expect(botRefuses(null, "GET")).toBe(false);
  });
});

describe("the refusal itself", () => {
  function request(userAgent: string | null, method = "GET", path = "/api/public/pass") {
    const headers = new Headers();
    if (userAgent !== null) headers.set("user-agent", userAgent);
    return new Request(`https://demo.coss.life${path}`, { method, headers });
  }

  it("turns a scanner away with a plain sentence, not an empty page", async () => {
    const refused = botRefusal(request("sqlmap/1.7.2"));
    expect(refused).not.toBeNull();
    expect(refused!.status).toBe(403);
    await expect(refused!.text()).resolves.toBe(BAD_BOT_MESSAGE);
  });

  it("turns a borrowed crawler name away on a write", async () => {
    const refused = botRefusal(request("Googlebot/2.1", "POST", "/api/auth/login"));
    expect(refused!.status).toBe(403);
    await expect(refused!.text()).resolves.toBe(CRAWLER_WRITE_MESSAGE);
  });

  it("marks the refusal so it can never be kept or filed as the page", () => {
    const refused = botRefusal(request("nikto"));
    expect(refused!.headers.get("cache-control")).toBe("no-store");
    expect(refused!.headers.get("x-robots-tag")).toBe("noindex");
    expect(refused!.headers.get("content-type")).toContain("text/plain");
  });

  it("gets out of the way of a real visitor, a crawler reading, and the health check", () => {
    expect(botRefusal(request(CHROME_UA))).toBeNull();
    expect(botRefusal(request("Googlebot/2.1", "GET", "/platform"))).toBeNull();
    expect(botRefusal(request(null, "GET", "/api/health"))).toBeNull();
  });
});

describe("the files that tell good bots where to go", () => {
  // Read from the project root: under the jsdom environment `import.meta.url` is
  // not a file address, so a path is used instead.
  const robots = readFileSync(join(process.cwd(), "public", "robots.txt"), "utf8");
  const sitemap = readFileSync(join(process.cwd(), "public", "sitemap.xml"), "utf8");

  it("keeps crawlers off the signed-in portal and the API", () => {
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /finance");
    expect(robots).toContain("Disallow: /members");
  });

  it("keeps crawlers off a member's pass, whose address is the card's own secret", () => {
    expect(robots).toContain("Disallow: /q/");
  });

  it("points the crawler at the list of pages worth finding", () => {
    expect(robots).toContain("Sitemap: https://coss.life/sitemap.xml");
  });

  it("names only public pages in the sitemap, never a portal screen", () => {
    for (const page of ["https://coss.life/", "/platform", "/get-started", "/privacy", "/terms"]) {
      expect(sitemap).toContain(page);
    }
    for (const behindSignIn of ["/finance", "/members", "/attendance", "/users-roles", "/q/"]) {
      expect(sitemap).not.toContain(behindSignIn);
    }
  });
});
