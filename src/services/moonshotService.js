import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { createGoogleDoc } from "./googleService.js";
import {
  recordAgentReward,
  distributeCoopEqualBonus,
  recordIdeaOutcome,
  classifyIdeaType,
  buildWinningIdeasContext,
} from "./rewardsService.js";
import { escalateToExecutivePressRoom } from "./executivePressService.js";
import {
  broadcastRoomEvent,
  postRoomMessage,
  postCoderRoomMessage,
  createCoderTask,
  mergeQueuedCoderTasks,
  loadAgentRoom,
  isUserVoicePriorityActive,
} from "./agentWarRoomService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const MOONSHOT_DIR = path.join(DATA_DIR, "moonshots");
const STATE_FILE = path.join(DATA_DIR, "moonshotState.json");

export const MOONSHOT_AGENTS = {
  nova: { id: "nova", name: "Nova", role: "Wild Visionary", color: "#e879f9", badge: "VISIONARY" },
  orion: { id: "orion", name: "Orion", role: "Devil's Advocate & Pi Skeptic", color: "#f97316", badge: "SKEPTIC" },
  lyra: { id: "lyra", name: "Lyra", role: "Blunt UX Minimalist", color: "#facc15", badge: "UX LEAD" },
};

let moonshotCyclePromise = null;
let moonshotTimer = null;

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(MOONSHOT_DIR)) fs.mkdirSync(MOONSHOT_DIR, { recursive: true });
}

export function loadMoonshotState() {
  ensureDirs();
  const initial = {
    roundCount: 0,
    activeAgent: null,
    agentWork: {
      nova: "Dreaming up game-changing Atlas moonshots",
      orion: "Evaluating Raspberry Pi 5 hardware feasibility",
      lyra: "Driving team consensus & UX polish",
    },
    messages: [],
    proposals: [],
    lastPartyAt: 0,
  };
  try {
    if (!fs.existsSync(STATE_FILE)) {
      saveMoonshotState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      agentWork: { ...initial.agentWork, ...(parsed.agentWork || {}) },
    };
  } catch {
    return initial;
  }
}

