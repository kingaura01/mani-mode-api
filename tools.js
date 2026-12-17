// Mani Mode Tools API — server-side versions of the browser tools from
// manimode.site/tools and manimode.site/all-tools.
// Developed by Muhammad Suleman (Mani Mode)
const express = require("express");
const crypto = require("crypto");
const QRCode = require("qrcode");
const router = express.Router();

const DEVELOPER = "Muhammad Suleman (Mani Mode)";
router.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  return next();
});
function ok(res, result) { return res.json({ status: true, developer: DEVELOPER, result }); }
function fail(res, code, error) { return res.status(code).json({ status: false, developer: DEVELOPER, error }); }
const q = (req, name) => (req.query[name] !== undefined ? req.query[name] : (req.body || {})[name]);

// 1. Number Info — Pakistani mobile prefix network (same table as the tool)
const NETWORKS = [
  { from: 300, to: 309, name: "Jazz (Mobilink)" }, { from: 310, to: 319, name: "Zong" },
  { from: 320, to: 329, name: "Jazz (purana Warid)" }, { from: 330, to: 339, name: "Ufone" },
  { from: 340, to: 349, name: "Telenor" }, { from: 355, to: 355, name: "SCOM" }
];
router.get("/number-info", (req, res) => {
  let v = String(q(req, "number") || "").replace(/[\s\-()]/g, "");
  if (!v) return fail(res, 400, "Parameter 'number' is required. Example: /api/tools/number-info?number=03001234567");
  if (v.startsWith("+92")) v = "0" + v.slice(3);
  else if (v.startsWith("92") && v.length === 12) v = "0" + v.slice(2);
  if (!/^03\d{9}$/.test(v)) return fail(res, 400, "Ye sahi Pakistani mobile number nahi hai. Format: 03XX-XXXXXXX");
  const prefix = parseInt(v.slice(1, 4), 10);
  const net = NETWORKS.find(n => prefix >= n.from && prefix <= n.to);
  return ok(res, { number: v, prefix: "0" + prefix, network: net ? net.name : "Unknown", note: "Prefix based info hai; number port ho chuka ho to asal network mukhtalif ho sakta hai." });
});

// 1b. SIM Info — enhanced number details (number se hi, koi personal data nahi)
router.get("/sim-info", (req, res) => {
  let v = String(q(req, "number") || "").replace(/[\s\-()]/g, "");
  if (!v) return fail(res, 400, "Parameter 'number' is required. Example: /api/tools/sim-info?number=03001234567");
  if (v.startsWith("+92")) v = "0" + v.slice(3);
  else if (v.startsWith("92") && v.length === 12) v = "0" + v.slice(2);
  const valid = /^03\d{9}$/.test(v);
  if (!valid) return ok(res, { valid: false, number: v, note: "Ye sahi Pakistani mobile number nahi hai. Format: 03XX-XXXXXXX" });
  const prefix = parseInt(v.slice(1, 4), 10);
  const net = NETWORKS.find(n => prefix >= n.from && prefix <= n.to);
  const intl = "+92" + v.slice(1);
  return ok(res, {
    valid: true,
    number: v,
    formatted: v.slice(0, 4) + "-" + v.slice(4),
    international: intl,
    country: "Pakistan",
    countryCode: "+92",
    prefix: "0" + prefix,
    network: net ? net.name : "Unknown",
    type: "Mobile",
    whatsapp: "https://wa.me/" + intl.slice(1),
    call: "tel:" + intl,
    note: "Network prefix based hai; number port ho chuka ho to asal network mukhtalif ho sakta hai. Owner name/CNIC/address is API mein nahi milta."
  });
});

