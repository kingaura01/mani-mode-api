const express = require("express");
const path = require("path");
const apiRoutes = require("./api");

const app = express();
const PORT = process.env.PORT || 3000;
const SERVICE = "mani-mode-api";
const VERSION = "1.0.0";
const DEVELOPER = "Mani Mode";

app.disable("x-powered-by");
app.use(express.json());

// Health check — same style as Mani's bot.
app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: SERVICE, version: VERSION, developer: DEVELOPER });
});

// Docs homepage.
app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "index.html"));
});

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
