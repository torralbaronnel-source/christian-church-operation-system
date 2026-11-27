import { describe, expect, it } from "vitest";
import { corsDecision } from "@/lib/api-cors-directory";
import { platformDomain } from "@/lib/platform-domain";

/**
 * CORS is the one rule that decides whether a stranger's page may read a
 * signed-in person's church data from another address. These pin the decision
 * itself: a trusted host is echoed, a stranger gets nothing.
 */
function call(origin?: string, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { ...extra };
  if (origin) headers["origin"] = origin;
  return new Request("https://api.coss.life/api/health", { headers });
}

describe("corsDecision", () => {
  const platform = platformDomain();

  it("sends no headers when the request carries no Origin", () => {
    // Same-origin and server-to-server calls are not cross-site, so nothing is
    // needed — and echoing nothing keeps the reply unreachable from a browser
    // that guessed an origin later.
    expect(corsDecision(call())).toEqual({ origin: null, credentials: false });
  });

  it("echoes the platform's own site", () => {
    expect(corsDecision(call(`https://${platform}`))).toEqual({
      origin: `https://${platform}`,
      credentials: true,
    });
  });

  it("echoes a church subdomain", () => {
    // Every church portal lives on `<slug>.<platform>`, so this is the ordinary
    // case: the portal calling the worker.
    const origin = `https://yesteam.${platform}`;
    expect(corsDecision(call(origin))).toEqual({ origin, credentials: true });
  });

  it("echoes the console host", () => {
    const origin = `https://dev.${platform}`;
    expect(corsDecision(call(origin))).toEqual({ origin, credentials: true });
  });

  it("echoes a church's own custom domain behind the proxy", () => {
    // A custom domain reaches the worker through Cloudflare, so the real host
    // arrives in x-forwarded-host rather than in the request URL.
    const origin = "https://church.example.org";
    const decision = corsDecision(
      call(origin, { "x-forwarded-host": "church.example.org", "x-forwarded-proto": "https" }),
    );
    expect(decision).toEqual({ origin, credentials: true });
  });

  it("sends nothing to a stranger's site", () => {
    // The defect this fixes: the old middleware echoed this back together with
    // Allow-Credentials, so this page could read a signed-in person's data.
    expect(corsDecision(call("https://evil.example"))).toEqual({
      origin: null,
      credentials: false,
    });
  });

  it("is not fooled by the platform domain used as a prefix", () => {
    // `coss.life.evil.example` contains the platform's name but is not ours.
    expect(corsDecision(call(`https://${platform}.evil.example`))).toEqual({
      origin: null,
      credentials: false,
    });
  });

  it("treats the scheme exactly as the write guard does", () => {
    // CORS must not be stricter or wider than `sameOrigin`, or a caller would be
    // allowed to write but not to read its own answer. `sameOrigin` matches the
    // trusted host without looking at the scheme — deliberately, because local
    // development runs on http://localhost and still calls the worker. So this
    // echoes, and that is the same trust the write guard already gives.
    expect(corsDecision(call(`http://${platform}`))).toEqual({
      origin: `http://${platform}`,
      credentials: true,
    });
  });

  it("refuses a forged Origin header that is not a URL", () => {
    expect(corsDecision(call("not-a-url"))).toEqual({ origin: null, credentials: false });
  });
});
