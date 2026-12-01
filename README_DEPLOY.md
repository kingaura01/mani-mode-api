# MANI MODE API — Deploy Guide

**Developer: Mani Mode**

Apni khud ki working API service — ADEEL-XTECH style endpoints + docs homepage, lekin **bilkul free aur open: koi token, koi key nahi** — koi bhi, kahin se bhi, seedha call kar sakta hai.
API ka brand naam "MANI MODE API" hai aur har JSON response mein `"Developer": "Mani Mode"` ata hai.

## Kya kya chalta hai

- `/` — docs homepage
- `/health` — health check: `{"status":"ok","service":"mani-mode-api","version":"1.0.0","developer":"Mani Mode"}`
- `/api/gemini?text=` `/api/gpt?q=` — AI chat (Google Gemini, key chahiye)
- `/api/translate?text=&to=` — translation
- `/api/weather?city=` — weather (bina key)
- `/api/githubstalk?username=` — GitHub profile lookup
- `/api/search?q=` `/api/ytsearch?q=` `/api/gimage?q=` — search
- `/api/allmedia?url=` (alias `/api/download?url=`) — all-in-one media downloader: kisi bhi platform (YouTube, TikTok, Instagram, Facebook waghera) ka link dein, title/thumbnail/direct download formats mil jayenge (media-saver backend)
- `/api/ytdl?url=` `/api/ytmp3?url=` `/api/ytmp4?url=` — YouTube info + direct format URLs (media proxy nahi hota) — ab media-saver backend pehle try hota hai, fallback ytdl-core hai, is liye zyada platforms/hosts par chalta hai
- `/api/ttdl?url=` — TikTok no-watermark links — media-saver backend pehle, fallback tikwm
- `/api/qrcode?text=` — QR code PNG (alias `/api/qrcodegenerator`)
- `/api/ssweb?url=` — website screenshot (image)
- `/api/meme` `/api/randommeme?count=` — memes
- `/api/fact` (alias `/api/tahukahkamu`) — random fact

## Free & Open — koi token nahi

- Is API mein **koi token/key system nahi hai**. Har `/api/*` endpoint bilkul open hai — koi bhi baghair token ke call kar sakta hai, jawab seedha JSON mein milta hai.
- Sirf ek server-side key hai: `GEMINI_API_KEY` — ye sirf server par rehti hai aur sirf `/api/gemini` aur `/api/gpt` ko power deti hai. API use karne walon ko ye key kabhi nahi chahiye aur na hi unhein nazar ati hai.

## Zaroori environment variables

| Variable | Lazmi? | Kaam |
|---|---|---|
| `PORT` | Host khud deta hai | Server port |
| `GEMINI_API_KEY` | Sirf AI endpoints ke liye | Google AI Studio se free key (aistudio.google.com/apikey) — sirf server-side |

**Note:** `GEMINI_API_KEY` sirf host ke Variables mein daalna hai — chat mein ya GitHub repo mein kabhi share mat karna. Agar key na ho to baqi saari API chalti rahegi, sirf `/api/gemini` aur `/api/gpt` clear error dein ge.

## Railway par deploy

1. Is project ko apne GitHub repo mein push karein (bot wale repo se alag repo behtar hai).
2. Railway → New Project → Deploy from GitHub repo → ye repo select karein.
3. Railway auto-detect karega: install `npm install`, start `npm start` (package.json mein pehle se hai).
4. Service → Variables mein sirf ye add karein:
   - `GEMINI_API_KEY` = apni Gemini key (sirf AI endpoints ke liye)
   - `PORT` Railway khud set kar deta hai, daalne ki zaroorat nahi.
5. Deploy ho jaye to domain kholein: `https://your-service.up.railway.app/` par docs page aur `/health` par ok ana chahiye.
6. Test: `https://your-service.up.railway.app/api/weather?city=Karachi` — koi token nahi, seedha jawab ayega.

## Render par deploy

1. Render → New → Web Service → GitHub repo connect karein.
2. Build Command: `npm install` — Start Command: `npm start` — Runtime: Node.
3. Environment tab mein sirf `GEMINI_API_KEY` add karein (`PORT` Render khud deta hai).
4. Deploy → `https://your-service.onrender.com/` par docs page khul jayega. (Free plan par service so jati hai, pehli request par jagti hai — thora wait karna parta hai.)

## Local test

```bash
npm install
GEMINI_API_KEY=yourkey node index.js
curl "http://localhost:3000/health"
curl "http://localhost:3000/api/weather?city=Karachi"
```

## WhatsApp bot (ANNU-DON) mein use karna ho to

Bot ke plugin se bas ek fetch call karni hai, masalan:
`https://your-api-domain/api/ttdl?url=TIKTOK_LINK` — koi token nahi chahiye, jawab JSON mein ayega, wahan se `result.no_watermark` link nikaal kar bhej dein.