// 2. Link Checker — CapCut / Instagram / TikTok link format + ID parse (no scraping)
router.get("/link-checker", (req, res) => {
  const url = String(q(req, "url") || "");
  if (!url) return fail(res, 400, "Parameter 'url' is required. Example: /api/tools/link-checker?url=https://www.tiktok.com/@user/video/123");
  let u; try { u = new URL(url); } catch { return fail(res, 400, "Ye sahi URL nahi hai."); }
  const host = u.hostname.replace(/^www\./, "");
  let platform = "Other", id = null, type = null, valid = false;
  if (host.endsWith("tiktok.com")) { platform = "TikTok"; const m = u.pathname.match(/\/(video|photo)\/(\d+)/); if (m) { type = m[1]; id = m[2]; valid = true; } else if (host === "vt.tiktok.com" || host === "vm.tiktok.com") { type = "short-link"; valid = u.pathname.length > 2; } }
  else if (host.endsWith("instagram.com")) { platform = "Instagram"; const m = u.pathname.match(/\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)/); if (m) { type = m[1]; id = m[2]; valid = true; } }
  else if (host.endsWith("capcut.com")) { platform = "CapCut"; const m = u.pathname.match(/\/template-detail\/(\d+)/) || u.search.match(/template_id=(\d+)/); if (m) { type = "template"; id = m[1]; valid = true; } else if (u.pathname.length > 2) { type = "link"; valid = true; } }
  return ok(res, { url, platform, valid, type, id, note: "Sirf link format/ID check hota hai; post live hai ya nahi ye check nahi hota." });
});

// 3. Password generator
router.get("/password", (req, res) => {
  const length = Math.min(128, Math.max(4, parseInt(q(req, "length") || "16", 10) || 16));
  const count = Math.min(20, Math.max(1, parseInt(q(req, "count") || "1", 10) || 1));
  let chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  if (String(q(req, "symbols") || "1") !== "0") chars += "!@#$%^&*_-+=";
  const passwords = Array.from({ length: count }, () =>
    Array.from(crypto.randomBytes(length)).map(b => chars[b % chars.length]).join(""));
  return ok(res, { length, count, passwords });
});

// 4. Test email generator
router.get("/test-email", (req, res) => {
  const count = Math.min(20, Math.max(1, parseInt(q(req, "count") || "5", 10) || 5));
  const names = ["ali", "ahmed", "fatima", "hassan", "usman", "maryam", "bilal", "zainab", "hamza", "ayesha"];
  const emails = Array.from({ length: count }, () =>
    names[crypto.randomInt(names.length)] + crypto.randomInt(100, 9999) + "@example.com");
  return ok(res, { count, emails, note: "Testing ke liye hain, asal inbox nahi hai." });
});

// 5/6. Encode / decode
const MORSE = { a:".-",b:"-...",c:"-.-.",d:"-..",e:".",f:"..-.",g:"--.",h:"....",i:"..",j:".---",k:"-.-",l:".-..",m:"--",n:"-.",o:"---",p:".--.",q:"--.-",r:".-.",s:"...",t:"-",u:"..-",v:"...-",w:".--",x:"-..-",y:"-.--",z:"--..",0:"-----",1:".----",2:"..---",3:"...--",4:"....-",5:".....",6:"-....",7:"--...",8:"---..",9:"----." };
const MORSE_R = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
function codec(req, res, encode) {
  const text = String(q(req, "text") || "");
  const type = String(q(req, "type") || "base64").toLowerCase();
  if (!text) return fail(res, 400, "Parameter 'text' is required.");
  try {
    let out;
    if (type === "base64") out = encode ? Buffer.from(text, "utf8").toString("base64") : Buffer.from(text, "base64").toString("utf8");
    else if (type === "url") out = encode ? encodeURIComponent(text) : decodeURIComponent(text);
    else if (type === "hex") out = encode ? Buffer.from(text, "utf8").toString("hex") : Buffer.from(text.replace(/\s/g, ""), "hex").toString("utf8");
    else if (type === "binary") out = encode ? [...Buffer.from(text, "utf8")].map(b => b.toString(2).padStart(8, "0")).join(" ") : Buffer.from(text.trim().split(/\s+/).map(b => parseInt(b, 2))).toString("utf8");
    else if (type === "morse") out = encode ? text.toLowerCase().split("").map(c => c === " " ? "/" : (MORSE[c] || "")).join(" ") : text.trim().split(/\s+/).map(c => c === "/" ? " " : (MORSE_R[c] || "")).join("");
    else return fail(res, 400, "type base64, url, hex, binary ya morse ho sakta hai.");
    return ok(res, { type, input: text, output: out });
  } catch (e) { return fail(res, 400, "Convert nahi ho saka: " + e.message); }
}
router.all("/encode", (req, res) => codec(req, res, true));
router.all("/decode", (req, res) => codec(req, res, false));

