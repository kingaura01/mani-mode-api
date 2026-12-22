// Mani Mode APIs proxy — all 135 endpoints under /api/mani/* (legacy /api/silent alias kept)
// Server key (env PAKIDEV_API_KEY) se sab bina key FREE use karte hain.
// User chahe to apni key (x-api-key header ya ?key=) de kar override kar sakta hai.
const express = require("express");
const router = express.Router();
const UPSTREAM = "https://api.pakidev.com/v1";
const DEVELOPER = "Muhammad Suleman (Mani Mode)";
const ENDPOINTS = ["health", "age", "ai", "aiimage", "aio", "animal", "anime", "anydrama", "apple", "applemusic", "audiomack", "bancheck", "bilibili", "books", "capcut", "channelreact", "clone", "clone/status", "color", "country", "cricket", "crypto", "curl", "currency", "dev2", "devtools", "dictionary", "dns", "dramabox", "dramaboxshare", "dramafren", "emailcheck", "emoji", "facebook", "fakedata", "fancytext", "flextv", "flickreels", "football", "gameid", "gdrive", "github", "github2", "githubinfo", "goodshort", "image", "instagram", "internetarchive", "ipinfo", "iptv", "joke", "keys", "lyrics", "lyrics2", "maker", "manga", "mediafire", "meme", "moboreels", "moviebox", "moviebox/cartoons", "moviebox/detail", "moviebox/download", "moviebox/dubs", "moviebox/episodes", "moviebox/filter", "moviebox/home", "moviebox/seasons", "moviebox/similar", "moviebox/stream", "moviebox/subtitles", "moviebox/suggest", "moviebox/trending", "news", "npm", "ocr", "password", "pdf", "pininfo", "pinterest", "prayertimes", "proxy", "pypi", "qr", "quran", "random", "recipe", "rednote", "reelshort", "roman", "screenrecord", "screenshot", "senthamil", "shorten", "shortmax", "scraper", "sitekey", "snapchat", "snapinfo", "sports", "spotify", "ssl", "stalker", "stats", "status", "subdomains", "telegram", "tempmail", "tempmail/domains", "tempnumber", "tginfo", "threads", "tiktok", "timezone", "tools", "tr2", "translate", "ttinfo", "tts", "tts2", "tv", "twitchinfo", "twitter", "usage", "voices", "wachannel", "wallpaper", "weather", "whois", "wikipedia", "xhs", "xinfo", "youtube", "ytinfo", "yttranscript"];


const KEY_HELP =
  "Ye API sab ke liye FREE hai, koi key nahi chahiye — seedha /api/mani/<endpoint> call karein. " +
  "No key needed: just call /api/mani/<endpoint>. (Optional: apni key x-api-key header ya ?key= se de sakte hain.)";
function serverKey() { return (process.env.PAKIDEV_API_KEY || "").trim(); }

// Simple per-IP rate limit taake koi ek user server ko spam na kare.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 300;
}

// Speed: safe, same-answer GETs cache hote hain (memory + Vercel CDN headers).
// Random/personal endpoints (joke, tempmail generate/inbox, news...) cache NAHI hote.
const CACHE_TTL = {
  "tempmail/domains": 600,
  voices: 3600,
  translate: 3600,
  dictionary: 3600,
  country: 3600,
  timezone: 3600,
  fancytext: 3600,
  roman: 3600,
  age: 3600,
  health: 30,
};
const cache = new Map();
function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) { cache.delete(key); return null; }
  return hit;
}
function cacheSet(key, entry, ttlSec) {
  if (cache.size > 500) cache.clear();
  cache.set(key, { ...entry, expires: Date.now() + ttlSec * 1000 });
}

function userKey(req) {
  const h = req.headers["x-api-key"];
  if (h && String(h).trim()) return String(h).trim();
  if (req.query && req.query.key) return String(req.query.key).trim();
  return "";
}


function cleanBranding(value) {
  if (typeof value === "string") {
    return value.replace(/SILENT TECH/g, "Mani Mode").replace(/SILENT APIs/g, "Mani Mode APIs").replace(/SILENT API/g, "Mani Mode API");
  }
  if (Array.isArray(value)) return value.map(cleanBranding);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = k === "owner" ? "Mani Mode" : cleanBranding(v);
    return out;
  }
  return value;
}

router.get("/", (req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300, stale-while-revalidate=600");
  res.json({
    status: true,
    developer: DEVELOPER,
    result: {
      name: "Mani Mode APIs (135 endpoints, free for everyone)",
      free: true,
      key_required: false,
      configured: !!serverKey(),
      usage:
        "/api/mani/<endpoint>?<params> — koi key nahi chahiye, sab ke liye free. Same path/params as upstream /v1/<endpoint>",
      examples: [
        "/api/mani/youtube?url=https://youtu.be/J0T5c7NWEzk",
        "/api/mani/tiktok?url=https://www.tiktok.com/@user/video/123",
        "/api/mani/bancheck?number=+923001234567",
        "/api/mani/translate?text=Hello&to=ur",
        "/api/mani/tempmail/domains",
        "POST /api/mani/tts  {\"text\":\"Hello\",\"voice_id\":\"alba\"}",
      ],
      endpoints_count: ENDPOINTS.length,
      endpoints: ENDPOINTS.map((n) => "/api/mani/" + n + ""),
      note: KEY_HELP,
    },
  });
});

