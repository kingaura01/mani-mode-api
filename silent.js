// SILENT APIs (api.pakidev.com) proxy — all 135 upstream endpoints under /api/silent/*
// Har user apni FREE key khud lagata hai (x-api-key header ya ?key=) —
// server par koi key nahi rehti, sab ke liye free use.
const express = require("express");
const router = express.Router();
const UPSTREAM = "https://api.pakidev.com/v1";
const DEVELOPER = "Muhammad Suleman (Mani Mode)";

const KEY_HELP =
  "Apni free API key lagayein. Key lene ke liye https://api.pakidev.com/endpoints par Google se sign in karein — free key foran mil jati hai (1 key per Google account, koi card nahi). " +
  "Phir har request mein header lagayein: x-api-key: APKI_KEY — ya link ke akhir mein ?key=APKI_KEY jor dein. " +
  "Get your free key at https://api.pakidev.com/endpoints (Google sign-in), then send it as the x-api-key header or ?key=YOUR_KEY.";

// Simple per-IP rate limit taake koi ek user server ko spam na kare.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 120;
}

function userKey(req) {
  const h = req.headers["x-api-key"];
  if (h && String(h).trim()) return String(h).trim();
  if (req.query && req.query.key) return String(req.query.key).trim();
  return "";
}

router.get("/", (req, res) => {
  res.json({
    status: true,
    developer: DEVELOPER,
    result: {
      name: "Mani Mode API — SILENT APIs (135 endpoints, free for everyone)",
      free: true,
      key_required: "your own free key",
      get_free_key: "https://api.pakidev.com/endpoints — Google sign-in, free key foran milti hai",
      usage:
        "/api/silent/<endpoint>?<params>  header: x-api-key: APKI_KEY  (ya ?key=APKI_KEY) — same path/params as upstream /v1/<endpoint>",
      examples: [
        "/api/silent/youtube?url=https://youtu.be/J0T5c7NWEzk&key=APKI_KEY",
        "/api/silent/tiktok?url=https://www.tiktok.com/@user/video/123&key=APKI_KEY",
        "/api/silent/bancheck?number=+923001234567&key=APKI_KEY",
        "/api/silent/translate?text=Hello&to=ur&key=APKI_KEY",
        "/api/silent/tempmail/domains?key=APKI_KEY",
        "POST /api/silent/tts  header x-api-key: APKI_KEY  {\"text\":\"Hello\",\"voice_id\":\"alba\"}",
      ],
      note: "Server par koi key nahi hai — har user apni free key lagata hai, is liye sab ke liye free hai. " + KEY_HELP,
    },
  });
});

router.all("/*", async (req, res) => {
  const key = userKey(req);
  if (!key) {
    return res.status(401).json({
      status: false,
      developer: DEVELOPER,
      error: "API key missing hai. " + KEY_HELP,
    });
  }
  if (rateLimited(req.ip || "unknown")) {
    return res.status(429).json({ status: false, developer: DEVELOPER, error: "Rate limit — 1 minute mein dobara try karein." });
  }
  const subPath = req.path.replace(/^\/+/, "");
  if (!subPath || subPath.includes("..")) {
    return res.status(400).json({ status: false, developer: DEVELOPER, error: "Endpoint path dein, maslan /api/silent/youtube?url=...&key=APKI_KEY" });
  }
  // ?key= upstream ko nahi bhejna — key sirf x-api-key header mein jati hai.
  const params = new URL(req.originalUrl, "http://x").searchParams;
  params.delete("key");
  const qs = params.toString();
  const url = `${UPSTREAM}/${subPath}${qs ? "?" + qs : ""}`;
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
    const upstream = await fetch(url, { method: req.method, headers, body, redirect: "follow" });
    const buf = Buffer.from(await upstream.arrayBuffer());
    const ct = upstream.headers.get("content-type");
    if (ct) res.setHeader("content-type", ct);
    const cd = upstream.headers.get("content-disposition");
    if (cd) res.setHeader("content-disposition", cd);
    res.status(upstream.status).send(buf);
  } catch (err) {
    res.status(502).json({ status: false, developer: DEVELOPER, error: "Upstream SILENT API tak request nahi gayi: " + err.message });
  }
});

module.exports = router;
