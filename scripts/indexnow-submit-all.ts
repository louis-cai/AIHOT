// Submits every address the live sitemap lists to IndexNow, in its 10,000-URL batches. The daily
// seo.indexnow schedule (operations/indexnow) sends only what changed since the last accepted
// watermark, so a full inventory is a separate, deliberate run: after a domain move, or when the
// baseline has to be rebuilt. It prints one line per request with the HTTP status and the response
// body, so the run itself is the receipt. Host, key and key location come from the same config the
// site publishes with; no address is written by hand here.
import { config } from "@aihot/backend/config";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const BATCH = 10_000;
const UA = "IndieRadar-IndexNow/1.0";

if (!config.indexNowKey) throw new Error("INDEXNOW_KEY is not set: 32 hex characters, or nothing can be submitted");
const key = config.indexNowKey;
const host = new URL(config.siteUrl).host;
const keyLocation = `${config.siteUrl}/${key}.txt`;

const get = async (url: string) => {
  const res = await fetch(url, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${url} returned HTTP ${res.status}`);
  return res.text();
};

// The engine answers the key's own address only when INDEXNOW_KEY is set on the api process. Check it
// here: a key the engine does not serve makes every submission below fail for a reason the status
// alone does not show.
const served = (await get(keyLocation)).trim();
if (served !== key) throw new Error(`${keyLocation} serves "${served}", not the configured key`);

const sitemap = await get(`${config.siteUrl}/sitemap.xml`);
const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!.trim());
if (!listed.length) throw new Error(`${config.siteUrl}/sitemap.xml lists no <loc>`);
// Only this host's addresses: IndexNow rejects a list that mixes hosts under one key.
const urlList = listed.filter((url) => new URL(url).host === host);
if (urlList.length !== listed.length) throw new Error(`the sitemap names ${listed.length - urlList.length} addresses on another host`);

console.log(JSON.stringify({ sitemap: `${config.siteUrl}/sitemap.xml`, listed: listed.length, batches: Math.ceil(urlList.length / BATCH) }));
for (let i = 0; i < urlList.length; i += BATCH) {
  const batch = urlList.slice(i, i + BATCH);
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "content-type": "application/json; charset=utf-8", "user-agent": UA },
    body: JSON.stringify({ host, key, keyLocation, urlList: batch }),
    signal: AbortSignal.timeout(60_000),
  });
  console.log(JSON.stringify({ request: `${i / BATCH + 1}/${Math.ceil(urlList.length / BATCH)}`, urls: batch.length, status: res.status, body: await res.text() }));
  if (!res.ok) process.exitCode = 1;
}
