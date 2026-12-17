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
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-File-Name");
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
  const [a, b] = await Promise.all([
    list({ prefix: "mani-mode-api/admin-data/", limit: 100 }),
    list({ prefix: PATHNAME, limit: 1 }),
  ]);
  const blobs = [...a.blobs, ...b.blobs].sort(
    (x, y) => new Date(y.uploadedAt) - new Date(x.uploadedAt)
  );
  const blob = blobs[0];
  if (!blob) return [];
  const response = await fetch(blob.url + "?v=" + Date.now(), {
    cache: "no-store",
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
  const { put, list, del } = await blobClient();
  // Versioned pathname har dafa, taake purani cached list na aye.
  const pathname = "mani-mode-api/admin-data/admin-data-" + Date.now() + ".json";
  await put(
    pathname,
    JSON.stringify({ entries, updatedAt: new Date().toISOString() }),
    { access: "private", contentType: "application/json", cacheControlMaxAge: 60 }
  );
  try {
    const { blobs } = await list({ prefix: "mani-mode-api/admin-data/", limit: 100 });
    const old = blobs.filter((item) => item.pathname !== pathname);
    if (old.length) await del(old.map((item) => item.url));
  } catch {}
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
function requestToken(req) {
  const auth = req.headers.authorization || "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : ((req.body || {}).token || req.query.token || "");
}
function requireAdmin(req, res) {
  const token = requestToken(req);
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

function publicEntry(entry) {
  const copy = JSON.parse(JSON.stringify(entry));
  if (copy.data && typeof copy.data === "object") delete copy.data.blobPathname;
  return copy;
}
// Private data endpoint — admin login required, koi public data nahi.
router.get("/data", cors, async (req, res) => {
  if (!validToken(requestToken(req))) return fail(res, 401, "Login required. Pehle admin panel se login karein.");
  try {
    const entries = await readEntries();
    const key = cleanKey(req.query.key);
    if (key) {
      const entry = entries.find((item) => item.key === key);
      if (!entry) return fail(res, 404, "Is key ka data nahi mila: " + key);
      return ok(res, { entry: publicEntry(entry) });
    }
    return ok(res, { count: entries.length, entries: entries.map(publicEntry) });
  } catch (error) {
    return fail(res, 500, error.message || "Data read nahi ho saka.");
  }
});
router.get("/data/:key", cors, async (req, res) => {
  if (!validToken(requestToken(req))) return fail(res, 401, "Login required. Pehle admin panel se login karein.");
  try {
    const entries = await readEntries();
    const key = cleanKey(req.params.key);
    const entry = entries.find((item) => item.key === key);
    if (!entry) return fail(res, 404, "Is key ka data nahi mila: " + key);
    return ok(res, { entry: publicEntry(entry) });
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
      const removed = entries.filter((item) => item.id === id || item.key === key);
      const next = entries.filter((item) => item.id !== id && item.key !== key);
      if (next.length === entries.length) return fail(res, 404, "Delete karne wala data nahi mila.");
      await writeEntries(next);
      try {
        const { del } = await blobClient();
        for (const item of removed) {
          if (item.data && item.data.blobPathname) await del(item.data.blobPathname);
        }
      } catch {}
      return ok(res, { deleted: true, count: next.length, entries: next });
    }
    return fail(res, 400, "Unknown action");
  } catch (error) {
    return fail(res, 400, error.message || "Request failed");
  }
});

// File upload — file seedha API data mein add ho jati hai.
// Bari file browser se seedha Vercel Blob mein jati hai (direct client
// upload), serverless function se nahi guzarti, is liye limit 1 GB hai.
const MAX_FILE = 1024 * 1024 * 1024; // 1 GB
const MAX_FILE_LABEL = "1 GB";
function slugify(name) {
  return String(name || "file").toLowerCase().replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "file";
}
async function registerFile({ fileName, size, contentType, pathname, buffer }) {
  const key = slugify(fileName);
  const fileUrl = "https://mani-mode-api.vercel.app/api/file/" + key;
  const data = { type: "file", fileName, size, contentType, url: fileUrl, download: fileUrl, blobPathname: pathname };
  const lower = fileName.toLowerCase();
  let extraEntries = [];
  if (buffer && (lower.endsWith(".json") || lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv"))) {
    const text = buffer.toString("utf8");
    if (lower.endsWith(".json")) {
      try {
        const parsed = JSON.parse(text);
        if (Array.isArray(parsed)) {
          extraEntries = parsed.filter((x) => x && x.key && x.name).slice(0, 100);
          data.jsonCount = parsed.length;
        } else if (parsed && typeof parsed === "object") {
          data.json = parsed;
        }
      } catch { data.text = text.slice(0, 20000); }
    } else {
      data.text = text.slice(0, 20000);
    }
  }
  let entries = await readEntries();
  const now = new Date().toISOString();
  function upsert(entry) {
    const existing = entries.find((item) => item.key === entry.key);
    const merged = { id: existing ? existing.id : crypto.randomUUID(), createdAt: existing ? existing.createdAt : now, updatedAt: now, ...entry };
    entries = existing ? entries.map((item) => (item.id === existing.id ? merged : item)) : [merged, ...entries];
    return merged;
  }
  const entry = upsert({ key, name: fileName, data });
  const added = [entry];
  for (const item of extraEntries) {
    try { added.push(upsert(cleanEntry(item, entries.find((e) => e.key === cleanKey(item.key))))); } catch {}
  }
  await writeEntries(entries);
  return { entry, added: added.length, count: entries.length, entries };
}

// Direct-to-Blob upload token. Browser file seedha Blob mein bhejta hai.
router.post("/admin-upload-token", cors, async (req, res) => {
  try {
    const { handleUpload } = await import("@vercel/blob/client");
    const result = await handleUpload({
      body: req.body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!requireAdmin(req, res)) throw new Error("Login required.");
        if (!pathname.startsWith("mani-mode-api/files/")) throw new Error("Ghalat file path.");
        return {
          allowedContentTypes: ["application/*", "image/*", "video/*", "audio/*", "text/*", "font/*", "model/*"],
          maximumSizeInBytes: MAX_FILE,
          addRandomSuffix: false,
          allowOverwrite: true,
          cacheControlMaxAge: 60,
        };
      },
      onUploadCompleted: async () => {},
    });
    return res.json(result);
  } catch (error) {
    if (res.headersSent) return undefined;
    return fail(res, 400, error.message || "Upload token nahi ban saka.");
  }
});
router.options("/admin-upload-token", cors);

// Direct upload mukammal honay par file ko API data mein add karein.
router.post("/admin-upload-complete", cors, async (req, res) => {
  try {
    if (!requireAdmin(req, res)) return undefined;
    const body = req.body || {};
    const pathname = String(body.pathname || "");
    const fileName = String(body.fileName || "file").replace(/[\\/:*?"<>|]/g, "-").slice(0, 160) || "file";
    if (!pathname.startsWith("mani-mode-api/files/")) return fail(res, 400, "Ghalat file path.");
    if (!process.env.BLOB_READ_WRITE_TOKEN) return fail(res, 503, "File storage abhi connect nahi hai.");
    const { list } = await blobClient();
    const { blobs } = await list({ prefix: pathname, limit: 10 });
    const blob = blobs.find((b) => b.pathname === pathname);
    if (!blob) return fail(res, 404, "Upload ki hui file storage mein nahi mili.");
    if (blob.size > MAX_FILE) return fail(res, 400, "File bohat bari hai. Limit " + MAX_FILE_LABEL + " hai.");
    let buffer = null;
    const lower = fileName.toLowerCase();
    if (blob.size <= 2 * 1024 * 1024 && (lower.endsWith(".json") || lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv"))) {
      const response = await fetch(blob.url + "?v=" + Date.now(), { cache: "no-store", headers: { authorization: "Bearer " + process.env.BLOB_READ_WRITE_TOKEN } });
      if (response.ok) buffer = Buffer.from(await response.arrayBuffer());
    }
    const result = await registerFile({
      fileName,
      size: blob.size,
      contentType: String(body.contentType || "application/octet-stream"),
      pathname,
      buffer,
    });
    return ok(res, result);
  } catch (error) {
    return fail(res, 400, error.message || "Upload complete nahi ho saka.");
  }
});
router.options("/admin-upload-complete", cors);

// Purana choti-file wala route (fallback). Bari file direct upload se jati hai.
router.post("/admin-upload", cors, express.raw({ type: "*/*", limit: "4mb" }), async (req, res) => {
  try {
    if (!requireAdmin(req, res)) return undefined;
    const rawName = decodeURIComponent(req.headers["x-file-name"] || "file");
    const fileName = rawName.replace(/[\\/:*?"<>|]/g, "-").slice(0, 160) || "file";
    const buffer = Buffer.isBuffer(req.body) ? req.body : (req.body && Object.keys(req.body).length ? Buffer.from(JSON.stringify(req.body)) : Buffer.alloc(0));
    if (!buffer.length) return fail(res, 400, "File khaali hai.");
    if (!process.env.BLOB_READ_WRITE_TOKEN) return fail(res, 503, "File storage abhi connect nahi hai.");
    const contentType = req.headers["content-type"] || "application/octet-stream";
    const key = slugify(fileName);
    const pathname = "mani-mode-api/files/" + key + "-" + fileName;
    const { put } = await blobClient();
    await put(pathname, buffer, { access: "private", allowOverwrite: true, contentType, cacheControlMaxAge: 60 });
    const result = await registerFile({ fileName, size: buffer.length, contentType, pathname, buffer });
    return ok(res, result);
  } catch (error) {
    return fail(res, 400, error.message || "Upload failed");
  }
});
// Private file link — admin login required.
router.get("/file/:key", cors, async (req, res) => {
  if (!validToken(requestToken(req))) return fail(res, 401, "Login required. Pehle admin panel se login karein.");
  try {
    const entries = await readEntries();
    const entry = entries.find((item) => item.key === cleanKey(req.params.key));
    if (!entry || !entry.data || !entry.data.blobPathname) return fail(res, 404, "File nahi mili.");
    const { get } = await blobClient();
    const result = await get(entry.data.blobPathname, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return fail(res, 404, "File storage mein nahi mili.");
    res.setHeader("Content-Type", entry.data.contentType || result.blob.contentType || "application/octet-stream");
    if (result.blob.size) res.setHeader("Content-Length", String(result.blob.size));
    res.setHeader("Content-Disposition", 'inline; filename="' + String(entry.data.fileName || "file").replace(/"/g, "") + '"');
    const { Readable } = require("stream");
    return Readable.fromWeb(result.stream).pipe(res);
  } catch (error) {
    return fail(res, 500, error.message || "File read nahi ho saki.");
  }
});
router.options("/admin-upload", cors);

router.options("/data", cors);
router.options("/admin-data", cors);

router.readEntries = readEntries;
router.validToken = validToken;
router.requestToken = requestToken;
module.exports = router;
