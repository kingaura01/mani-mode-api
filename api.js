const express = require("express");
const router = express.Router();

// CORS — this API is free and open by design, so any website or app may
// call it from a browser, including tool pages opened as local files
// (their origin is "null", which still needs this header to read replies).
router.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  return next();
});
const QRCode = require("qrcode");
const adminData = require("./admin-data");
const yts = require("yt-search");
const ytdl = require("@distube/ytdl-core");

const CREATOR = "MANI MODE API";
const DEVELOPER = "Mani Mode";

function ok(res, extra) {
  return res.json({ status: true, creator: CREATOR, Developer: DEVELOPER, ...extra });
}
function fail(res, code, message) {
  return res.status(code).json({ status: false, Developer: DEVELOPER, error: message });
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

async function fetchJSON(url, opts = {}, timeoutMs = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      ...opts,
      signal: ctrl.signal,
      headers: { "User-Agent": UA, ...(opts.headers || {}) },
    });
    const text = await r.text();
    try {
      return { status: r.status, data: JSON.parse(text), raw: text };
    } catch {
      return { status: r.status, data: null, raw: text };
    }
  } finally {
    clearTimeout(t);
  }
}

/* --------------------------- AllMediaSaver worker ------------------------ */
// Free multi-platform media saver (Cloudflare worker, no token needed).
// GET https://allmediasaver.ftgmhacks.workers.dev?url=<media link>
// Returns { ok:true, title, thumbnail, duration, uploader, viewCount,
//           platform, webpage, formats:[...], audio, bestAudioUrl }.
const ALLMEDIA_BASE = "https://allmediasaver.ftgmhacks.workers.dev";

async function allMediaSaver(mediaUrl) {
  const { status, data } = await fetchJSON(
    `${ALLMEDIA_BASE}/?url=${encodeURIComponent(mediaUrl)}`,
    {},
    30000
  );
  if (!data) throw new Error(`AllMediaSaver request failed (HTTP ${status}, no JSON response).`);
  if (status !== 200 || data.ok !== true) {
    throw new Error(data.error || `AllMediaSaver could not fetch this media (HTTP ${status}).`);
  }
  return {
    source: "allmediasaver",
    title: data.title || "",
    thumbnail: data.thumbnail || null,
    duration: data.duration != null ? data.duration : null,
    uploader: data.uploader || "",
    viewCount: data.viewCount != null ? data.viewCount : null,
    platform: data.platform || "",
    webpage: data.webpage || mediaUrl,
    formats: Array.isArray(data.formats) ? data.formats : [],
    audio: data.audio != null ? data.audio : null,
    bestAudioUrl: data.bestAudioUrl || null,
  };
}

// Best downloadable video format: mp4 preferred, audio included preferred,
// then the largest height. Audio-only entries (e.g. a photo post's music
// track, which has no height and no video codec) are NOT videos and are
// excluded, so they never get mislabeled as a video download.
function pickBestVideoFormat(formats) {
  const withUrl = (formats || []).filter((f) => f && f.url);
  if (!withUrl.length) return null;
  const realVideo = withUrl.filter(
    (f) => Number(f.height) > 0 || (f.vcodec && String(f.vcodec).toLowerCase() !== "none")
  );
  if (!realVideo.length) return null;
  const mp4 = realVideo.filter((f) => String(f.ext || "").toLowerCase() === "mp4");
  let pool = mp4.length ? mp4 : realVideo;
  const withAudio = pool.filter((f) => f.hasAudio);
  if (withAudio.length) pool = withAudio;
  return pool.slice().sort((a, b) => (b.height || 0) - (a.height || 0))[0];
}

// The worker exposes audio as bestAudioUrl and/or an `audio` field
// (string URL or a list/object of audio formats depending on platform).
function pickAudioUrl(r) {
  if (r.bestAudioUrl) return r.bestAudioUrl;
  if (typeof r.audio === "string" && r.audio) return r.audio;
  if (Array.isArray(r.audio)) {
    const a = r.audio.find((x) => x && x.url);
    if (a) return a.url;
  }
  if (r.audio && typeof r.audio === "object" && r.audio.url) return r.audio.url;
  return null;
}

async function allMediaHandler(req, res) {
  const url = req.query.url;
  if (!url) return fail(res, 400, "Parameter 'url' is required. Example: /api/allmedia?url=MEDIA_LINK");
  try {
    const r = await allMediaSaver(String(url));
    return ok(res, { ...r });
  } catch (e) {
    return fail(res, 502, "All-media download failed: " + e.message);
  }
}
router.get("/allmedia", allMediaHandler);
router.get("/download", allMediaHandler);