// 7. Hash generator
router.all("/hash", (req, res) => {
  const text = String(q(req, "text") || "");
  if (!text) return fail(res, 400, "Parameter 'text' is required.");
  const h = a => crypto.createHash(a).update(text, "utf8").digest("hex");
  return ok(res, { text, md5: h("md5"), sha1: h("sha1"), sha256: h("sha256"), sha512: h("sha512") });
});

// 8. QR code (PNG image)
router.get("/qr", async (req, res) => {
  const text = String(q(req, "text") || "");
  if (!text) return fail(res, 400, "Parameter 'text' is required. Example: /api/tools/qr?text=ManiMode");
  try { const buf = await QRCode.toBuffer(text, { width: 512, margin: 2 }); res.type("png").send(buf); }
  catch (e) { return fail(res, 500, "QR nahi ban saka: " + e.message); }
});

// 9. Word counter
router.all("/word-count", (req, res) => {
  const text = String(q(req, "text") || "");
  if (!text) return fail(res, 400, "Parameter 'text' is required.");
  const words = text.trim().split(/\s+/).filter(Boolean);
  return ok(res, { characters: text.length, charactersNoSpaces: text.replace(/\s/g, "").length, words: words.length, sentences: (text.match(/[.!?]+/g) || []).length, lines: text.split("\n").length, readingTimeMinutes: Math.max(1, Math.round(words.length / 200)) });
});