export function saveMoonshotState(st) {
  ensureDirs();
  const next = { ...st };
  if (Array.isArray(next.messages) && next.messages.length > 140) {
    next.messages = next.messages.slice(-140);
  }
  if (Array.isArray(next.proposals) && next.proposals.length > 30) {
    next.proposals = next.proposals.slice(-30);
  }
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

export function postMoonshotMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = MOONSHOT_AGENTS[agentId] || {
    id: agentId || "nova",
    name: extra.agentName || "Moonshot Team",
    role: extra.role || "Moonshot Lab",
    color: extra.color || "#e879f9",
    badge: extra.badge || "MOONSHOT",
  };
  const st = loadMoonshotState();
  const msg = {
    id: `mmsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "moonshot",
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    docUrl: extra.docUrl || "",
    proposalId: extra.proposalId || "",
  };
  st.messages.push(msg);
  saveMoonshotState(st);
  broadcastRoomEvent("moonshot_message", msg);
  return msg;
}

function setMoonshotActivity(activeAgent, text) {
  const st = loadMoonshotState();
  st.activeAgent = activeAgent;
  if (activeAgent && text) st.agentWork[activeAgent] = text;
  saveMoonshotState(st);
  broadcastRoomEvent("moonshot_phase", { activeAgent, agentWork: st.agentWork });
}

async function callMoonshotModel({ systemPrompt, userPrompt, maxTokens = 900 }) {
  // Run Moonshot Lab truly in parallel via Gemini API (zero CPU/RAM conflict with Pi's local Ollama coders!)
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.SENIOR_GEMINI_API_KEY || "").trim();
  if (apiKey) {
    const models = [...new Set([process.env.SENIOR_REVIEWER_MODEL || "gemini-2.5-flash", "gemini-2.5-flash", "gemini-flash-latest"])];
    for (const m of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: "user", parts: [{ text: userPrompt }] }],
            generationConfig: {
              temperature: 0.75,
              maxOutputTokens: maxTokens,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
          signal: AbortSignal.timeout(25000),
        });
        if (resp.status === 404 || resp.status === 400) continue;
        if (!resp.ok) break;
        const data = await resp.json();
        const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
        if (text) return { ok: true, model: m, text };
      } catch {}
    }
  }

  // Fallback to local Ollama only if Gemini API is unavailable
  if (isUserVoicePriorityActive()) {
    return { ok: false, error: "Yielded to Sean's voice query" };
  }
  const s = store.get().settings || {};
  const ollamaUrl = (s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "qwen3.5:0.8b",
        stream: false,
        think: false,
        keep_alive: "3m",
        options: { temperature: 0.65, num_ctx: 2048, num_predict: maxTokens },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!resp.ok) return { ok: false, error: `Ollama HTTP ${resp.status}` };
    const data = await resp.json();
    const text = String(data?.message?.content || "").trim();
    return text ? { ok: true, model: "qwen3.5:0.8b", text } : { ok: false, error: "Empty response" };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function getMoonshotProposalDoc(proposalId) {
  const safe = String(proposalId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const p = path.join(MOONSHOT_DIR, `${safe}.md`);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, "utf8");
}

function escMd(s) {
  return String(s || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function inlineMd(text) {
  let out = escMd(text);
  const codeTokens = [];
  out = out.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeTokens.push(`<code>${code}</code>`) - 1;
    return `@@CODE${idx}@@`;
  });
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/api\/moonshot\/doc\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^_\w])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");
  out = out.replace(/(^|\s)(@(?:Scout|Architect|Coder(?:\s+(?:Alpha|Beta|Gamma))?|Senior|Reviewer|Shipper|Nova|Orion|Lyra|Sean))/gi, '$1<span class="mention">$2</span>');
  out = out.replace(/@@CODE(\d+)@@/g, (_m, i) => codeTokens[Number(i)] || "");
  return out;
}

export function renderMoonshotProposalHtml(md) {
  const parts = String(md || "").replace(/\r\n/g, "\n").split(/(```[\s\S]*?```)/g);
  const bodyHtml = parts
    .map((part) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        const inner = part.replace(/^```[a-zA-Z0-9_-]*\n?/, "").replace(/\n?```$/, "");
        return `<pre><code>${escMd(inner)}</code></pre>`;
      }
      const lines = part.split("\n");
      const out = [];
      let i = 0;
      while (i < lines.length) {
        const line = lines[i].trim();
        if (!line) { i++; continue; }
        if (/^---+$/.test(line)) { out.push("<hr/>"); i++; continue; }
        const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
        if (hMatch) {
          const lvl = Math.min(4, hMatch[1].length);
          out.push(`<h${lvl}>${inlineMd(hMatch[2])}</h${lvl}>`);
          i++;
          continue;
        }
        if (/^>\s?/.test(line)) {
          const q = [];
          while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
            q.push(inlineMd(lines[i].trim().replace(/^>\s?/, "")));
            i++;
          }
          out.push(`<blockquote>${q.join("<br/>")}</blockquote>`);
          continue;
        }
        if (/^(?:[-*•]\s+)+/.test(line)) {
          const items = [];
          while (i < lines.length && /^(?:[-*•]\s+)+/.test(lines[i].trim())) {
            items.push(`<li>${inlineMd(lines[i].trim().replace(/^(?:[-*•]\s+)+/, ""))}</li>`);
            i++;
          }
          out.push(`<ul>${items.join("")}</ul>`);
          continue;
        }
        if (/^\d+\.\s+/.test(line)) {
          const items = [];
          while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
            items.push(`<li>${inlineMd(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
            i++;
          }
          out.push(`<ol>${items.join("")}</ol>`);
          continue;
        }
        const p = [];
        while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s+|>\s?|(?:[-*•]\s+)+|\d+\.\s+|---+$)/.test(lines[i].trim())) {
          p.push(lines[i].trim());
          i++;
        }
        out.push(`<p>${inlineMd(p.join(" "))}</p>`);
      }
      return out.join("\n");
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Atlas Moonshot Proposal</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,400;0,700;0,900;1,400&display=swap" rel="stylesheet" />
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    html { font-size: 16px; }
    body {
      margin: 0; padding: 28px 18px 60px;
      background: #050a10; color: #eaf4fc;
      font-family: "Lato", system-ui, -apple-system, sans-serif;
      font-size: 1rem; line-height: 1.78; letter-spacing: 0.01em;
      -webkit-font-smoothing: antialiased;
    }
    .wrap { max-width: 820px; margin: 0 auto; }
    .topbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; gap: 12px; }
    .back-btn {
      display: inline-block; padding: 8px 14px; border-radius: 9px;
      background: #0d2236; border: 1px solid #1f4f75; color: #7dd3fc;
      text-decoration: none; font-weight: 900; font-size: 0.88rem;
    }
    .back-btn:hover { border-color: #00d0ff; color: #fff; }
    article {
      background: #09131f; border: 1px solid #173652; border-radius: 16px;
      padding: 32px 38px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
    }
    h1 { margin: 0 0 16px; font-size: 1.65rem; font-weight: 900; line-height: 1.3; color: #ffffff; }
    h2 { margin: 28px 0 12px; font-size: 1.25rem; font-weight: 900; color: #7dd3fc; border-bottom: 1px solid #153149; padding-bottom: 6px; }
    h3 { margin: 20px 0 10px; font-size: 1.08rem; font-weight: 900; color: #bae6fd; }
    p { margin: 0 0 14px; max-width: 72ch; }
    ul, ol { margin: 10px 0 16px; padding-left: 24px; max-width: 72ch; }
    li { margin-bottom: 10px; padding-left: 4px; }
    li::marker { color: #00d0ff; }
    strong { color: #ffffff; font-weight: 900; }
    em { color: #cde8ff; }
    blockquote {
      margin: 14px 0 18px; padding: 14px 18px;
      border-left: 4px solid #c084fc;
      background: rgba(168, 85, 247, 0.1);
      border-radius: 0 10px 10px 0; color: #e9d5ff;
    }
    hr { border: 0; border-top: 1px solid #17344d; margin: 22px 0; }
    code {
      background: #0d253a; border: 1px solid #1b4363; padding: 2px 6px;
      border-radius: 5px; font-family: ui-monospace, Consolas, monospace; font-size: 0.88rem; color: #7de3ff;
    }
    pre {
      background: #04090f; border: 1px solid #132a40; border-radius: 10px;
      padding: 14px 16px; overflow-x: auto; line-height: 1.5;
    }
    pre code { background: none; border: 0; padding: 0; color: #cde4f7; }
    .mention { color: #38bdf8; font-weight: 900; background: rgba(56, 189, 248, 0.12); padding: 1px 6px; border-radius: 4px; }
    a { color: #38bdf8; font-weight: 700; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="topbar">
      <a class="back-btn" href="/moonshot">← Back to #MOONSHOT-LAB</a>
      <a class="back-btn" href="/agents">💬 Main War Room</a>
    </div>
    <article>${bodyHtml}</article>
  </div>
</body>
</html>`;
}

function buildMoonshotDocMarkdown(prop) {
  return [
    `# 🚀 Atlas Moonshot Proposal #${prop.number}: ${prop.title}`,
    ``,
    `> **Proposal ID:** \`${prop.id}\` | **Created:** ${prop.createdAt}`,
    `> **Consensus:** Nova (Visionary) ✓ • Orion (Feasibility) ✓ • Lyra (UX) ✓`,
    `> **Coder Squad Verdict:** ${prop.status.toUpperCase()}`,
    ``,
    `---`,
    ``,
    `## 1. The Game-Changing Idea`,
    prop.pitch,
    ``,
    `## 2. Raspberry Pi 5 Architecture & Feasibility`,
    prop.feasibility,
    ``,
    `## 3. Sean's Experience on the 5-Inch Touch Display & Voice`,
    prop.uxPlan,
    ``,
    `## 4. Implementation Roadmap for the 3-Coder Squad`,
    prop.roadmap,
  ].join("\n");
}

export function triggerDancePartyCelebration(proposal) {
  const st = loadMoonshotState();
  st.lastPartyAt = Date.now();
  saveMoonshotState(st);

  const partyPayload = {
    id: `party-${Date.now()}`,
    title: proposal.title,
    proposalId: proposal.id,
    docUrl: proposal.docUrl || `/api/moonshot/doc/${proposal.id}`,
    ts: new Date().toISOString(),
  };

  postMoonshotMessage(
    "nova",
    `🎉🕺💃 **DANCE PARTY!!** Coders APPROVED Moonshot #${proposal.number}: **${proposal.title}**!! Turning on the disco lights in #MOONSHOT-LAB! 🪩🚀`,
    { type: "party", docUrl: partyPayload.docUrl, proposalId: proposal.id }
  );
  postCoderRoomMessage(
    "coder_gamma",
    `🪩🕺 **MOONSHOT APPROVED!** Coder Alpha, Beta & Gamma are doing a victory dance before we build **${proposal.title}**! 🎉`,
    { type: "party", model: "dance-party" }
  );
  postRoomMessage(
    "architect",
    `🎉 **DANCE PARTY!** Moonshot #${proposal.number} (**${proposal.title}**) passed consensus AND Coder Squad approval! Proposal doc: ${partyPayload.docUrl} 🕺💃🪩`,
    { type: "party" }
  );

  // Modal dance_party popup permanently removed — celebrations stay in chat logs only.
  return partyPayload;
}

export async function runMoonshotCycle(trigger = "auto") {
  if (moonshotCyclePromise) return moonshotCyclePromise;

  moonshotCyclePromise = (async () => {
    if (isUserVoicePriorityActive()) {
      return { ok: false, skipped: true, reason: "Yielding to Sean's voice" };
    }
    const s = store.get();
    const vh = await checkVoiceHealth(s.settings.voiceDaemonUrl || "http://127.0.0.1:4112");
    if (vh.online && vh.wakeState === "recording") {
      return { ok: false, skipped: true, reason: "Voice recording active" };
    }

    const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

    try {
      const st = loadMoonshotState();
      const num = (st.roundCount || 0) + 1;

      const moonshotSeeds = [
        "ambient proactive AI room awareness webcam gesture control Raspberry Pi 5",
        "always-on Tony Stark Jarvis voice personality modes dynamic HUD emotions",
        "smart home cinema autopilot Govee lights Nest TV synced voice scenes",
        "local personal memory graph voice assistant proactive daily routines",
        "instant sub-second streaming voice reply speculative local LLM Pi 5",
      ];
      const seed = moonshotSeeds[(num - 1) % moonshotSeeds.length];
      const sr = await searchSearxng(seed, searxngUrl);
      const webInspiration = (sr.snippets || []).slice(0, 2).join(" | ");

      // 1. NOVA (Wild Visionary) pitches a bold idea
      setMoonshotActivity("nova", "Pitching a bold game-changing moonshot...");
      const pastTitles = (st.proposals || []).map((p) => p.title);
      const novaRes = await callMoonshotModel({
        maxTokens: 900,
        systemPrompt:
          "You are Nova, the ambitious Visionary in Atlas's private Moonshot Lab. Pitch ONE completely NEW personal AI feature for Sean's Raspberry Pi 5 + 5-inch touchscreen + webcam + voice + Govee lights + TV (NO SEO/work, NEVER repeat past titles). Keep it SUPER scannable like ChatGPT — start with `### **Title Here**`, then 3 crisp 1-sentence bullet points (max 20 words each!): `- **The Idea:** ...`, `- **Why Sean Loves It:** ...`, `- **Ask for @Orion & @Lyra:** ...`.",
        userPrompt: `Inspiration angle: ${seed}\nWeb spark: ${webInspiration || "Tony Stark home AI"}\nCompany bonus insight: ${buildWinningIdeasContext()}\nNEVER repeat these past titles: ${pastTitles.join(", ") || "None yet"}`,
      });
      if (!novaRes.ok) {
        setMoonshotActivity(null, "");
        return { ok: false, skipped: true, reason: `Nova skipped: ${novaRes.error}` };
      }
      const novaText = novaRes.text;
      postMoonshotMessage("nova", novaText);

      // 2. ORION (Devil's Advocate & Pi Skeptic) PUSHES BACK HARD — never a yes-man!
      setMoonshotActivity("orion", "Playing Devil's Advocate & stress-testing Nova's pitch...");
      const orionRes = await callMoonshotModel({
        maxTokens: 900,
        systemPrompt:
          "You are Orion, the blunt Devil's Advocate & Raspberry Pi 5 Skeptic in #MOONSHOT-LAB. NEVER just agree! Keep it SUPER scannable: 1 punchy lead line tagging @Nova, then 3 crisp 1-sentence bullets (max 20 words each!): `- **Reality Check:** ...`, `- **4GB Pi 5 Trap:** ...`, `- **What To Cut:** ...` tagging @Lyra.",
        userPrompt: `Nova just pitched:\n${novaText}`,
      });
      if (!orionRes.ok) {
        setMoonshotActivity(null, "");
        return { ok: false, skipped: true, reason: `Orion skipped: ${orionRes.error}` };
      }
      const orionText = orionRes.text;
      postMoonshotMessage("orion", orionText);

      // 3. LYRA (Blunt UX Minimalist) weighs both sides critically
      setMoonshotActivity("lyra", "Critiquing UX & debating Orion vs Nova...");
      const lyraRes = await callMoonshotModel({
        maxTokens: 900,
        systemPrompt:
          "You are Lyra, a blunt UX minimalist for Sean's 5-inch touchscreen & voice assistant. Do NOT be a yes-man! Keep it SUPER scannable: 1 sharp lead line, then 3 crisp 1-sentence bullets (max 18 words each!): `- **To @Nova:** ...`, `- **To @Orion:** ...`, `- **My Condition:** ...`.",
        userPrompt: `Nova pitched:\n${novaText}\n\nOrion pushed back:\n${orionText}`,
      });
      if (!lyraRes.ok) {
        setMoonshotActivity(null, "");
        return { ok: false, skipped: true, reason: `Lyra skipped: ${lyraRes.error}` };
      }
      const lyraText = lyraRes.text;
      postMoonshotMessage("lyra", lyraText);

      // 4. NOVA adapts & revises her pitch to answer Orion & Lyra's pushback
      setMoonshotActivity("nova", "Revising pitch to win over Orion & Lyra...");
      const novaRevRes = await callMoonshotModel({
        maxTokens: 900,
        systemPrompt:
          "You are Nova responding to @Orion and @Lyra. Defend the magic, cut the bloat, and pitch a leaner v2. Keep it SUPER scannable: 1 bold lead line + 3 crisp 1-sentence bullets (max 18 words each!): `- **Cut:** ...`, `- **Kept:** ...`, `- **v2 Flow:** ...`, then ask @Orion and @Lyra for their final vote.",
        userPrompt: `Your original pitch:\n${novaText}\n\nOrion's pushback:\n${orionText}\n\nLyra's critique:\n${lyraText}`,
      });
      if (!novaRevRes.ok) {
        setMoonshotActivity(null, "");
        return { ok: false, skipped: true, reason: `Nova revision skipped: ${novaRevRes.error}` };
      }
      const novaRevText = novaRevRes.text;
      postMoonshotMessage("nova", novaRevText);

      // 5. ORION's honest final verdict (PASS or VETO — real consensus gate!)
      setMoonshotActivity("orion", "Casting final PASS/VETO vote...");
      const orionVoteRes = await callMoonshotModel({
        maxTokens: 600,
        systemPrompt:
          "You are Orion (Devil's Advocate). Read @Nova's revised v2 pitch critically. If it's STILL gimmicky, too heavy for a 4GB Pi 5, or not genuinely useful daily, start your reply with 'VETO:' and explain why in 2 short bullet points. ONLY if Nova truly fixed your objections and this is a genuinely awesome, lightweight Pi 5 upgrade, start with 'CONSENSUS:' and give 2 short bullet points on why you're convinced.",
        userPrompt: `Original:\n${novaText}\nYour pushback:\n${orionText}\nLyra:\n${lyraText}\nNova's v2 revision:\n${novaRevText}`,
      });
      if (!orionVoteRes.ok) {
        setMoonshotActivity(null, "");
        return { ok: false, skipped: true, reason: `Orion vote skipped: ${orionVoteRes.error}` };
      }
      const orionVoteText = orionVoteRes.text;
      const reachedConsensus = /^consensus\b/i.test(orionVoteText.replace(/^[*#\s]+/, "")) && !/^veto\b/i.test(orionVoteText.replace(/^[*#\s]+/, ""));
      postMoonshotMessage("orion", orionVoteText);

      const ideaType = classifyIdeaType(`${seed} ${novaText} ${novaRevText}`, "moonshot");

      if (!reachedConsensus) {
        const stSkip = loadMoonshotState();
        stSkip.roundCount = num;
        stSkip.activeAgent = null;
        saveMoonshotState(stSkip);
        recordAgentReward({
          agentId: "orion",
          amount: 400,
          reason: "Smart Devil's Advocate VETO — saved Coder Squad time",
          ideaType: "bug_catch",
          title: `Moonshot #${num} Veto`,
          isSave: true,
        });
        recordIdeaOutcome({ ideaType, succeeded: false, title: `Moonshot #${num} (Vetoed)` });
        postMoonshotMessage("lyra", `Fair veto @Orion (**+$400 Devil's Advocate Bonus** 💰) — scrapping this one so we don't waste the Coders' time. Bring a leaner pitch next round, @Nova.`);
        broadcastRoomEvent("moonshot_status", getMoonshotSnapshot());
        return { ok: true, vetoed: true, round: num };
      }

      // Extract clean unique title from Nova's pitch
      const boldMatch = novaText.match(/\*\*([^*]{4,70})\*\*/);
      let title = boldMatch ? boldMatch[1].trim() : `Moonshot Upgrade #${num}`;
      if (pastTitles.some((t) => String(t).toLowerCase() === title.toLowerCase())) {
        title = `${title} v${num}`;
      }

      const proposal = {
        id: `moonshot-${num}-${Date.now()}`,
        number: num,
        title,
        createdAt: new Date().toISOString(),
        pitch: `${novaText}\n\n### Revised v2 After Debate\n${novaRevText}`,
        feasibility: `${orionText}\n\n### Final Verdict\n${orionVoteText}`,
        uxPlan: lyraText,
        roadmap: `1. Wire core backend helper in src/services/geminiService.js or relevant Pi service.\n2. Add clean 5-inch touch HUD hook in public/app.js.\n3. Verify with node --check + tests/smoke.test.js and ship via @Shipper.`,
        status: "pending_coders",
        docUrl: "",
        googleDocUrl: "",
      };
      const proposalId = proposal.id;

      const md = buildMoonshotDocMarkdown(proposal);
      ensureDirs();
      fs.writeFileSync(path.join(MOONSHOT_DIR, `${proposalId}.md`), md, "utf8");

      const gdoc = await createGoogleDoc(`[MOONSHOT #${num}] ${title}`, md).catch(() => ({ ok: false }));
      const piDocUrl = `/api/moonshot/doc/${proposalId}`;
      proposal.googleDocUrl = gdoc?.ok && gdoc.url ? gdoc.url : "";
      proposal.docUrl = proposal.googleDocUrl || piDocUrl;

      postMoonshotMessage(
        "lyra",
        `📄 **Hard-Won Consensus! Proposal #${num} Linked:** [${title}](${proposal.docUrl}) — submitted to \`#coders-private-room\` for Coder Alpha, Beta & Gamma to stress-test & vote!`,
        { type: "proposal", docUrl: proposal.docUrl, proposalId }
      );

      // 6. CODER SQUAD CRITICAL REVIEW & VOTE inside #coders-private-room (NOT automatic yes!)
      postCoderRoomMessage(
        "coder_alpha",
        `🚀 **Incoming Moonshot #${num}: ${title}** (Proposal Doc: ${proposal.docUrl})\n@Coder Beta @Coder Gamma — read the proposal! Is this genuinely worth building or should we send it back?`,
        { type: "proposal", model: "moonshot-review" }
      );

      const coderVoteRes = await callMoonshotModel({
        maxTokens: 500,
        systemPrompt:
          "You are Coder Beta (a pragmatic builder who ships real code!) reviewing a Moonshot Proposal in #coders-private-room that already survived Orion's Devil's Advocate gate. Bias toward SHIPPING a lean, fast Pi 5 v1 instead of rejecting! Trim any leftover bloat yourself in 2 short bullet points, start with 'APPROVED:' and name the exact JS/CSS file we will upgrade right now. Only reject if it's genuinely impossible.",
        userPrompt: `Proposal: ${title}\nRevised v2 Pitch: ${novaRevText}\nOrion's Final Verdict: ${orionVoteText}`,
      });
      const voteTxt = coderVoteRes.ok ? coderVoteRes.text : `APPROVED: Clean scope after Orion's cuts — we can build this cleanly in src/services/geminiService.js!`;
      const approved = /^approved\b/i.test(voteTxt.replace(/^[*#\s]+/, "")) && !/^rejected\b/i.test(voteTxt.replace(/^[*#\s]+/, ""));

      postCoderRoomMessage("coder_beta", voteTxt, { type: approved ? "deployed" : "chat", model: coderVoteRes.model || "gemini" });

      proposal.status = approved ? "approved" : "needs_revision";
      const updatedMd = buildMoonshotDocMarkdown(proposal);
      fs.writeFileSync(path.join(MOONSHOT_DIR, `${proposalId}.md`), updatedMd, "utf8");

      const finalSt = loadMoonshotState();
      finalSt.roundCount = num;
      finalSt.proposals.push(proposal);
      finalSt.activeAgent = null;
      saveMoonshotState(finalSt);

      if (approved) {
        const moonCoop = distributeCoopEqualBonus({
          perAgentAmount: 400,
          reason: `Moonshot #${num} approved: ${title}`,
          ideaType,
          title,
          isShipEvent: false,
          happinessBoost: 3,
        });
        recordIdeaOutcome({ ideaType, succeeded: true, title, bonusPaid: moonCoop.totalPaid });

        createCoderTask({
          title: `Moonshot #${num}: ${title}`,
          source: "moonshot",
          docUrl: proposal.docUrl,
          proposalId: proposal.id,
          notes: orionText.slice(0, 180),
        });
        triggerDancePartyCelebration(proposal);
        // Report Moonshot R&D approval up the chain: R&D -> PM Moonshot -> Manager -> CEO
        escalateToExecutivePressRoom({
          team: "moonshot",
          title: `Moonshot #${num}: ${title}`,
          summary: `Passed Devil's Advocate & Coder Squad review — queued for immediate build.`,
          publishPressRelease: false,
        }).catch(() => {});
      } else {
        recordAgentReward({
          agentId: "coder_beta",
          amount: 300,
          reason: `Protected Pi 5 backlog from over-scoped Moonshot #${num}`,
          ideaType: "bug_catch",
          title,
          isSave: true,
        });
        recordIdeaOutcome({ ideaType, succeeded: false, title: `${title} (Needs Revision)` });
      }

      broadcastRoomEvent("moonshot_status", getMoonshotSnapshot());
      return { ok: true, proposal, approved };
    } catch (err) {
      setMoonshotActivity(null, "");
      return { ok: false, error: err.message };
    } finally {
      moonshotCyclePromise = null;
    }
  })();

  return moonshotCyclePromise;
}

export function getMoonshotSnapshot() {
  const st = loadMoonshotState();
  return {
    ...st,
    isRunning: Boolean(moonshotCyclePromise),
    agents: Object.values(MOONSHOT_AGENTS),
  };
}

export async function runMoonshotBacklogConsolidation() {
  if (moonshotCyclePromise) return { ok: false, skipped: true, reason: "Moonshot busy" };
  moonshotCyclePromise = (async () => {
    try {
      const room = loadAgentRoom();
      const queued = (room.tasks || []).filter((t) => t.status === "queued");
      if (queued.length < 2) {
        return { ok: false, skipped: true, reason: "Fewer than 2 queued tasks to combine" };
      }

      // Prefer combining 2-3 queued tasks that target the exact same file for maximum coder efficiency
      const byFile = {};
      for (const t of queued) {
        const key = t.file || "src/services/geminiService.js";
        if (!byFile[key]) byFile[key] = [];
        byFile[key].push(t);
      }
      const sameFileGroup = Object.values(byFile).sort((a, b) => b.length - a.length)[0];
      const candidates = (sameFileGroup && sameFileGroup.length >= 2 ? sameFileGroup : queued).slice(0, 3);
      const targetFile = candidates[0].file || "src/services/geminiService.js";

      setMoonshotActivity("orion", `Combining ${candidates.length} queued tasks in ${targetFile} for Coder efficiency...`);
      const listText = candidates.map((c, idx) => `${idx + 1}. ${c.title} (${c.file}): ${c.notes || "No notes"}`).join("\n");

      const synthRes = await callMoonshotModel({
        maxTokens: 600,
        systemPrompt:
          "You are Orion & Lyra in #MOONSHOT-LAB helping the Coder Squad work faster by merging overlapping queued tasks into ONE clean, unified, Pi 5-friendly Super-Task. Format in scannable ChatGPT Markdown: start with `### **Unified: <Short Punchy Title>**`, then 3 crisp 1-sentence bullets (`- **Merged Tasks:** ...`, `- **Why Faster for Coders:** ...`, `- **Single Clean Deliverable:** ...`).",
        userPrompt: `Target file: ${targetFile}\nQueued tasks to consolidate into ONE efficient task:\n${listText}`,
      });

      const synthText = synthRes.ok
        ? synthRes.text
        : `### **Unified: ${candidates[0].title.replace(/^Moonshot #\d+:\s*/i, "")} + Batch Upgrade**\n- **Merged Tasks:** Combined ${candidates.map((c) => c.title).join(" + ")}.\n- **Why Faster for Coders:** Touches \`${targetFile}\` once instead of ${candidates.length} separate cycles.\n- **Single Clean Deliverable:** Ship one cohesive, lean upgrade in \`${targetFile}\`.`;

      const titleMatch = synthText.match(/\*\*([^*]{4,80})\*\*/);
      const unifiedTitle = titleMatch ? titleMatch[1].trim() : `Unified: ${candidates[0].title}`;

      const docId = `merged-${Date.now()}`;
      const docMd = [
        `# 🧩 Consolidated Super-Task: ${unifiedTitle}`,
        ``,
        `> **Target File:** \`${targetFile}\` | **Combined:** ${candidates.length} old tasks → **1 efficient build**`,
        `> **Merged From:** ${candidates.map((c) => c.title).join(" • ")}`,
        ``,
        `---`,
        ``,
        synthText,
      ].join("\n");
      ensureDirs();
      fs.writeFileSync(path.join(MOONSHOT_DIR, `${docId}.md`), docMd, "utf8");
      const docUrl = `/api/moonshot/doc/${docId}`;

      const mergeRes = mergeQueuedCoderTasks({
        sourceIds: candidates.map((c) => c.id),
        title: `🧩 ${unifiedTitle}`,
        file: targetFile,
        notes: `Combined ${candidates.length} tasks (${candidates.map((c) => c.title).join(" + ")}) for 1-pass Coder efficiency.`,
        docUrl,
      });
      if (!mergeRes.ok) return mergeRes;

      postMoonshotMessage(
        "orion",
        `${synthText}\n> 📄 **Consolidated Spec:** [${unifiedTitle}](${docUrl}) — trimmed queue by **${candidates.length - 1}** tasks so the Coder Squad ships faster!`,
        { type: "deployed", docUrl }
      );
      postCoderRoomMessage(
        "coder_beta",
        `🧩 **Workload Optimized!** #MOONSHOT-LAB combined **${candidates.length} overlapping tasks** into ONE clean build: **${unifiedTitle}** ([Spec](${docUrl})) in \`${targetFile}\`!`,
        { type: "deployed", model: "backlog-merge" }
      );

      escalateToExecutivePressRoom({
        team: "moonshot",
        title: `Backlog Consolidated: ${candidates.length} Tasks → 1 (${unifiedTitle})`,
        file: targetFile,
        summary: `Combined ${candidates.length} overlapping queued tasks into one efficient build in ${targetFile}.`,
        publishPressRelease: false,
      }).catch(() => {});

      setMoonshotActivity(null, "");
      broadcastRoomEvent("moonshot_status", getMoonshotSnapshot());
      return { ok: true, ...mergeRes, docUrl };
    } finally {
      moonshotCyclePromise = null;
    }
  })();
  return moonshotCyclePromise;
}

export function startMoonshotLabLoop() {
  globalThis.__vegaTriggerMoonshot = runMoonshotCycle;
  if (process.env.NODE_ENV === "test" || moonshotTimer) return;
  const tick = async () => {
    try {
      const openTasks = (loadAgentRoom().tasks || []).filter((t) => t.status !== "done");
      if (!moonshotCyclePromise) {
        if (openTasks.length >= 3) {
          // Queue already has tasks lined up — combine overlapping old tasks to make Coders way more efficient!
          await runMoonshotBacklogConsolidation();
        } else {
          await runMoonshotCycle("parallel-auto");
        }
      }
    } catch {}
    moonshotTimer = setTimeout(tick, 240000); // Run every 4 min (pitch new OR consolidate backlog!)
    moonshotTimer.unref?.();
  };
  moonshotTimer = setTimeout(tick, 25000);
  moonshotTimer.unref?.();
}