/* ---------------------------------- AI ---------------------------------- */

async function geminiChat(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const e = new Error(
      "GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in the host environment variables."
    );
    e.code = "NO_KEY";
    throw e;
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(key)}`;
  const { status, data, raw } = await fetchJSON(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  if (status !== 200) {
    throw new Error(`Gemini API error (${status}): ${raw.slice(0, 300)}`);
  }
  const text =
    data &&
    data.candidates &&
    data.candidates[0] &&
    data.candidates[0].content &&
    data.candidates[0].content.parts
      ? data.candidates[0].content.parts.map((p) => p.text || "").join("")
      : "";
  if (!text) throw new Error("Gemini returned an empty response.");
  return text;
}

router.get("/gemini", async (req, res) => {
  const text = req.query.text || req.query.q || req.query.prompt;
  if (!text) return fail(res, 400, "Parameter 'text' is required. Example: /api/gemini?text=Hello");
  try {
    const reply = await geminiChat(String(text));
    return ok(res, { result: reply, model: "gemini-2.0-flash" });
  } catch (e) {
    return fail(res, e.code === "NO_KEY" ? 503 : 502, e.message);
  }
});

// /api/gpt is an alias powered by the SAME Gemini backend (no OpenAI key needed).
router.get("/gpt", async (req, res) => {
  const q = req.query.q || req.query.text || req.query.prompt;
  if (!q) return fail(res, 400, "Parameter 'q' is required. Example: /api/gpt?q=Hello");
  try {
    const reply = await geminiChat(String(q));
    return ok(res, { result: reply, model: "gemini-2.0-flash", note: "This endpoint is powered by Google Gemini (not OpenAI)." });
  } catch (e) {
    return fail(res, e.code === "NO_KEY" ? 503 : 502, e.message);
  }
});

/* ------------------------------- Translate ------------------------------ */

router.get("/translate", async (req, res) => {
  const { text, to } = req.query;
  const from = req.query.from || "en";
  if (!text) return fail(res, 400, "Parameter 'text' is required.");
  if (!to) return fail(res, 400, "Parameter 'to' is required (language code, e.g. to=ur, to=en, to=hi).");
  // Primary: clients5 Google Translate endpoint (keyless; the gtx endpoint
  // rate-blocks many server IPs, this one is far more reliable from hosts).
  try {
    const url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&q=${encodeURIComponent(text)}`;
    const { status, data } = await fetchJSON(url);
    if (status === 200 && Array.isArray(data) && data.length) {
      return ok(res, { result: data.join(" "), from, to, original: text });
    }
    throw new Error("clients5 bad response");
  } catch (primaryErr) {
    // Fallback: classic gtx endpoint with auto-detect.
    try {
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(text)}`;
      const { status, data } = await fetchJSON(url);
      if (status !== 200 || !data) return fail(res, 502, "Translate service failed.");
      const translated = (data[0] || []).map((seg) => seg[0]).join("");
      return ok(res, { result: translated, from: data[2] || "auto", to, original: text });
    } catch (e) {
      return fail(res, 502, "Translate failed: " + e.message);
    }
  }
});

/* -------------------------------- Weather ------------------------------- */

const WMO = {
  0: "Clear sky", 1: "Mainly clear", 2: "Partly cloudy", 3: "Overcast",
  45: "Fog", 48: "Fog", 51: "Light drizzle", 53: "Drizzle", 55: "Dense drizzle",
  61: "Slight rain", 63: "Moderate rain", 65: "Heavy rain",
  71: "Slight snow", 73: "Moderate snow", 75: "Heavy snow",
  80: "Slight rain showers", 81: "Rain showers", 82: "Violent rain showers",
  95: "Thunderstorm", 96: "Thunderstorm with hail", 99: "Thunderstorm with hail",
};

router.get("/weather", async (req, res) => {
  const city = req.query.city || req.query.kota || req.query.q;
  if (!city) return fail(res, 400, "Parameter 'city' is required. Example: /api/weather?city=Karachi");
  try {
    const geo = await fetchJSON(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
    );
    if (!geo.data || !geo.data.results || !geo.data.results.length) {
      return fail(res, 404, `City not found: ${city}`);
    }
    const place = geo.data.results[0];
    const fc = await fetchJSON(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`
    );
    const cur = fc.data && fc.data.current;
    if (!cur) return fail(res, 502, "Weather service failed.");
    return ok(res, {
      result: {
        city: place.name,
        country: place.country || "",
        temperature_c: cur.temperature_2m,
        condition: WMO[cur.weather_code] || `Code ${cur.weather_code}`,
        humidity_percent: cur.relative_humidity_2m,
        wind_kmh: cur.wind_speed_10m,
        time: cur.time,
      },
    });
  } catch (e) {
    return fail(res, 502, "Weather failed: " + e.message);
  }
});

