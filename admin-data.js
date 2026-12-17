// Mani Mode API — admin-managed custom data.
// Existing API routes and response formats are untouched; this only adds
// /api/data (public) and /api/admin-data (password-protected writes).
// Developed by Muhammad Suleman (Mani Mode)
const express = require("express");
const crypto = require("crypto");

const router = express.Router();
const DEVELOPER = "Muhammad Suleman (Mani Mode)";
const PATHNAME = "mani-mode-api/admin-data.json";

function cors(req, res, next) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  return next();
}
function ok(res, result) {
  return res.json({ status: true, developer: DEVELOPER, result });
}
function fail(res, code, error) {
  return res.status(code).json({ status: false, developer: DEVELOPER, error });
}

async function blobClient() {
  return import("@vercel/blob");
}

async function readEntries() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  const { list } = await blobClient();
  const { blobs } = await list({ prefix: PATHNAME, limit: 1 });
  const blob = blobs.find((b) => b.pathname === PATHNAME);
  if (!blob) return [];
  const response = await fetch(blob.url, {
    headers: { authorization: "Bearer " + process.env.BLOB_READ_WRITE_TOKEN },
  });
  if (!response.ok) throw new Error("Data storage read nahi ho saka.");
  const data = await response.json();
  return Array.isArray(data.entries) ? data.entries : [];
}

async function writeEntries(entries) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    throw new Error("Data storage abhi connect nahi hai.");
  }
  const { put } = await blobClient();
  await put(
    PATHNAME,
    JSON.stringify({ entries, updatedAt: new Date().toISOString() }),
    {
      access: "private",
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    }
  );
}

function adminPassword() {
  return process.env.API_ADMIN_PASSWORD || "";
}
function sign(payload) {
  const secret = adminPassword() + "|" + (process.env.BLOB_READ_WRITE_TOKEN || "");
  return crypto.createHmac("sha256", secret).update(payload).digest("base64url");
}
function makeToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + 1000 * 60 * 60 * 12 })
  ).toString("base64url");
  return payload + "." + sign(payload);
}
function validToken(token) {
  if (!token || !adminPassword()) return false;
  const [payload, signature] = String(token).split(".");
  if (!payload || !signature) return false;
  const expected = sign(payload);
  if (signature.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString()).exp > Date.now();
  } catch {
    return false;
  }
}
function passwordOk(password) {
  const expected = adminPassword();
  if (!expected || !password) return false;
  const given = Buffer.from(String(password));
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}
function requireAdmin(req, res) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : (req.body || {}).token;
  if (!validToken(token)) {
    fail(res, 401, "Login required. Pehle admin panel se login karein.");
    return false;
  }
  return true;
}

function cleanKey(value) {
  return String(value || "").trim().toLowerCase();
}
function cleanData(value) {
  if (typeof value !== "string") return value === undefined ? "" : value;
  const text = value.trim();
  if ((text.startsWith("{") && text.endsWith("}")) || (text.startsWith("[") && text.endsWith("]"))) {
    try { return JSON.parse(text); } catch { return value; }
  }
  return value;
}
function cleanEntry(input, existing) {
  const key = cleanKey(input.key);
  const name = String(input.name || "").trim().slice(0, 160);
  if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(key)) {
    throw new Error("Key sirf choti English letters, numbers, - ya _ mein likhein. Example: my-data");
  }
  if (!name) throw new Error("Name required hai.");
  const data = cleanData(input.data);
  if (JSON.stringify(data).length > 50000) throw new Error("Data bohat bara hai.");
  const now = new Date().toISOString();
  return {
    id: existing ? existing.id : crypto.randomUUID(),
    key,
    name,
    data,
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };
}

// Public data endpoint — same response format as the tools API.
router.get("/data", cors, async (req, res) => {
  try {
    const entries = await readEntries();
    const key = cleanKey(req.query.key);
    if (key) {
      const entry = entries.find((item) => item.key === key);
      if (!entry) return fail(res, 404, "Is key ka data nahi mila: " + key);
      return ok(res, { entry });
    }
    return ok(res, { count: entries.length, entries });
  } catch (error) {
    return fail(res, 500, error.message || "Data read nahi ho saka.");
  }
});
router.get("/data/:key", cors, async (req, res) => {
  try {
    const entries = await readEntries();
    const key = cleanKey(req.params.key);
    const entry = entries.find((item) => item.key === key);
    if (!entry) return fail(res, 404, "Is key ka data nahi mila: " + key);
    return ok(res, { entry });
  } catch (error) {
    return fail(res, 500, error.message || "Data read nahi ho saka.");
  }
});

// Admin actions. Writes need the password login token.
router.post("/admin-data", cors, async (req, res) => {
  try {
    const body = req.body || {};
    if (body.action === "login") {
      if (!adminPassword()) {
        return fail(res, 503, "Admin password abhi set nahi hai. Pehle Vercel mein API_ADMIN_PASSWORD set karein.");
      }
      if (!passwordOk(body.password)) return fail(res, 401, "Wrong password");
      return ok(res, { token: makeToken() });
    }
    if (!requireAdmin(req, res)) return undefined;

    const entries = await readEntries();
    if (body.action === "list") {
      return ok(res, { count: entries.length, entries });
    }
    if (body.action === "save") {
      if (entries.length >= 500 && !body.entry?.id) {
        return fail(res, 400, "Data entries ki limit poori ho gayi hai.");
      }
      const input = body.entry || {};
      const existing = entries.find((item) => item.id === input.id) ||
        entries.find((item) => item.key === cleanKey(input.key));
      const entry = cleanEntry(input, existing);
      const duplicate = entries.find((item) => item.key === entry.key && item.id !== entry.id);
      if (duplicate) return fail(res, 400, "Ye key pehle se hai: " + entry.key);
      const next = existing
        ? entries.map((item) => (item.id === existing.id ? entry : item))
        : [entry, ...entries];
      await writeEntries(next);
      return ok(res, { entry, count: next.length, entries: next });
    }
    if (body.action === "delete") {
      const id = String(body.id || "");
      const key = cleanKey(body.key);
      const next = entries.filter((item) => item.id !== id && item.key !== key);
      if (next.length === entries.length) return fail(res, 404, "Delete karne wala data nahi mila.");
      await writeEntries(next);
      return ok(res, { deleted: true, count: next.length, entries: next });
    }
    return fail(res, 400, "Unknown action");
  } catch (error) {
    return fail(res, 400, error.message || "Request failed");
  }
});
router.options("/data", cors);
router.options("/admin-data", cors);

module.exports = router;
