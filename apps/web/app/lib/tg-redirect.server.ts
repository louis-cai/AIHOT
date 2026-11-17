// The site's one measured exit: GET or HEAD /tg?src=<placement> appends a row to a CSV inside the
// repository and then redirects to the Telegram channel. No cookie, no script, no analytics vendor:
// the row is the whole measurement, and it is written before the reader leaves the site.
//
// Append-only by construction: every hit is one `appendFile` of one line, and the file is never
// rewritten or truncated. The header is created once, and losing that race is expected (EEXIST).
import { createHash } from "node:crypto";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";
import { SITE } from "@aihot/site";
import { logError } from "./errors.server.ts";

/** Inside the repository, outside the client build: data/ holds what the site records about itself. */
const DEFAULT_LOG = path.resolve(import.meta.dirname, "../../../../data/tg_clicks.csv");

/** Where rows go. Read per hit, because the web server loads .env after its imports (tests set it too). */
export function tgClicksLog(): string {
  return process.env.TG_CLICKS_LOG?.trim() || DEFAULT_LOG;
}

const HEADER = "at,src,referer,ip_hash,user_agent\n";
/** A src that names no placement still tells us the link exists somewhere unlabelled. */
const UNLABELLED = "unlabelled";
const UA_MAX = 120;
/** A referer is a page address; anything longer is not one, and the row stays small. */
const REFERER_MAX = 300;

let header: Promise<void> | null = null;

/** Writes the header once. `wx` loses the race safely when two first hits arrive together. */
function ensureLog(): Promise<void> {
  header ??= (async () => {
    const file = tgClicksLog();
    await mkdir(path.dirname(file), { recursive: true });
    try {
      await writeFile(file, HEADER, { flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  })().catch((error: unknown) => {
    // A rejected promise kept in `header` would stop every later write: clear it and report once.
    header = null;
    throw error;
  });
  return header;
}

/** One CSV field: quoted and doubled, so a referer with a comma or a quote cannot shift a column. */
function field(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** Header values arrive from the network: drop line breaks and tabs, then bound the length. */
function clean(value: string, max: number): string {
  return value.replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

/** The src label as written to the log: lowercase, a small alphabet, bounded, never empty. */
function label(src: string | null): string {
  const value = (src ?? "").trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "").slice(0, 40);
  return value || UNLABELLED;
}

function isLoopback(address: string): boolean {
  return address === "::1" || address === "::ffff:127.0.0.1" || address.startsWith("127.");
}

/**
 * The visitor's address as this process can see it. A forwarding header counts only from a proxy we
 * trust: with TRUST_PROXY the last X-Forwarded-For entry, and over loopback the local Cloudflare
 * tunnel's CF-Connecting-IP, which is the tunnel's own observation and not a stranger's claim.
 */
function clientAddress(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",").map((v) => v.trim()).filter(Boolean);
    if (forwarded.length) return forwarded[forwarded.length - 1]!;
  }
  const peer = req.socket.remoteAddress ?? "";
  if (isLoopback(peer)) {
    const cf = req.headers["cf-connecting-ip"];
    if (typeof cf === "string" && cf.trim()) return cf.trim();
  }
  return peer;
}

/** A stable pseudonym for one visitor: never the address itself, and never the full digest. */
function hashAddress(address: string): string {
  return createHash("sha256").update(address).digest("hex").slice(0, 16);
}

/** Appends one row, then redirects. Writes before the redirect so a click is never lost to a closed tab. */
export async function redirectToTelegram(req: IncomingMessage, res: ServerResponse, search: string, trustProxy: boolean): Promise<void> {
  const src = label(new URLSearchParams(search).get("src"));
  const row = [
    new Date().toISOString(),
    src,
    clean(String(req.headers.referer ?? ""), REFERER_MAX),
    hashAddress(clientAddress(req, trustProxy)),
    clean(String(req.headers["user-agent"] ?? ""), UA_MAX),
  ].map(field).join(",") + "\n";

  try {
    await ensureLog();
    await appendFile(tgClicksLog(), row, "utf8");
  } catch (error) {
    // A failed log write must not cost the conversion: redirect anyway, but never quietly.
    logError(error, { msg: "tg click log write failed", method: req.method, path: "/tg" });
  }

  res.writeHead(302, {
    Location: SITE.community.telegram,
    // The redirect is per-visitor and must reach this process every time, never a cache.
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
  });
  res.end();
}