router.all("/*", async (req, res) => {
  const sub0 = req.path.replace(/^\/+/, "");
  if (sub0 === "health") {
    const hit = cacheGet("health");
    if (hit) {
      res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30, stale-while-revalidate=60");
      res.setHeader("X-Mani-Cache", "HIT");
      return res.status(hit.status).type("application/json").send(hit.buf);
    }
    try {
      const up = await fetch("https://api.pakidev.com/health", { signal: AbortSignal.timeout(15000) });
      const hb = Buffer.from(await up.arrayBuffer());
      let out = hb;
      try { out = Buffer.from(JSON.stringify(cleanBranding(JSON.parse(hb.toString("utf8"))))); } catch (e) {}
      if (up.status === 200) cacheSet("health", { status: 200, buf: out }, CACHE_TTL.health);
      res.setHeader("Cache-Control", "public, max-age=30, s-maxage=30, stale-while-revalidate=60");
      res.setHeader("X-Mani-Cache", "MISS");
      return res.status(up.status).type("application/json").send(out);
    } catch (err) {
      return res.status(502).json({ status: false, developer: DEVELOPER, error: err.message });
    }
  }
  const ownKey = userKey(req);
  const key = ownKey || serverKey();
  if (!key) {
    return res.status(503).json({
      status: false,
      developer: DEVELOPER,
      configured: false,
      error: "Server key abhi set nahi hai, thodi dair mein dobara try karein. " + KEY_HELP,
    });
  }
  if (rateLimited(req.ip || "unknown")) {
    return res.status(429).json({ status: false, developer: DEVELOPER, error: "Rate limit — 1 minute mein dobara try karein." });
  }
  const subPath = req.path.replace(/^\/+/, "");
  if (!subPath || subPath.includes("..")) {
    return res.status(400).json({ status: false, developer: DEVELOPER, error: "Endpoint path dein, maslan /api/mani/youtube?url=..." });
  }
  // ?key= upstream ko nahi bhejna — key sirf x-api-key header mein jati hai.
  const params = new URL(req.originalUrl, "http://x").searchParams;
  params.delete("key");
  const qs = params.toString();
  const upstreamPath = subPath === "scraper" ? "silentscraper" : subPath;
  const url = `${UPSTREAM}/${upstreamPath}${qs ? "?" + qs : ""}`;
  // Cache sirf safe GET + bina apni key ke (apni key wala response private rehta hai).
  const ttl = req.method === "GET" && !ownKey ? CACHE_TTL[subPath] : 0;
  const cacheKey = ttl ? url : "";
  if (ttl) {
    const hit = cacheGet(cacheKey);
    if (hit) {
      if (hit.ct) res.setHeader("content-type", hit.ct);
      res.setHeader("Cache-Control", `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=600`);
      res.setHeader("X-Mani-Cache", "HIT");
      return res.status(hit.status).send(hit.buf);
    }
  }
  const headers = { "x-api-key": key, accept: req.headers.accept || "*/*" };
  let body;
  if (!["GET", "HEAD"].includes(req.method)) {
    if (Buffer.isBuffer(req.body) && req.body.length) {
      body = req.body;
      if (req.headers["content-type"]) headers["content-type"] = req.headers["content-type"];
    } else if (req.body && Object.keys(req.body).length) {
      body = JSON.stringify(req.body);
      headers["content-type"] = "application/json";
    }
  }
  try {
    const upstream = await fetch(url, { method: req.method, headers, body, redirect: "follow", signal: AbortSignal.timeout(25000) });
    let buf = Buffer.from(await upstream.arrayBuffer());
    const ct = upstream.headers.get("content-type");
    if (ct && ct.includes("application/json")) {
      try { buf = Buffer.from(JSON.stringify(cleanBranding(JSON.parse(buf.toString("utf8"))))); } catch (e) {}
    }
    if (ct) res.setHeader("content-type", ct);
    const cd = upstream.headers.get("content-disposition");
    if (cd) res.setHeader("content-disposition", cd);
    if (ttl && upstream.status === 200 && buf.length < 512000) {
      cacheSet(cacheKey, { status: 200, buf, ct }, ttl);
      res.setHeader("Cache-Control", `public, max-age=${ttl}, s-maxage=${ttl}, stale-while-revalidate=600`);
      res.setHeader("X-Mani-Cache", "MISS");
    } else {
      res.setHeader("Cache-Control", "no-store");
    }
    res.status(upstream.status).send(buf);
  } catch (err) {
    res.status(502).json({ status: false, developer: DEVELOPER, error: "Upstream Mani Mode API tak request nahi gayi: " + err.message });
  }
});

module.exports = router;
