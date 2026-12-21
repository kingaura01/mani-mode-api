// SILENT APIs (api.pakidev.com) proxy — all 99 upstream endpoints under /api/silent/*
// Upstream key stays server-side in env var PAKIDEV_API_KEY (never in code/chat).
const express = require("express");
const router = express.Router();
const UPSTREAM = "https://api.pakidev.com/v1";
const DEVELOPER = "Muhammad Suleman (Mani Mode)";

// Simple per-IP rate limit so the shared upstream key quota is not burned instantly.
const hits = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < 60000);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 60;
}

router.get("/", (_req, res) => {
  res.json({
    status: true,
    developer: DEVELOPER,
    result: {
      name: "Mani Mode API — SILENT APIs (99 endpoints)",
      configured: Boolean(process.env.PAKIDEV_API_KEY),
      usage: "/api/silent/<endpoint>?<params>  (same path/params as upstream /v1/<endpoint>)",
      examples: [
        "/api/silent/youtube?url=https://youtu.be/J0T5c7NWEzk",
        "/api/silent/tiktok?url=https://www.tiktok.com/@user/video/123",
        "/api/silent/bancheck?number=+923001234567",
        "/api/silent/translate?text=Hello&to=ur",
        "/api/silent/tempmail/domains",
        "POST /api/silent/tts  {\"text\":\"Hello\",\"voice_id\":\"alba\"}",
      ],
      note: process.env.PAKIDEV_API_KEY
        ? "Live — requests forward to SILENT APIs with the server key."
        : "Not configured yet — set PAKIDEV_API_KEY env var (key from api.pakidev.com Google sign-in) to activate.",
    },
  });
});

router.all("/*", async (req, res) => {
  const key = process.env.PAKIDEV_API_KEY;
  if (!key) {
    return res.status(503).json({
      status: false,
      developer: DEVELOPER,
      error: "SILENT APIs not configured yet. Server par PAKIDEV_API_KEY set karna baqi hai (api.pakidev.com par Google sign-in se free key milti hai).",
    });
  }
  if (rateLimited(req.ip || "unknown")) {
    return res.status(429).json({ status: false, developer: DEVELOPER, error: "Rate limit — 1 minute mein dobara try karein." });
  }
  const subPath = req.path.replace(/^\/+/, "");
  if (!subPath || subPath.includes("..")) {
    return res.status(400).json({ status: false, developer: DEVELOPER, error: "Endpoint path dein, maslan /api/silent/youtube?url=..." });
  }
  const qs = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
  const url = `${UPSTREAM}/${subPath}${qs}`;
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
