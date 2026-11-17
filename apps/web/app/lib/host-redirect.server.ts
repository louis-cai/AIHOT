// One hostname serves the site. A request that arrives under a hostname the site used to answer to
// gets a permanent redirect to the same path and query on the canonical host — before any route,
// static file, api proxy or the /tg click log sees it, because the hop must keep everything the
// address carried. SITE_URL names the canonical origin; see DOMAIN_FLIP.md.
import { SITE } from "@aihot/site";

/**
 * Hostnames that served the site before the move to SITE_URL. www.<canonical host> folds into the
 * canonical host as well (one address per page), so it needs no entry here.
 */
const PREVIOUS_HOSTS = ["radar.everythingisok.top", "www.radar.everythingisok.top"];

/**
 * The canonical origin without a trailing slash. Read per request, not once at import: the web
 * server loads the root .env after its own imports, and tests start it with their own SITE_URL.
 */
export function canonicalOrigin(): string {
  return (process.env.SITE_URL || SITE.defaultUrl).replace(/\/+$/, "");
}

/** A Host header without its port, lowercased; null when the request named no host. */
function bareHost(header: string | undefined): string | null {
  const host = (header ?? "").trim().toLowerCase();
  if (!host) return null;
  // Only a trailing :port is a port: an IPv6 literal ends in "]" and keeps its inner colons.
  return host.startsWith("[") ? host.replace(/\](:\d+)?$/, "]") : host.replace(/:\d+$/, "");
}

/** The path and query the request asked for, exactly as they must appear after the hop. */
function pathAndQuery(rawUrl: string): string {
  // An origin-form target is a path even when it starts with //, not a new URL authority.
  const url = new URL(rawUrl.startsWith("/") ? `http://host${rawUrl}` : rawUrl, "http://host");
  return `${url.pathname}${url.search}`;
}

/**
 * Where a request under a previous hostname must go, or null when it is already on the canonical
 * host (or names neither). An unreadable SITE_URL means no redirect: a broken target address must
 * not take every visitor with it.
 */
export function hostRedirectLocation(rawUrl: string, hostHeader: string | undefined, canonical = canonicalOrigin()): string | null {
  const host = bareHost(hostHeader);
  if (!host) return null;
  let canonicalHost: string;
  try {
    canonicalHost = new URL(canonical).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (!canonicalHost || host === canonicalHost) return null;
  if (host !== `www.${canonicalHost}` && !PREVIOUS_HOSTS.includes(host)) return null;
  return `${canonical}${pathAndQuery(rawUrl)}`;
}