/* ------------------------------ GitHub stalk ---------------------------- */

router.get("/githubstalk", async (req, res) => {
  const username = req.query.username || req.query.q;
  if (!username) return fail(res, 400, "Parameter 'username' is required.");
  try {
    const { status, data } = await fetchJSON(`https://api.github.com/users/${encodeURIComponent(username)}`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (status === 404) return fail(res, 404, `GitHub user not found: ${username}`);
    if (status !== 200 || !data) return fail(res, 502, "GitHub API failed.");
    return ok(res, {
      result: {
        login: data.login,
        name: data.name,
        bio: data.bio,
        avatar: data.avatar_url,
        profile: data.html_url,
        followers: data.followers,
        following: data.following,
        public_repos: data.public_repos,
        location: data.location,
        company: data.company,
        blog: data.blog,
        created_at: data.created_at,
      },
    });
  } catch (e) {
    return fail(res, 502, "GitHub lookup failed: " + e.message);
  }
});

/* ------------------------------- SIM lookup ------------------------------ */
// Upstream: FTGM SIM database (free, no token). It answers some numbers in a
// few seconds but HANGS indefinitely on others, so the call gets a hard 55s
// timeout and successful results are cached for 24 hours — a repeat lookup
// for the same number then returns instantly instead of risking the hang.
// Optional second source: the Mafia OSINT API, tried BEFORE FTGM whenever
// the MAFIA_API_KEY environment variable is set (its public demo key has
// expired, so with no key configured the source is skipped entirely and the
// endpoint behaves exactly as before). A successful Mafia response has
// never been observed, so its parsing below is deliberately defensive —
// any failure simply falls through to FTGM.
const SIM_CACHE = new Map();
const SIM_CACHE_TTL = 24 * 60 * 60 * 1000;
const SIM_TIMEOUT_MS = 55000;
const MAFIA_TIMEOUT_MS = 30000;
const WASIF_TIMEOUT_MS = 20000;
const SIM_DOWN_MSG = "SIM data server is not responding for this number right now. Please try again later.";

function normalizeSimNumber(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (/^0\d{10}$/.test(digits)) return digits.slice(1); // 03XXXXXXXXX -> 3XXXXXXXXX
  if (/^92\d{10}$/.test(digits)) return digits.slice(2); // 923XXXXXXXXX -> 3XXXXXXXXX
  if (/^3\d{9}$/.test(digits)) return digits; // 3XXXXXXXXX
  return null;
}

// Map one upstream record onto this endpoint's record shape, tolerating the
// alternate key names different sources use for the same fields.
function mapSimRecord(r) {
  if (!r || typeof r !== "object") return null;
  return {
    name: r.name || r.Name || r.full_name || "",
    mobile: r.mobile || r.number || r.phone || "",
    cnic: r.cnic || r.CNIC || r.id || "",
    address: r.address || r.Address || "",
    network: r.network || r.operator || r.sim_network || "",
  };
}

// Try the Mafia OSINT API for a normalized number. Returns an array of
// mapped records on a usable hit, or null on ANY failure (no key set, HTTP
// error, timeout, unexpected shape, empty result) so the caller can fall
// through to the next source.
async function fetchMafiaSim(number) {
  const key = process.env.MAFIA_API_KEY;
  if (!key) return null;
  let data;
  try {
    const r = await fetchJSON(
      `https://mafia-official-osint-api-back.vercel.app/pk_num?key=${encodeURIComponent(key)}&q=${number}`,
      {},
      MAFIA_TIMEOUT_MS
    );
    if (r.status !== 200 || !r.data || typeof r.data !== "object") return null;
    data = r.data;
  } catch {
    return null;
  }
  if (data.status === false) return null;
  let list = null;
  for (const candidate of [data.records, data.data, data.result, data.results]) {
    if (Array.isArray(candidate)) { list = candidate; break; }
    if (candidate && typeof candidate === "object") { list = [candidate]; break; }
  }
  if (!list) {
    // The body itself may be a single record.
    if (data.name || data.Name || data.cnic || data.CNIC || data.mobile || data.number) list = [data];
    else return null;
  }
  const records = list.map(mapSimRecord).filter(Boolean);
  if (!records.some((rec) => rec.name || rec.cnic)) return null;
  return records;
}

// Try the Wasif Ali SIM API (the source behind sim.cyberlookup.info) for a
// normalized number. It is fast (~3–6s) and needs no key:
// GET https://wasifali.biz.id/public_apis/sim-info-api.php?search=<number>
// returns { success, count, records: [{ name, mobile, cnic, address,
// network }], developer, telegram, channel }. ONLY the record fields are
// mapped through — the upstream developer/telegram/channel branding is
// never forwarded, so responses stay Mani Mode branded like every other
// source. Returns mapped records on a hit, or null on ANY failure
// (timeout, HTTP error, NO_RECORD_FOUND, unexpected shape) so the caller
// falls through to the next source.
async function fetchWasifSim(number) {
  let data;
  try {
    const r = await fetchJSON(
      `https://wasifali.biz.id/public_apis/sim-info-api.php?search=${encodeURIComponent(number)}`,
      {},
      WASIF_TIMEOUT_MS
    );
    if (r.status !== 200 || !r.data || typeof r.data !== "object") return null;
    data = r.data;
  } catch {
    return null;
  }
  if (data.success !== true || !Array.isArray(data.records)) return null;
  const records = data.records.map(mapSimRecord).filter(Boolean);
  if (!records.some((rec) => rec.name || rec.cnic)) return null;
  return records;
}

// Uploaded (admin) data lookup in the OLD /api/sim format. Private:
// sirf admin login token ke saath chalta hai, baghair login ke uploaded
// data kabhi show nahi hota. .accdb jaisi binary file ke andar ke records
// server par parse nahi hote — entry file/key se milti hai, andar ka data
// invent nahi kiya jata.
async function uploadedSimLookup(req, number) {
  const token = adminData.requestToken(req);
  if (!adminData.validToken(token)) return null;
  let entries;
  try { entries = await adminData.readEntries(); } catch { return null; }
  const keyQuery = String(req.query.key || req.query.q || "").trim().toLowerCase();
  const variants = number ? [number, "0" + number, "92" + number, "+92" + number] : [];
  const entry = entries.find((item) => {
    if (keyQuery && (item.key === keyQuery || item.name.toLowerCase() === keyQuery)) return true;
    if (!number) return false;
    if (item.key === number || item.key === "0" + number) return true;
    const data = item.data && typeof item.data === "object" ? { ...item.data } : item.data;
    if (data && typeof data === "object") { delete data.blobPathname; delete data.url; delete data.download; }
    const hay = JSON.stringify(data || "").replace(/\D/g, " ");
    return variants.some((v) => hay.split(/\s+/).includes(v.replace(/\D/g, "")));
  });
  if (!entry) return null;
  let records = null;
  const d = entry.data;
  if (d && Array.isArray(d.records)) records = d.records.map(mapSimRecord).filter(Boolean);
  if (!records || !records.length) {
    records = [{
      name: entry.name || "",
      mobile: number ? "0" + number : "",
      cnic: (d && (d.cnic || d.CNIC)) || "",
      address: (d && (d.address || d.url || d.download)) || (typeof d === "string" ? d.slice(0, 500) : ""),
      network: (d && (d.network || d.operator)) || "",
    }];
  }
  return { source: "Mani Mode", number: number || keyQuery, count: records.length, records, cached: false };
}

router.get("/sim", async (req, res) => {
  const number = normalizeSimNumber(req.query.num);
  const keyQuery = String(req.query.key || req.query.q || "").trim();
  if (!number && keyQuery) {
    // Uploaded-data key lookup — private, login required.
    if (!adminData.validToken(adminData.requestToken(req))) {
      return fail(res, 401, "Login required. Pehle admin panel se login karein.");
    }
    const uploaded = await uploadedSimLookup(req, null);
    if (uploaded) return ok(res, uploaded);
    return fail(res, 404, "Is key ka data nahi mila: " + keyQuery.toLowerCase());
  }
  if (!number) {
    return fail(res, 400, "Parameter 'num' must be a Pakistani mobile number: 03XXXXXXXXX, 923XXXXXXXXX or 3XXXXXXXXX. Example: /api/sim?num=3034992121");
  }
  // Authenticated: pehle apna uploaded data, phir purani sources.
  const uploaded = await uploadedSimLookup(req, number);
  if (uploaded) return ok(res, uploaded);
  const hit = SIM_CACHE.get(number);
  if (hit && Date.now() - hit.ts < SIM_CACHE_TTL) {
    return ok(res, { source: "Mani Mode", number, count: hit.count, records: hit.records, cached: true });
  }
  if (hit) SIM_CACHE.delete(number);
  // Primary source: Wasif Ali SIM API — fast and keyless. Falls through to
  // the sources below on any failure or empty result.
  const wasifRecords = await fetchWasifSim(number);
  if (wasifRecords) {
    SIM_CACHE.set(number, { ts: Date.now(), count: wasifRecords.length, records: wasifRecords });
    return ok(res, { source: "Mani Mode", number, count: wasifRecords.length, records: wasifRecords, cached: false });
  }
  // Optional Mafia source (only when MAFIA_API_KEY is configured).
  const mafiaRecords = await fetchMafiaSim(number);
  if (mafiaRecords) {
    SIM_CACHE.set(number, { ts: Date.now(), count: mafiaRecords.length, records: mafiaRecords });
    return ok(res, { source: "Mani Mode", number, count: mafiaRecords.length, records: mafiaRecords, cached: false });
  }
  let data;
  try {
    const r = await fetchJSON(`https://ftgm-simdb-api.vercel.app/api/sim?num=${number}`, {}, SIM_TIMEOUT_MS);
    if (r.status !== 200 || !r.data) throw new Error(`upstream HTTP ${r.status}`);
    data = r.data;
  } catch (e) {
    // Timeout (AbortError) or any upstream failure — never hang the client.
    return fail(res, e && e.name === "AbortError" ? 504 : 502, SIM_DOWN_MSG);
  }
  if (data.status !== "success") return fail(res, 502, SIM_DOWN_MSG);
  const records = (Array.isArray(data.records) ? data.records : []).map(mapSimRecord).filter(Boolean);
  const count = typeof data.count === "number" ? data.count : records.length;
  SIM_CACHE.set(number, { ts: Date.now(), count, records });
  return ok(res, { source: "Mani Mode", number, count, records, cached: false });
});

/* ----------------------------- Web search (DDG) -------------------------- */

router.get("/search", async (req, res) => {
  const q = req.query.q || req.query.query || req.query.text;
  if (!q) return fail(res, 400, "Parameter 'q' is required.");
  try {
    const { data } = await fetchJSON(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`
    );
    const topics = [];
    function collect(list) {
      for (const item of list || []) {
        if (item.Topics) collect(item.Topics);
        else if (item.Text && item.FirstURL) topics.push({ title: item.Text, url: item.FirstURL });
      }
    }
    if (data) collect(data.RelatedTopics);
    if (data && (data.AbstractText || topics.length)) {
      return ok(res, {
        result: {
          heading: data.Heading || q,
          abstract: data.AbstractText || "",
          abstract_url: data.AbstractURL || "",
          answer: data.Answer || "",
          results: topics.slice(0, 10),
          source: "duckduckgo-instant",
        },
      });
    }
    // Fallback: parse DuckDuckGo lite HTML results.
    const lite = await fetchJSON(`https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(q)}`);
    const results = [];
    if (lite.raw) {
      const re = /<a[^>]*class=['"]result-link['"][^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
      let m;
      while ((m = re.exec(lite.raw)) && results.length < 10) {
        let href = m[1];
        const ud = href.match(/[?&]uddg=([^&]+)/);
        if (ud) { try { href = decodeURIComponent(ud[1]); } catch {} }
        results.push({ title: m[2].replace(/<[^>]+>/g, "").trim(), url: href });
      }
    }
    if (!results.length) return fail(res, 404, "No results found for: " + q);
    return ok(res, { result: { heading: q, results, source: "duckduckgo-lite" } });
  } catch (e) {
    return fail(res, 502, "Search failed: " + e.message);
  }
});

/* ------------------------------ YouTube search --------------------------- */

router.get("/ytsearch", async (req, res) => {
  const q = req.query.q || req.query.query;
  if (!q) return fail(res, 400, "Parameter 'q' is required.");
  try {
    const r = await yts(String(q));
    const videos = (r.videos || []).slice(0, 10).map((v) => ({
      title: v.title,
      url: v.url,
      videoId: v.videoId,
      duration: v.timestamp,
      views: v.views,
      author: v.author && v.author.name,
      thumbnail: v.thumbnail,
    }));
    if (!videos.length) return fail(res, 404, "No videos found for: " + q);
    return ok(res, { result: videos });
  } catch (e) {
    return fail(res, 502, "YouTube search failed: " + e.message);
  }
});

/* ---------------------------- YouTube download --------------------------- */
// All three endpoints try the AllMediaSaver worker first and fall back to
// @distube/ytdl-core if the worker fails.

function ytFormatList(info) {
  return ytdl.filterFormats(info.formats, (f) => f.hasAudio && f.hasVideo)
    .slice(0, 8)
    .map((f) => ({ quality: f.qualityLabel || `${f.height}p`, container: f.container, url: f.url }));
}

router.get("/ytdl", async (req, res) => {
  const url = req.query.url;
  if (!url || !ytdl.validateURL(url)) return fail(res, 400, "Parameter 'url' must be a valid YouTube link.");
  // Preferred: AllMediaSaver worker (works even where YouTube blocks this IP).
  try {
    const r = await allMediaSaver(String(url));
    if (r.formats.length) {
      return ok(res, {
        result: {
          title: r.title,
          author: r.uploader,
          length_seconds: r.duration,
          views: r.viewCount,
          thumbnail: r.thumbnail,
          platform: r.platform,
          formats: r.formats,
          audio: r.audio,
          best_audio_url: r.bestAudioUrl,
          source: "allmediasaver",
          note: "Direct format URLs are returned (they expire after some hours). This API does not proxy the media file itself.",
        },
      });
    }
    throw new Error("worker returned no formats");
  } catch (workerErr) {
    // Fallback: ytdl-core directly.
    try {
      const info = await ytdl.getInfo(url);
      const d = info.videoDetails;
      return ok(res, {
        result: {
          title: d.title,
          author: d.author && d.author.name,
          length_seconds: d.lengthSeconds,
          views: d.viewCount,
          thumbnail: d.thumbnails && d.thumbnails.length ? d.thumbnails[d.thumbnails.length - 1].url : null,
          formats_with_audio_video: ytFormatList(info),
          source: "ytdl-core",
          note: "Direct format URLs are returned (they expire after some hours). This API does not proxy the media file itself.",
        },
      });
    } catch (e) {
      return fail(res, 502, "YouTube info failed (YouTube may be blocking this server IP): " + e.message.slice(0, 250));
    }
  }
});

router.get("/ytmp3", async (req, res) => {
  const url = req.query.url;
  if (!url || !ytdl.validateURL(url)) return fail(res, 400, "Parameter 'url' must be a valid YouTube link.");
  // Preferred: AllMediaSaver worker audio.
  try {
    const r = await allMediaSaver(String(url));
    const audioUrl = pickAudioUrl(r);
    if (audioUrl) {
      return ok(res, {
        result: {
          title: r.title,
          thumbnail: r.thumbnail,
          format: "mp3/audio",
          download_url: audioUrl,
          source: "allmediasaver",
          note: "Direct audio stream URL (expires after some hours). Stream/convert it on the client side.",
        },
      });
    }
    throw new Error("worker returned no audio URL");
  } catch (workerErr) {
    // Fallback: ytdl-core audio formats.
    try {
      const info = await ytdl.getInfo(url);
      const audio = ytdl.filterFormats(info.formats, "audioonly").sort((a, b) => (b.audioBitrate || 0) - (a.audioBitrate || 0));
      if (!audio.length) return fail(res, 404, "No audio format found for this video.");
      const best = audio[0];
      return ok(res, {
        result: {
          title: info.videoDetails.title,
          format: "mp3/audio",
          container: best.container,
          bitrate: best.audioBitrate,
          download_url: best.url,
          source: "ytdl-core",
          note: "Direct audio stream URL (expires after some hours). Stream/convert it on the client side.",
        },
      });
    } catch (e) {
      return fail(res, 502, "YouTube audio failed (YouTube may be blocking this server IP): " + e.message.slice(0, 250));
    }
  }
});

router.get("/ytmp4", async (req, res) => {
  const url = req.query.url;
  if (!url || !ytdl.validateURL(url)) return fail(res, 400, "Parameter 'url' must be a valid YouTube link.");
  // Preferred: AllMediaSaver worker — best mp4 with audio, plus the full list.
  try {
    const r = await allMediaSaver(String(url));
    const best = pickBestVideoFormat(r.formats);
    if (best) {
      return ok(res, {
        result: {
          title: r.title,
          thumbnail: r.thumbnail,
          format: "mp4",
          quality: best.height ? `${best.height}p` : null,
          download_url: best.url,
          formats: r.formats,
          source: "allmediasaver",
          note: "Direct format URLs (they expire after some hours). This API does not proxy the media file itself.",
        },
      });
    }
    throw new Error("worker returned no video formats");
  } catch (workerErr) {
    // Fallback: ytdl-core directly.
    try {
      const info = await ytdl.getInfo(url);
      const withAV = ytdl.filterFormats(info.formats, (f) => f.hasAudio && f.hasVideo && f.container === "mp4");
      const list = (withAV.length ? withAV : ytdl.filterFormats(info.formats, (f) => f.hasVideo))
        .slice(0, 8)
        .map((f) => ({ quality: f.qualityLabel || `${f.height}p`, container: f.container, hasAudio: f.hasAudio, url: f.url }));
      if (!list.length) return fail(res, 404, "No video formats found.");
      return ok(res, {
        result: {
          title: info.videoDetails.title,
          format: "mp4",
          formats: list,
          source: "ytdl-core",
          note: "Direct format URLs (they expire after some hours). This API does not proxy the media file itself.",
        },
      });
    } catch (e) {
      return fail(res, 502, "YouTube video failed (YouTube may be blocking this server IP): " + e.message.slice(0, 250));
    }
  }
});

/* ----------------------------- TikTok download --------------------------- */
// Tries tikwm first (downloadable URLs), falls back to the AllMediaSaver worker.

router.get("/ttdl", async (req, res) => {
  const url = req.query.url;
  if (!url) return fail(res, 400, "Parameter 'url' (TikTok link) is required.");
  // Preferred: tikwm — its play URLs are directly downloadable, while the
  // AllMediaSaver worker's TikTok format URLs often refuse downloads (403).
  try {
    const { status, data } = await fetchJSON(`https://www.tikwm.com/api/?url=${encodeURIComponent(url)}`);
    if (status !== 200 || !data || data.code !== 0 || !data.data) {
      throw new Error("TikTok fetch failed: " + ((data && data.msg) || "unknown error"));
    }
    const d = data.data;
    const images = Array.isArray(d.images) ? d.images.filter((x) => typeof x === "string" && x) : [];
    const isPhoto = images.length > 0;
    return ok(res, {
      result: {
        title: d.title || "",
        author: d.author ? d.author.nickname : "",
        cover: d.cover,
        // For photo posts tikwm's `play` is only the music track — never
        // present it as a video. The photos themselves are in `images`.
        no_watermark: isPhoto ? null : d.play,
        watermark: isPhoto ? null : d.wmplay,
        images,
        type: isPhoto ? "photo" : "video",
        music: d.music,
        duration: d.duration,
        source: "tikwm",
      },
    });
  } catch (tikwmErr) {
    // Fallback: AllMediaSaver worker.
    try {
      const r = await allMediaSaver(String(url));
      const best = pickBestVideoFormat(r.formats);
      if (best) {
        return ok(res, {
          result: {
            title: r.title,
            author: r.uploader,
            cover: r.thumbnail,
            no_watermark: best.url,
            formats: r.formats,
            images: [],
            type: "video",
            music: pickAudioUrl(r),
            duration: r.duration,
            source: "allmediasaver",
          },
        });
      }
      throw new Error("worker returned no video formats");
    } catch (e) {
      return fail(res, 502, "TikTok download failed: " + e.message);
    }
  }
});

/* -------------------------------- QR code -------------------------------- */

async function qrHandler(req, res) {
  const text = req.query.text || req.query.q;
  if (!text) return fail(res, 400, "Parameter 'text' is required. Example: /api/qrcode?text=Hello");
  try {
    const buf = await QRCode.toBuffer(String(text), { type: "png", width: 512, margin: 2 });
    res.type("png").send(buf);
  } catch (e) {
    return fail(res, 500, "QR generation failed: " + e.message);
  }
}
router.get("/qrcode", qrHandler);
router.get("/qrcodegenerator", qrHandler);

/* --------------------------------- Memes --------------------------------- */

async function memeHandler(req, res) {
  let count = parseInt(req.query.count || "1", 10);
  if (isNaN(count) || count < 1) count = 1;
  if (count > 25) count = 25;
  try {
    const { status, data } = await fetchJSON(`https://meme-api.com/gimme/${count}`);
    if (status !== 200 || !data) return fail(res, 502, "Meme service failed.");
    const memes = data.memes || [data];
    return ok(res, {
      count: memes.length,
      result: memes.map((m) => ({ title: m.title, url: m.url, subreddit: m.subreddit, author: m.author, nsfw: m.nsfw })),
    });
  } catch (e) {
    return fail(res, 502, "Meme failed: " + e.message);
  }
}
router.get("/meme", memeHandler);
router.get("/randommeme", memeHandler);

/* ---------------------------------- Fact --------------------------------- */

const FALLBACK_FACTS = [
  "Honey never spoils — archaeologists found 3,000-year-old honey in Egyptian tombs that is still edible.",
  "Octopuses have three hearts and blue blood.",
  "The first computer bug was a real moth found in a Harvard computer in 1947.",
  "Bananas are berries, but strawberries are not (botanically speaking).",
  "A day on Venus is longer than a year on Venus.",
];

async function factHandler(req, res) {
  try {
    const { status, data } = await fetchJSON("https://uselessfacts.jsph.pl/api/v2/facts/random?language=en");
    if (status === 200 && data && data.text) return ok(res, { result: data.text, source: "uselessfacts" });
    throw new Error("bad response");
  } catch {
    const fact = FALLBACK_FACTS[Math.floor(Math.random() * FALLBACK_FACTS.length)];
    return ok(res, { result: fact, source: "builtin-fallback" });
  }
}
router.get("/fact", factHandler);
router.get("/tahukahkamu", factHandler);

/* ------------------------------ Image search ----------------------------- */

router.get("/gimage", async (req, res) => {
  const q = req.query.q || req.query.query;
  if (!q) return fail(res, 400, "Parameter 'q' is required.");
  // Primary: DuckDuckGo image search (vqd token flow).
  try {
    const page = await fetchJSON(`https://duckduckgo.com/?q=${encodeURIComponent(q)}&iax=images&ia=images`);
    const vqdMatch = page.raw && page.raw.match(/vqd=([\d-]+)/);
    if (vqdMatch) {
      const vqd = vqdMatch[1];
      const { data } = await fetchJSON(
        `https://i.duckduckgo.com/i.js?l=us-en&o=json&q=${encodeURIComponent(q)}&vqd=${vqd}&f=,,,&p=1`,
        { headers: { Referer: "https://duckduckgo.com/" } }
      );
      const results = (data && data.results ? data.results : [])
        .slice(0, 10)
        .map((r) => ({ title: r.title, image: r.image, thumbnail: r.thumbnail, source: r.url }));
      if (results.length) return ok(res, { result: results, source: "duckduckgo-images" });
    }
    throw new Error("ddg images empty");
  } catch (e) {
    // Fallback: Wikimedia Commons API (keyless).
    try {
      const api = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(q + " filetype:bitmap")}&gsrnamespace=6&prop=imageinfo&iiprop=url&iiurlwidth=400&format=json&gsrlimit=10`;
      const { data } = await fetchJSON(api);
      const pages = data && data.query && data.query.pages ? Object.values(data.query.pages) : [];
      const results = pages
        .filter((p) => p.imageinfo && p.imageinfo.length)
        .map((p) => ({ title: p.title, image: p.imageinfo[0].url, thumbnail: p.imageinfo[0].thumburl || p.imageinfo[0].url, source: p.imageinfo[0].descriptionurl }));
      if (results.length) return ok(res, { result: results, source: "wikimedia-commons" });
      return fail(res, 404, "No images found for: " + q);
    } catch (e2) {
      return fail(res, 502, "Image search failed: " + e2.message);
    }
  }
});

/* ---------------------------- Website screenshot -------------------------- */

router.get("/ssweb", async (req, res) => {
  const url = req.query.url;
  if (!url) return fail(res, 400, "Parameter 'url' is required. Example: /api/ssweb?url=https://example.com");
  try {
    const shot = `https://s.wordpress.com/mshots/v1/${encodeURIComponent(url)}?w=1280`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 25000);
    const r = await fetch(shot, { signal: ctrl.signal, headers: { "User-Agent": UA } });
    clearTimeout(t);
    const buf = Buffer.from(await r.arrayBuffer());
    const type = r.headers.get("content-type") || "";
    if (!r.ok || !type.startsWith("image/") || buf.length < 8000) {
      return fail(res, 502, "Screenshot service did not return a ready screenshot (the site may still be generating — try again in a few seconds).");
    }
    res.type(type).send(buf);
  } catch (e) {
    return fail(res, 502, "Screenshot failed: " + e.message);
  }
});

module.exports = router;
