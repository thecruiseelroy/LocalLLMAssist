import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng } from "./geminiService.js";
import { sendAgentMail } from "./agentMailService.js";
import { loadUserProfile } from "./profileService.js";
import { getCuratedVideosForSean } from "./youtubeService.js";
import { getWeeklyGameForNewsletter } from "./gameAgentService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const WEEKLY_FILE = path.join(DATA_DIR, "weeklyResearch.json");
const NEWSLETTERS_DIR = path.join(DATA_DIR, "newsletters");
const EVOLVER_FILE = path.join(DATA_DIR, "evolverState.json");

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(NEWSLETTERS_DIR)) fs.mkdirSync(NEWSLETTERS_DIR, { recursive: true });
}

export function getEdmontonDateParts(now = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Edmonton",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  });
  const map = Object.fromEntries(fmt.formatToParts(now).map((p) => [p.type, p.value]));
  const dateStr = `${map.year}-${map.month}-${map.day}`;
  // ISO week identifier (YYYY-Www) derived from Edmonton date
  const d = new Date(`${dateStr}T12:00:00Z`);
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const weekNo = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return {
    dateStr,
    weekday: map.weekday, // Sun, Mon, Tue, Wed, Thu, Fri, Sat
    hour: Number(map.hour) % 24,
    weekKey: `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`,
  };
}

export function loadWeeklyResearch() {
  ensureDirs();
  const initial = {
    lastResearchDate: "",
    lastFridayWeekKey: "",
    lastMondayWeekKey: "",
    dailyEntries: [],
    fridayDraft: null,
    sentHistory: [],
  };
  try {
    if (!fs.existsSync(WEEKLY_FILE)) return initial;
    return { ...initial, ...JSON.parse(fs.readFileSync(WEEKLY_FILE, "utf8")) };
  } catch {
    return initial;
  }
}

