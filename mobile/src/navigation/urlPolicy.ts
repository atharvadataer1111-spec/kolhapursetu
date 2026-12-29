/**
 * Decides what happens to every URL the website tries to open.
 *
 * - The Kolhapur Setu origin (SITE_URL) loads inside the WebView.
 * - Other HTTPS sites open in the phone's browser.
 * - tel:, mailto:, sms: and geo: links go to the dialler, mail, SMS or maps app.
 * - Everything else is blocked. Plain HTTP is allowed ONLY for the site origin,
 *   and only when that origin is a local/private network address (the dev preview).
 */
import { SITE_URL } from "../config/site";

export type UrlDecision =
  | { action: "load" }
  | { action: "external"; url: string }
  | { action: "block"; url: string };

const HANDOFF_SCHEMES = new Set(["tel", "mailto", "sms", "geo"]);

/** "https://Example.org:443/x" -> "https://example.org:443". Null when not an http(s) URL. */
export function originOf(url: string): string | null {
  const m = /^(https?):\/\/([^/?#]+)/i.exec(url.trim());
  return m ? `${m[1].toLowerCase()}://${m[2].toLowerCase()}` : null;
}

function schemeOf(url: string): string | null {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(url.trim());
  return m ? m[1].toLowerCase() : null;
}

/** Loopback or RFC 1918 private address: reachable only on the local network. */
export function isPrivateNetworkHost(host: string): boolean {
  const h = host.replace(/:\d+$/, "").toLowerCase();
  if (h === "localhost" || /^127\./.test(h)) return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h)) return true;
  const m = /^172\.(\d{1,3})\./.exec(h);
  return !!m && Number(m[1]) >= 16 && Number(m[1]) <= 31;
}

export const SITE_ORIGIN = originOf(SITE_URL);

/** Why the configured SITE_URL is unusable, or null when it is fine. */
export function siteUrlProblem(): string | null {
  if (!SITE_ORIGIN) return `SITE_URL is not an http(s) address: ${SITE_URL}`;
  const host = SITE_ORIGIN.replace(/^https?:\/\//, "");
  if (SITE_ORIGIN.startsWith("http://") && !isPrivateNetworkHost(host)) {
    return `Plain HTTP is only allowed for a local network address, not ${SITE_ORIGIN}`;
  }
  return null;
}

export function isSiteUrl(url: string): boolean {
  return SITE_ORIGIN !== null && originOf(url) === SITE_ORIGIN;
}

export function decideUrl(url: string): UrlDecision {
  const scheme = schemeOf(url);
  if (url === "about:blank" || url === "about:srcdoc") return { action: "load" };
  if (isSiteUrl(url)) return { action: "load" };
  if (scheme === "https") return { action: "external", url };
  if (scheme && HANDOFF_SCHEMES.has(scheme)) return { action: "external", url };
  // http to any other origin, intent:, file:, data:, javascript:, unknown schemes.
  return { action: "block", url };
}
