// Stand-in for the framework's request helpers when server code is run from a
// script instead of a browser request.
//
// The seeding script signs in for real — it writes a session row and mints the
// same signed token a browser receives — and hands that token to this stand-in.
// So every permission check inside the server functions runs exactly as it does
// in production: nothing is bypassed, the script simply arrives already signed
// in as the demo church's administrator.
let sessionToken = "";
let origin = "https://demo.coss.life";

export function useSession(token, host = "demo.coss.life") {
  sessionToken = token;
  origin = `https://${host}`;
}

export function getCookie(name) {
  if (name === "ccos_session") return sessionToken || undefined;
  return undefined;
}

export function getCookies() {
  return sessionToken ? { ccos_session: sessionToken } : {};
}

export function setCookie() {}

export function deleteCookie() {}

export function getRequest() {
  const headers = new Headers({ origin, host: origin.replace("https://", "") });
  if (sessionToken) headers.set("x-ccos-session", sessionToken);
  return new Request(`${origin}/`, { headers });
}

export function getRequestHeader(name) {
  return getRequest().headers.get(name) ?? undefined;
}

export function getRequestIP() {
  return "127.0.0.1";
}

export function setResponseHeader() {}

export function setResponseStatus() {}