// 10. Slug generator
router.all("/slug", (req, res) => {
  const text = String(q(req, "text") || "");
  if (!text) return fail(res, 400, "Parameter 'text' is required.");
  return ok(res, { text, slug: text.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") });
});

// 11. Case converter
router.all("/case", (req, res) => {
  const text = String(q(req, "text") || "");
  if (!text) return fail(res, 400, "Parameter 'text' is required.");
  const words = text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return ok(res, { text, upper: text.toUpperCase(), lower: text.toLowerCase(),
    title: words.map(w => w[0].toUpperCase() + w.slice(1)).join(" "),
    camel: words.map((w, i) => i ? w[0].toUpperCase() + w.slice(1) : w).join(""),
    snake: words.join("_"), kebab: words.join("-") });
});

// 12. Calculator (safe whitelist)
router.get("/calculator", (req, res) => {
  const expr = String(q(req, "expr") || "");
  if (!expr) return fail(res, 400, "Parameter 'expr' is required. Example: /api/tools/calculator?expr=25*4+10");
  if (!/^[0-9+\-*/().\s%]+$/.test(expr)) return fail(res, 400, "Sirf numbers aur + - * / ( ) % allowed hain.");
  try { const result = Function('"use strict";return(' + expr.replace(/%/g, "/100") + ")")();
    if (typeof result !== "number" || !isFinite(result)) throw new Error("bad result");
    return ok(res, { expr, result }); }
  catch { return fail(res, 400, "Expression sahi nahi hai."); }
});

// 13. Percentage
router.get("/percentage", (req, res) => {
  const value = parseFloat(q(req, "value")), percent = parseFloat(q(req, "percent"));
  if (isNaN(value) || isNaN(percent)) return fail(res, 400, "Parameters 'value' aur 'percent' required hain. Example: /api/tools/percentage?value=5000&percent=20");
  return ok(res, { value, percent, amount: +(value * percent / 100).toFixed(2), afterIncrease: +(value * (1 + percent / 100)).toFixed(2), afterDiscount: +(value * (1 - percent / 100)).toFixed(2) });
});

// 14. Age calculator
router.get("/age", (req, res) => {
  const dob = new Date(String(q(req, "dob") || ""));
  if (isNaN(dob)) return fail(res, 400, "Parameter 'dob' required hai. Example: /api/tools/age?dob=2000-01-15");
  const now = new Date(); let years = now.getFullYear() - dob.getFullYear();
  let months = now.getMonth() - dob.getMonth(); let days = now.getDate() - dob.getDate();
  if (days < 0) { months--; days += new Date(now.getFullYear(), now.getMonth(), 0).getDate(); }
  if (months < 0) { years--; months += 12; }
  return ok(res, { dob: dob.toISOString().slice(0, 10), years, months, days, totalDays: Math.floor((now - dob) / 86400000) });
});

// 15. BMI calculator
router.get("/bmi", (req, res) => {
  const weight = parseFloat(q(req, "weight")), heightCm = parseFloat(q(req, "height"));
  if (!weight || !heightCm) return fail(res, 400, "Parameters 'weight' (kg) aur 'height' (cm) required hain.");
  const bmi = +(weight / Math.pow(heightCm / 100, 2)).toFixed(1);
  const category = bmi < 18.5 ? "Underweight" : bmi < 25 ? "Normal" : bmi < 30 ? "Overweight" : "Obese";
  return ok(res, { weightKg: weight, heightCm, bmi, category });
});

// 16. Unit converter
const UNITS = { km: ["length", 1000], m: ["length", 1], cm: ["length", 0.01], mile: ["length", 1609.344], ft: ["length", 0.3048], inch: ["length", 0.0254], kg: ["weight", 1], g: ["weight", 0.001], lb: ["weight", 0.453592], mb: ["data", 1], gb: ["data", 1024], kb: ["data", 1 / 1024] };
router.get("/unit", (req, res) => {
  const value = parseFloat(q(req, "value")), from = String(q(req, "from") || "").toLowerCase(), to = String(q(req, "to") || "").toLowerCase();
  if (isNaN(value) || !from || !to) return fail(res, 400, "Parameters 'value', 'from', 'to' required hain. Example: /api/tools/unit?value=5&from=km&to=mile");
  if ((from === "c" && to === "f") || (from === "f" && to === "c"))
    return ok(res, { value, from, to, result: +(from === "c" ? value * 9 / 5 + 32 : (value - 32) * 5 / 9).toFixed(4) });
  const a = UNITS[from], b = UNITS[to];
  if (!a || !b || a[0] !== b[0]) return fail(res, 400, "Units: km,m,cm,mile,ft,inch,kg,g,lb,mb,gb,kb,c,f");
  return ok(res, { value, from, to, result: +(value * a[1] / b[1]).toFixed(6) });
});

// 17. SEO analyzer (posted HTML par, koi scraping nahi)
router.all("/seo-analyzer", (req, res) => {
  const html = String(q(req, "html") || "");
  if (!html) return fail(res, 400, "Parameter 'html' required hai (POST body mein bhejein).");
  const pick = re => { const m = html.match(re); return m ? m[1].trim() : null; };
  const title = pick(/<title[^>]*>([^<]*)<\/title>/i);
  const description = pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) || pick(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const checks = { title: !!title, metaDescription: !!description, canonical: /rel=["']canonical["']/i.test(html),
    ogTags: /property=["']og:/i.test(html), h1: (html.match(/<h1[\s>]/gi) || []).length,
    images: (html.match(/<img[\s>]/gi) || []).length, imagesWithAlt: (html.match(/<img[^>]+alt=/gi) || []).length,
    viewport: /name=["']viewport["']/i.test(html) };
  const score = [checks.title, checks.metaDescription, checks.canonical, checks.ogTags, checks.h1 === 1, checks.viewport].filter(Boolean).length;
  return ok(res, { title, titleLength: title ? title.length : 0, description, descriptionLength: description ? description.length : 0, checks, score: score + "/6" });
});

// 18. Username generator
router.get("/username", (req, res) => {
  const name = String(q(req, "name") || "mani").toLowerCase().replace(/[^a-z0-9]/g, "") || "mani";
  const count = Math.min(20, Math.max(1, parseInt(q(req, "count") || "10", 10) || 10));
  const suffix = ["official", "mode", "x", "pro", "king", "07", "375", "yt", "gaming", "real"];
  const usernames = Array.from({ length: count }, () => name + suffix[crypto.randomInt(suffix.length)] + crypto.randomInt(1, 999));
  return ok(res, { name, usernames });
});

// 19. Random number
router.get("/random", (req, res) => {
  const min = parseInt(q(req, "min") || "1", 10), max = parseInt(q(req, "max") || "100", 10);
  const count = Math.min(100, Math.max(1, parseInt(q(req, "count") || "1", 10) || 1));
  if (isNaN(min) || isNaN(max) || max < min) return fail(res, 400, "min/max sahi dein.");
  return ok(res, { min, max, numbers: Array.from({ length: count }, () => crypto.randomInt(min, max + 1)) });
});

// 20. UUID generator
router.get("/uuid", (req, res) => {
  const count = Math.min(50, Math.max(1, parseInt(q(req, "count") || "1", 10) || 1));
  return ok(res, { count, uuids: Array.from({ length: count }, () => crypto.randomUUID()) });
});

// 21. Color converter
router.get("/color", (req, res) => {
  let hex = String(q(req, "hex") || "").replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(hex)) hex = hex.split("").map(c => c + c).join("");
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return fail(res, 400, "Parameter 'hex' required hai. Example: /api/tools/color?hex=33d691");
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255; let h = 0; const l = (mx + mn) / 2;
  const d = mx - mn; const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) { const R = r / 255, G = g / 255, B = b / 255;
    h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4; h = Math.round(h * 60); if (h < 0) h += 360; }
  return ok(res, { hex: "#" + hex.toLowerCase(), rgb: `rgb(${r}, ${g}, ${b})`, hsl: `hsl(${h}, ${Math.round(s * 100)}%, ${Math.round(l * 100)}%)` });
});

// 22. IP / user-agent info (request se, bahir ki API nahi)
router.get("/ip-info", (req, res) => {
  return ok(res, { ip: (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim(),
    userAgent: req.headers["user-agent"] || null, language: req.headers["accept-language"] || null });
});

// 23. Time (timezone ke sath)
router.get("/time", (req, res) => {
  const tz = String(q(req, "tz") || "Asia/Karachi");
  try { const now = new Date();
    return ok(res, { timezone: tz, iso: now.toISOString(),
      local: new Intl.DateTimeFormat("en-GB", { timeZone: tz, dateStyle: "full", timeStyle: "medium" }).format(now) });
  } catch { return fail(res, 400, "Timezone sahi nahi hai. Example: Asia/Karachi"); }
});


// Index of tools endpoints
const ENDPOINTS = ["number-info?number=03001234567","sim-info?number=03001234567","link-checker?url=https://www.tiktok.com/@user/video/123","password?length=16","test-email?count=5","encode?text=Hello&type=base64","decode?text=SGVsbG8=&type=base64","hash?text=Hello","qr?text=ManiMode","word-count?text=Hello Mani Mode","slug?text=Mani Mode Tools","case?text=mani mode","calculator?expr=25*4+10","percentage?value=5000&percent=20","age?dob=2000-01-15","bmi?weight=70&height=175","unit?value=5&from=km&to=mile","seo-analyzer (POST html)","username?name=mani","random?min=1&max=100","uuid?count=3","color?hex=33d691","ip-info","time?tz=Asia/Karachi"];
router.get("/", (req, res) => ok(res, { name: "Mani Mode Tools API", count: ENDPOINTS.length,
  endpoints: ENDPOINTS.map(e => "/api/tools/" + e), website: "https://manimode.site/tools" }));

module.exports = router;