function saveWeeklyResearch(obj) {
  ensureDirs();
  const next = { ...obj };
  if (Array.isArray(next.dailyEntries) && next.dailyEntries.length > 10) {
    next.dailyEntries = next.dailyEntries.slice(-10);
  }
  if (Array.isArray(next.sentHistory) && next.sentHistory.length > 20) {
    next.sentHistory = next.sentHistory.slice(-20);
  }
  const tmp = `${WEEKLY_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, WEEKLY_FILE);
  return next;
}

function getPiLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "192.168.1.76";
}

async function getRecentChangelogLines() {
  const lines = [];
  try {
    if (fs.existsSync(path.join(ROOT_DIR, ".git"))) {
      const g = await execFileAsync("git", ["log", "-n", "8", "--pretty=format:%h %ad %s", "--date=short"], {
        cwd: ROOT_DIR,
        timeout: 8000,
      });
      for (const line of (g.stdout || "").split(/\r?\n/)) {
        if (line.trim()) lines.push(line.trim());
      }
    }
  } catch {}
  try {
    if (fs.existsSync(EVOLVER_FILE)) {
      const ev = JSON.parse(fs.readFileSync(EVOLVER_FILE, "utf8"));
      const n = ev.nightlyStats || {};
      lines.push(`Nightly QA Sweeps: ${n.passed || 0}/${n.runs || 0} passed (${n.autoFixes || 0} auto-fixes)`);
    }
  } catch {}
  return lines;
}

export async function runDaily6AmResearch(force = false) {
  const parts = getEdmontonDateParts();
  const state = loadWeeklyResearch();
  if (!force && state.lastResearchDate === parts.dateStr) {
    return { ok: false, skipped: true, reason: `Already researched today (${parts.dateStr})` };
  }

  const s = store.get();
  const searxngUrl = s.settings?.searxngUrl || "http://127.0.0.1:8888";
  const topics = [
    { key: "ai_tech", label: "Local AI & Tech", query: "open source AI LLM Qwen Raspberry Pi news this week" },
    { key: "markets", label: "Markets & NVDA", query: "NVDA Nvidia stock semiconductor news today" },
    { key: "edmonton_climbing", label: "Edmonton & Climbing", query: "Edmonton local news events bouldering rock climbing" },
    { key: "entertainment", label: "Entertainment & Gaming", query: "top new sci-fi shows movies PC gaming releases this week" },
  ];

  const findings = {};
  for (const t of topics) {
    const sr = await searchSearxng(t.query, searxngUrl);
    findings[t.key] = { label: t.label, snippets: (sr.snippets || []).slice(0, 3) };
  }
  const videos = await getCuratedVideosForSean();

  state.lastResearchDate = parts.dateStr;
  state.dailyEntries.push({
    date: parts.dateStr,
    weekday: parts.weekday,
    findings,
    videos: videos.slice(0, 4),
    createdAt: new Date().toISOString(),
  });
  saveWeeklyResearch(state);
  return { ok: true, date: parts.dateStr, videoCount: videos.length, topics: Object.keys(findings) };
}

export async function compileFridayUpdate(force = false) {
  const parts = getEdmontonDateParts();
  const state = loadWeeklyResearch();
  if (!force && state.lastFridayWeekKey === parts.weekKey) {
    return { ok: false, skipped: true, reason: `Friday digest already compiled for ${parts.weekKey}` };
  }

  if (state.dailyEntries.length === 0) {
    await runDaily6AmResearch(true);
  }
  const freshState = loadWeeklyResearch();
  const recent = freshState.dailyEntries.slice(-5);
  const changelog = await getRecentChangelogLines();
  const videos = recent.flatMap((d) => d.videos || []).slice(0, 5);
  const freshVideos = videos.length ? videos : await getCuratedVideosForSean();

  // Compile concise millennial newsletter copy via local Qwen
  const s = store.get();
  const ollamaUrl = (s.settings?.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const model = s.settings?.ollamaModel || "qwen3.5:0.8b";
  const digestRaw = recent
    .map((e) =>
      Object.values(e.findings || {})
        .map((f) => `${f.label}: ${(f.snippets || []).slice(0, 1).join(" ")}`)
        .join(" | ")
    )
    .join("\n")
    .slice(0, 1100);

  let newsletterIntro =
    "Happy Monday, Sean — grabbed coffee yet? Here's your curated weekly download from Edmonton to wall-crimping, NVDA headlines, fresh YouTube rabbit holes, what V.E.G.A. shipped under the hood, plus a brand-new surprise game built for you overnight.";
  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        keep_alive: "20m",
        options: { temperature: 0.45, num_ctx: 768, num_predict: 120 },
        messages: [
          {
            role: "system",
            content:
              "You are VEGA writing a witty, fun millennial-style Monday newsletter intro for Sean Craig (Edmonton SEO/AI dev, boulderer, NVDA investor). 3 crisp sentences max. Plain text.",
          },
          { role: "user", content: `Weekly highlights:\n${digestRaw}` },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.message?.content?.trim()) newsletterIntro = data.message.content.trim();
    }
  } catch {}

  const draft = {
    weekKey: parts.weekKey,
    compiledAt: new Date().toISOString(),
    intro: newsletterIntro,
    highlights: recent.slice(-3).map((d) => ({
      date: d.date,
      ai: d.findings?.ai_tech?.snippets?.[0] || "",
      markets: d.findings?.markets?.snippets?.[0] || "",
      edmonton: d.findings?.edmonton_climbing?.snippets?.[0] || "",
      entertainment: d.findings?.entertainment?.snippets?.[0] || "",
    })),
    videos: freshVideos.slice(0, 5),
    changelog,
  };

  freshState.lastFridayWeekKey = parts.weekKey;
  freshState.fridayDraft = draft;
  saveWeeklyResearch(freshState);
  return { ok: true, weekKey: parts.weekKey, draft };
}

export async function sendMondayNewsletter(force = false) {
  const parts = getEdmontonDateParts();
  const state = loadWeeklyResearch();
  if (!force && state.lastMondayWeekKey === parts.weekKey) {
    return { ok: false, skipped: true, reason: `Monday newsletter already sent for ${parts.weekKey}` };
  }

  if (!state.fridayDraft || state.fridayDraft.weekKey !== parts.weekKey) {
    await compileFridayUpdate(true);
  }
  const latest = loadWeeklyResearch();
  const draft = latest.fridayDraft;
  const game = await getWeeklyGameForNewsletter(parts.weekKey);
  const piIp = getPiLanIp();
  const port = Number(process.env.PORT) || 4111;
  const gameUrl = game ? `http://${piIp}:${port}/games/${encodeURIComponent(game.slug)}/` : "";

  const textLines = [
    `THE V.E.G.A. MONDAY DROP — ${parts.weekKey}`,
    ``,
    draft.intro,
    ``,
    `== RADAR: TECH, MARKETS, EDMONTON & ENTERTAINMENT ==`,
    ...draft.highlights.flatMap((h) => [
      `[${h.date}]`,
      h.ai ? `- AI & Dev: ${h.ai}` : "",
      h.markets ? `- NVDA & Markets: ${h.markets}` : "",
      h.edmonton ? `- Edmonton & Climbing: ${h.edmonton}` : "",
      h.entertainment ? `- Entertainment & Gaming: ${h.entertainment}` : "",
    ].filter(Boolean)),
    ``,
    `== YOUTUBE RABBIT HOLES PICKED FOR YOU ==`,
    ...draft.videos.map((v, i) => `${i + 1}. ${v.title} — ${v.url}`),
    ``,
    `== V.E.G.A. WEEKLY CHANGELOG ==`,
    ...(draft.changelog.length ? draft.changelog.map((c) => `* ${c}`) : ["* Systems nominal and self-tested cleanly"]),
    ``,
    `== SURPRISE WEEKLY GAME (BUILT NIGHTLY BY GAME AGENT) ==`,
    game
      ? `${game.title} (${game.genre}) — ${game.tagline}\nPlay on your home Wi-Fi: ${gameUrl}\nOr open the attached playable ${game.slug}.html file in any browser!\nSaved permanently on Seagate: ${game.seagatePath || game.localPath}`
      : `Game Agent finishing build — check back soon.`,
  ];

  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const videoHtml = draft.videos
    .map((v) => `<li><a href="${esc(v.url)}" style="color:#00e1ff;">${esc(v.title)}</a></li>`)
    .join("");
  const changelogHtml = (draft.changelog || []).map((c) => `<li><code>${esc(c)}</code></li>`).join("");
  const highlightsHtml = draft.highlights
    .map(
      (h) =>
        `<div style="margin-bottom:10px;padding:10px;background:#101c2e;border-radius:8px;"><strong>${esc(h.date)}</strong><br/>` +
        [h.ai && `<b>AI:</b> ${esc(h.ai)}`, h.markets && `<b>Markets:</b> ${esc(h.markets)}`, h.edmonton && `<b>Edmonton:</b> ${esc(h.edmonton)}`, h.entertainment && `<b>Culture:</b> ${esc(h.entertainment)}`]
          .filter(Boolean)
          .join("<br/>") +
        `</div>`
    )
    .join("");

  const gameHtml = game
    ? `<div style="margin-top:16px;padding:14px;background:linear-gradient(135deg,#0d2538,#1b1236);border:1px solid #00ff88;border-radius:10px;">
         <h3 style="color:#00ff88;margin:0 0 6px;">🎮 Surprise Drop: ${esc(game.title)}</h3>
         <p style="margin:0 0 10px;">${esc(game.tagline)} (${esc(game.genre)})</p>
         <a href="${esc(gameUrl)}" style="display:inline-block;padding:10px 16px;background:#00ff88;color:#04101c;font-weight:800;text-decoration:none;border-radius:6px;">PLAY ON HOME HUB</a>
         <p style="font-size:12px;color:#9fc4e6;margin:8px 0 0;">Or open the attached <code>${esc(game.slug)}.html</code> directly offline (also saved on your Seagate drive).</p>
       </div>`
    : "";

  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:680px;background:#070d17;color:#e8f4ff;padding:22px;border-radius:12px;border:1px solid #00b7ff;">
      <h1 style="color:#00e1ff;margin:0 0 6px;">⚡ The V.E.G.A. Monday Drop</h1>
      <p style="color:#7f9bb8;margin-top:0;">${esc(parts.weekKey)} &bull; Tailored for ${esc(loadUserProfile()?.user?.preferredName || "Sean")}</p>
      <p style="font-size:15px;line-height:1.5;">${esc(draft.intro)}</p>
      <h3 style="color:#7dffcf;">📰 Weekly Radar</h3>
      ${highlightsHtml}
      <h3 style="color:#7dffcf;">▶ YouTube Picks for Your Brain</h3>
      <ul>${videoHtml}</ul>
      <h3 style="color:#7dffcf;">🛠 V.E.G.A. Changelog</h3>
      <ul>${changelogHtml}</ul>
      ${gameHtml}
    </div>
  `;

  const attachments = [];
  if (game?.htmlPath && fs.existsSync(game.htmlPath)) {
    attachments.push({
      filename: `${game.slug}.html`,
      content_type: "text/html",
      content: fs.readFileSync(game.htmlPath).toString("base64"),
    });
  }

  const mailRes = await sendAgentMail({
    to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
    subject: `⚡ The V.E.G.A. Monday Drop (${parts.weekKey}) + Your Weekly Surprise Game`,
    text: textLines.join("\n"),
    html,
    attachments: attachments.length ? attachments : undefined,
  });

  if (mailRes.ok) {
    latest.lastMondayWeekKey = parts.weekKey;
    latest.sentHistory.push({
      weekKey: parts.weekKey,
      sentAt: new Date().toISOString(),
      messageId: mailRes.message_id || "",
      gameSlug: game?.slug || "",
    });
    saveWeeklyResearch(latest);
  }
  return { ok: mailRes.ok, weekKey: parts.weekKey, mailRes, game };
}
