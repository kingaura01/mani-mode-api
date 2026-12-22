const express = require("express");
const path = require("path");
const apiRoutes = require("./api");
const toolsRoutes = require("./tools");
const adminDataRoutes = require("./admin-data");
const silentRoutes = require("./silent");

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = "mani-mode-api";
const VERSION = "1.0.0";
const DEVELOPER = "Mani Mode";

app.disable("x-powered-by");
// Mani Mode APIs proxy — raw body pehle taake POST/binary sahi forward ho.
app.use("/api/mani", express.raw({ type: "*/*", limit: "12mb" }), silentRoutes);
app.use("/api/silent", express.raw({ type: "*/*", limit: "12mb" }), silentRoutes);
app.use(express.json());

// Health check — same style as Mani's bot.
app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: SERVICE, version: VERSION, developer: DEVELOPER });
});

// Docs homepage.
app.get("/", (_req, res) => {
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800");
  res.sendFile(path.join(__dirname, "index.html"), { maxAge: 300000 });
});

app.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send("User-agent: *\nAllow: /\nSitemap: https://mani-mode-api.vercel.app/\n");
});

// Admin panel — King apna data khud add/edit/delete kar sakta hai.
app.get("/admin", (_req, res) => {
  res.sendFile(path.join(__dirname, "admin.html"));
});

// Data Checker — API data search karke saaf check karne ki website.
app.get("/check", (_req, res) => {
  res.sendFile(path.join(__dirname, "check.html"));
});

// Browser-safe bundled Blob upload client (no Node "crypto" import,
// jo phone browser mein "Failed to resolve module specifier" deta tha).
app.get("/admin/blob-client.mjs", (_req, res) => {
  res.type("application/javascript");
  res.setHeader("Cache-Control", "public, max-age=86400");
  res.sendFile(path.join(__dirname, "blob-client.mjs"));
});
app.use("/api", adminDataRoutes);

// Mani Mode Tools API — tools wale endpoints.
app.use("/api/tools", toolsRoutes);

// All API routes are FREE and OPEN — no token or key required.
app.use("/api", apiRoutes);

// 404 for unknown API routes.
app.use("/api", (_req, res) => {
  res.status(404).json({ status: false, Developer: DEVELOPER, error: "Endpoint not found. See the docs homepage for the full list." });
});

// On Vercel the app is used as a serverless function (no listen);
// locally and on Railway it listens as a normal server.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`${SERVICE} v${VERSION} running on port ${PORT}`);
  });
}

module.exports = app;
