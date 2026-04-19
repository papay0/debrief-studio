# Debrief Studio

Record a short-form news show where you interview a pixel-art AI co-host named **Claudio**. You talk. Claudio talks back. In real time.

It runs in your browser. No cloud, no login, no hosting bill — just your laptop and two API keys.

---

## What it does

- **Live voice conversation** with an AI co-host via OpenAI's Realtime API. Low-latency, full duplex, real back-and-forth.
- **You're on camera, the background is swapped** — your webcam feed gets a clean cut-out using Robust Video Matting, then dropped onto a background of your choice (modern office, library, cozy flat, etc.).
- **Claudio is a walking pixel-art sprite.** He has an office: desk + monitor, yoga mat, coffee table. He wanders between them while you talk. When he needs to look something up online, he walks to the desk and the monitor glows cyan.
- **He can actually search the web** via Tavily, so he knows about things that happened after his training cutoff.
- **Broadcast chrome overlay**: red REC clock in the corner, show logo, lower-third with segment title + handle, source card that pops up when Claudio cites something.
- **Show him anything on screen.** Paste a URL — it loads as a live iframe in the content slot. Upload an image. Click "Show Claudio" and he literally sees what you see via vision input.
- **Two personas out of the box**: Sassy Claudio (spicy takes, verse voice) and Professorial Claudio (thoughtful explainer, sage voice).
- **Records your conversation** to MP4 (or WebM fallback) with mixed audio — you + Claudio.

Designed for one person on a MacBook Pro making short YouTube clips about AI news.

---

## Running it

You need Node.js 20+ and two API keys.

```bash
# 1. Clone + install
git clone https://github.com/YOUR_USERNAME/debrief-studio.git
cd debrief-studio
npm install

# 2. Copy the env template and fill in your keys
cp .env.local.example .env.local
# edit .env.local:
#   OPENAI_API_KEY=sk-...       ← needs Realtime API access
#   TAVILY_API_KEY=tvly-...     ← free tier at tavily.com gives you 1000 searches/month

# 3. Start it
npm run dev

# 4. Open http://localhost:3000 in Chrome (Safari if you want to use an iPhone as camera via Continuity)
```

Click **Talk to Claudio** and start the segment.

---

## The controls (right sidebar)

- **Camera** — pick your webcam. iPhone works via Continuity Camera in Safari.
- **Background** — pick the virtual room behind you.
- **Persona** — Sassy or Professorial Claudio.
- **Briefing** — paste an article, notes, or context. Line 1 becomes the on-screen segment title. Line 2+ become topic chips. Claudio reads this before you start talking.
- **Content → URL (Live)** — loads a live interactive iframe in the center (scroll it, click it).
- **Content → URL (Snapshot)** — loads a rendered screenshot instead (for sites that block iframing, like NYT or X).
- **Content → Image** — upload or paste an image (charts, screenshots).
- **Record** — records the composed view as MP4.
- **Talk to Claudio / End conversation** — starts and ends the live session.
- **Show Claudio** (during a session) — sends Claudio a JPEG of what's on screen so he can comment on it.

---

## Recording, honestly

The built-in **Record** button works great for talking-head takes (no iframe). For takes **with live iframes** — where you're scrolling and clicking a website on camera — the browser's tab-capture path is fragile and sometimes records a blank iframe. The pragmatic move: use **QuickTime** (Cmd+Shift+5 on macOS) or **OBS** to screen-record the Debrief Studio window. They capture the GPU compositor output directly and always include everything on screen.

Think of Debrief Studio as the **set** — the live composition you look at. Recording can be external; that's how real shows do it.

---

## What you'll need from OpenAI

A key with access to the **Realtime API** (`gpt-realtime-mini` model). The app mints a short-lived ephemeral token server-side and uses WebRTC to stream audio — your long-lived key never leaves the Next.js server.

Budget: roughly **$30/month** for moderate use at current Realtime mini pricing. Your mileage will vary.

---

## Credits

Built with **Next.js + TypeScript + Tailwind**, **shadcn/ui**, **OpenAI Realtime API**, **Robust Video Matting** (ONNX Runtime Web) for background removal, **Tavily** for web search, **WordPress mShots** for URL screenshots, and **MediaRecorder** for in-browser MP4 output.

The pixel-art avatar and office scene are hand-drawn in canvas — no sprite sheet.

---

## License

MIT.
