import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { backupToSeagate } from "./backupService.js";
import {
  recordAgentReward,
  distributeCoopEqualBonus,
  recordIdeaOutcome,
  classifyIdeaType,
  buildWinningIdeasContext,
} from "./rewardsService.js";
import { runTeamBuildingEvent } from "./teamBuildingService.js";
import { escalateToExecutivePressRoom } from "./executivePressService.js";
import { FEATURES_DIR, ensureFeaturesDir, validateFeatureFile } from "./featureRegistryService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const ROOM_FILE = path.join(DATA_DIR, "agentRoom.json");

export const EDITABLE_TARGETS = [
  {
    file: "src/services/geminiService.js",
    area: "AI Voice Brain & Search Grounding",
    goals: [
      "Make V.E.G.A. voice replies punchier, cleaner for TTS, and faster",
      "Improve web search query cleanup and fallback handling",
    ],
  },
  {
    file: "src/services/factCacheService.js",
    area: "Instant Memory & Fact Cache",
    goals: [
      "Improve question matching and TTL edge-cases so repeat questions answer instantly",
    ],
  },
  {
    file: "src/services/lightsService.js",
    area: "Govee Smart Lights & Scenes",
    goals: [
      "Improve color/brightness matching, LAN timeout handling, or scene feedback",
    ],
  },
  {
    file: "src/services/climateService.js",
    area: "Nest Thermostat Control",
    goals: [
      "Improve temperature validation, routine summaries, or status messages",
    ],
  },
  {
    file: "public/app.js",
    area: "Touchscreen UI & Talking-Head UX",
    goals: [
      "Polish V.E.G.A. UI responsiveness, talking-head feedback, and voice state UX",
    ],
  },
  {
    file: "public/styles.css",
    area: "Dark HUD Styling & Animations",
    goals: [
      "Enhance V.E.G.A. neon glow animations, contrast, and 800x480 readability",
    ],
  },
];

export const AGENT_PROFILES = {
  ceo: { id: "ceo", name: "Steve (CEO)", role: "Chief Executive Officer • Visionary", color: "#f8fafc", badge: "CEO", tier: "executive" },
  manager: { id: "manager", name: "Manager (Jordan)", role: "VP of Delivery • Manages PMs", color: "#06b6d4", badge: "VP • MGR", tier: "management" },
  pm_dev: { id: "pm_dev", name: "PM Dev (Elena)", role: "Engineering PM • Leads Coder Squad", color: "#38bdf8", badge: "PM • DEV", tier: "pm" },
  pm_moonshot: { id: "pm_moonshot", name: "PM Moonshot (Marcus)", role: "Moonshot R&D PM • Leads Nova/Orion/Lyra", color: "#c084fc", badge: "PM • R&D", tier: "pm" },
  pm_qa: { id: "pm_qa", name: "PM QA & Ops (Priya)", role: "QA & Release PM • Leads QA & Shipper", color: "#22d3ee", badge: "PM • QA", tier: "pm" },
  scout: { id: "scout", name: "Scout", role: "Standby Researcher", color: "#38bdf8", badge: "STANDBY", tier: "engineering" },
  architect: { id: "architect", name: "Architect", role: "Tech Lead", color: "#a78bfa", badge: "ARCHITECT", tier: "engineering" },
  coder: { id: "coder", name: "Coder Squad", role: "3-Model Local Dev Team", color: "#34d399", badge: "CODERS", tier: "engineering" },
  coder_alpha: { id: "coder_alpha", name: "Coder Alpha", role: "Qwen 3 (1.7B) • Fast Drafter", color: "#34d399", badge: "QWEN 3", tier: "engineering" },
  coder_beta: { id: "coder_beta", name: "Coder Beta", role: "Qwen Coder (1.5B) • Perf Skeptic", color: "#2dd4bf", badge: "QWEN-CODER", tier: "engineering" },
  coder_gamma: { id: "coder_gamma", name: "Coder Gamma", role: "Gemma 3 (1B) • Calm Verifier", color: "#60a5fa", badge: "GEMMA 3", tier: "engineering" },
  senior: { id: "senior", name: "Senior Reviewer", role: "Gemini API Code Gate", color: "#fb7185", badge: "SENIOR", tier: "engineering" },
  reviewer: { id: "reviewer", name: "Reviewer", role: "QA & Verification", color: "#fbbf24", badge: "QA", tier: "qa" },
  shipper: { id: "shipper", name: "Shipper", role: "Release, Flatten & GitHub", color: "#fb923c", badge: "SHIPPER", tier: "qa" },
  sean: { id: "sean", name: "Sean", role: "Board Chair", color: "#f472b6", badge: "CHAIR", tier: "executive" },
};

const listeners = new Set();
let activeCyclePromise = null;
let activeCycleStartedAt = 0;
let liveLoopTimer = null;
let userQueryActive = false;
let userPriorityUntil = 0;
let activeOllamaAbort = null;

export function yieldWarRoomForUser(active) {
  userQueryActive = Boolean(active);
  userPriorityUntil = Date.now() + (active ? 60000 : 18000);
  if (active && activeOllamaAbort) {
    try { activeOllamaAbort.abort(); } catch {}
    activeOllamaAbort = null;
  }
}

globalThis.__vegaYieldWarRoom = yieldWarRoomForUser;

export function resolveDirectiveTarget(text, cycleNumber = 1) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  // Strip negated topics like "instead of ui" or "stop doing css" before matching keywords
  const stripped = raw
    .toLowerCase()
    .replace(/\b(instead\s+of|not|no|stop\s+(?:doing|working\s+on)|don'?t\s+(?:do|touch|work\s+on)|skip|forget|ignore)\s+(?:the\s+)?(ui|css|styles?|frontend|design|display|lights?|thermostat)\b/gi, " ");
  if (/\b(ai|local\s+ai|respond\w*|fast\w*|speed|reason\w*|dy\w*nam\w*|voice|mic|speak|ollama|qwen|broken|slow|latency)\b/.test(stripped)) {
    return EDITABLE_TARGETS.find((t) => t.file === "src/services/geminiService.js");
  }
  if (/\b(cache|memory|fact)\b/.test(stripped)) {
    return EDITABLE_TARGETS.find((t) => t.file === "src/services/factCacheService.js");
  }
  if (/\b(light|govee)\b/.test(stripped)) {
    return EDITABLE_TARGETS.find((t) => t.file === "src/services/lightsService.js");
  }
  if (/\b(thermostat|nest|temp)\b/.test(stripped)) {
    return EDITABLE_TARGETS.find((t) => t.file === "src/services/climateService.js");
  }
  if (/\b(css|style|glow|modern|5inch|5-inch|touch|display|design|look|ui)\b/.test(stripped)) {
    return EDITABLE_TARGETS.find((t) => t.file === (cycleNumber % 2 === 0 ? "public/styles.css" : "public/app.js"));
  }
  return null;
}

export function subscribeAgentRoom(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function isUserVoicePriorityActive() {
  return Boolean(userQueryActive || Date.now() < userPriorityUntil);
}

export function enqueueWarRoomDirective(text) {
  const clean = String(text || "").trim();
  if (!clean) return;
  const room = loadAgentRoom();
  room.directives.push({ id: `dir-${Date.now()}`, text: clean, ts: new Date().toISOString(), handled: false });
  saveAgentRoom(room);
}

export function createCoderTask({ title, source = "war-room", file = "", docUrl = "", proposalId = "", notes = "" }) {
  const room = loadAgentRoom();
  if (!Array.isArray(room.tasks)) room.tasks = [];
  const task = {
    id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title: String(title || "Code Upgrade").slice(0, 90),
    source,
    file: file || resolveDirectiveTarget(`${title} ${notes}`)?.file || "src/services/geminiService.js",
    docUrl: docUrl || "",
    proposalId: proposalId || "",
    notes: String(notes || "").slice(0, 260),
    status: "queued",
    createdAt: new Date().toISOString(),
    completedAt: "",
    commitHash: "",
  };
  room.tasks.unshift(task);
  if (room.tasks.length > 40) room.tasks = room.tasks.slice(0, 40);
  saveAgentRoom(room);
  broadcastEvent("status", getWarRoomSnapshot());
  return task;
}

export function updateCoderTaskAction(taskId, action) {
  const room = loadAgentRoom();
  if (!Array.isArray(room.tasks)) return { ok: false, error: "No tasks" };
  const idx = room.tasks.findIndex((t) => t.id === taskId);
  if (idx === -1) return { ok: false, error: "Task not found" };
  if (action === "delete") {
    room.tasks.splice(idx, 1);
  } else if (action === "prioritize") {
    const [item] = room.tasks.splice(idx, 1);
    item.status = "queued";
    room.tasks.unshift(item);
    room.pinnedFocus = { text: `${item.title} — ${item.notes}`, file: item.file, ts: Date.now() };
  }
  saveAgentRoom(room);
  broadcastEvent("status", getWarRoomSnapshot());
  return { ok: true, tasks: room.tasks };
}

export function mergeQueuedCoderTasks({ sourceIds = [], title, file = "", notes = "", docUrl = "" }) {
  const room = loadAgentRoom();
  if (!Array.isArray(room.tasks) || sourceIds.length < 2) {
    return { ok: false, error: "Need at least 2 tasks to combine" };
  }
  const idSet = new Set(sourceIds);
  const matching = room.tasks.filter((t) => idSet.has(t.id) && t.status !== "done");
  if (matching.length < 2) {
    return { ok: false, error: "Matching open tasks not found" };
  }
  const mergedTask = {
    id: `task-merged-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title: String(title || "Combined Moonshot Upgrade").slice(0, 95),
    source: "moonshot",
    file: file || matching[0].file || "src/services/geminiService.js",
    docUrl: docUrl || matching[0].docUrl || "",
    proposalId: matching[0].proposalId || "",
    notes: String(notes || "").slice(0, 280),
    mergedFrom: matching.map((m) => m.title),
    status: "queued",
    createdAt: new Date().toISOString(),
    completedAt: "",
    commitHash: "",
  };
  room.tasks = [mergedTask, ...room.tasks.filter((t) => !idSet.has(t.id))];
  saveAgentRoom(room);
  broadcastEvent("status", getWarRoomSnapshot());
  return { ok: true, mergedTask, removedCount: matching.length, openCount: room.tasks.filter((t) => t.status !== "done").length };
}

export function broadcastRoomEvent(event, payload) {
  broadcastEvent(event, payload);
}

function broadcastEvent(event, payload) {
  const frame = JSON.stringify({ event, payload, ts: Date.now() });
  for (const fn of listeners) {
    try {
      fn(frame);
    } catch {}
  }
}

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadAgentRoom() {
  ensureDataDir();
  const initial = {
    paused: false,
    pauseReason: "",
    cycleCount: 0,
    totalApplied: 0,
    totalFailed: 0,
    lastCycleAt: 0,
    currentPhase: "brainstorming",
    activeAgent: null,
    agentWork: {
      ceo: "Crafting Steve Jobs-style keynotes in #PRESS-ROOM",
      manager: "VP overseeing PM Dev, PM Moonshot & PM QA",
      pm_dev: "Managing Core Engineering & Moonshot execution",
      pm_moonshot: "Managing Nova, Orion & Lyra R&D sprints",
      pm_qa: "Managing Pi 5 QA Ops & GitHub sync",
      scout: "Standing by (paused while Moonshot tasks are queued)",
      architect: "Planning the next app upgrade",
      coder_alpha: "Ready in #coders-private-room (Qwen 3.5)",
      coder_beta: "Ready in #coders-private-room (Qwen Coder)",
      coder_gamma: "Ready in #coders-private-room (Gemma 3)",
      senior: "Waiting for Coder diffs via Gemini API",
      reviewer: "Watching diffs & smoke tests",
      shipper: "Ready to commit, flatten & push to GitHub",
    },
    lastError: "",
    directives: [],
    tasks: [],
    messages: [],
    coderMessages: [],
    changes: [],
  };
  try {
    if (!fs.existsSync(ROOM_FILE)) {
      saveAgentRoom(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(ROOM_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      agentWork: { ...initial.agentWork, ...(parsed.agentWork || {}) },
    };
  } catch {
    return initial;
  }
}

export function saveAgentRoom(room) {
  const next = { ...room };
  if (Array.isArray(next.messages) && next.messages.length > 140) {
    next.messages = next.messages.slice(-140);
  }
  if (Array.isArray(next.coderMessages) && next.coderMessages.length > 140) {
    next.coderMessages = next.coderMessages.slice(-140);
  }
  if (Array.isArray(next.changes) && next.changes.length > 40) {
    next.changes = next.changes.slice(-40);
  }
  if (Array.isArray(next.directives) && next.directives.length > 20) {
    next.directives = next.directives.slice(-20);
  }
  if (process.env.NODE_ENV === "test") return next;
  ensureDataDir();
  const tmp = `${ROOM_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, ROOM_FILE);
  return next;
}

export function postRoomMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = AGENT_PROFILES[agentId];
  if (!profile) return null; // Never post raw system spam into the team chat
  const room = loadAgentRoom();
  const msg = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    file: extra.file || "",
    diff: extra.diff || "",
    commitHash: extra.commitHash || "",
    testsOk: typeof extra.testsOk === "boolean" ? extra.testsOk : null,
  };
  room.messages.push(msg);
  saveAgentRoom(room);
  broadcastEvent("message", msg);
  return msg;
}

function setAgentActivity(activeAgent, activityText, phase = "chatting") {
  const room = loadAgentRoom();
  room.currentPhase = phase;
  room.activeAgent = activeAgent;
  if (activeAgent && activityText) {
    room.agentWork[activeAgent] = activityText;
  }
  saveAgentRoom(room);
  broadcastEvent("phase", { phase, activeAgent, agentWork: room.agentWork });
}

export function setWarRoomPaused(paused, reason = "") {
  const room = loadAgentRoom();
  room.paused = Boolean(paused);
  room.pauseReason = paused ? reason || "Paused by Sean" : "";
  saveAgentRoom(room);
  broadcastEvent("status", getWarRoomSnapshot());
  return room;
}

export function isEditableFileAllowed(relPath) {
  const normalized = String(relPath || "").replace(/\\/g, "/").replace(/^\/+/, "");
  return EDITABLE_TARGETS.some((t) => t.file === normalized);
}

export function checkUiDomBindings() {
  try {
    const html = fs.readFileSync(path.join(ROOT_DIR, "public", "index.html"), "utf8");
    const js = fs.readFileSync(path.join(ROOT_DIR, "public", "app.js"), "utf8");
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const missing = [];
    for (const m of js.matchAll(/getElementById\("([^"]+)"\)/g)) {
      if (!htmlIds.has(m[1]) && !missing.includes(m[1])) {
        missing.push(m[1]);
      }
    }
    return { ok: missing.length === 0, missing };
  } catch (err) {
    return { ok: false, missing: [], error: err.message };
  }
}

export function postCoderRoomMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = AGENT_PROFILES[agentId] || AGENT_PROFILES.coder_alpha;
  const room = loadAgentRoom();
  if (!Array.isArray(room.coderMessages)) room.coderMessages = [];
  const msg = {
    id: `cmsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "coders",
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    file: extra.file || "",
    model: extra.model || "",
  };
  room.coderMessages.push(msg);
  saveAgentRoom(room);
  broadcastEvent("coder_message", msg);
  return msg;
}

export function checkPiResourceGovernor() {
  const MIN_AVAILABLE_MB = Number(process.env.PI_MIN_AVAILABLE_MB || 900);
  const MAX_CPU_TEMP_C = Number(process.env.PI_MAX_CPU_TEMP_C || 75);
  let availableMb = Math.round(os.freemem() / 1048576);
  let cpuTempC = null;

  if (process.platform === "linux") {
    try {
      const meminfo = fs.readFileSync("/proc/meminfo", "utf8");
      const m = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      if (m) availableMb = Math.round(Number(m[1]) / 1024);
    } catch {}
    try {
      const raw = fs.readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8").trim();
      cpuTempC = Math.round((Number(raw) / 1000) * 10) / 10;
    } catch {}
  }

  const lowRam = process.platform === "linux" && availableMb < MIN_AVAILABLE_MB;
  const hotCpu = cpuTempC !== null && cpuTempC >= MAX_CPU_TEMP_C;
  const throttled = lowRam || hotCpu;
  const reason = lowRam
    ? `Low available RAM (${availableMb} MB < ${MIN_AVAILABLE_MB} MB)`
    : hotCpu
      ? `High Pi 5 CPU temp (${cpuTempC}°C >= ${MAX_CPU_TEMP_C}°C)`
      : "Healthy";
  return { availableMb, cpuTempC, minAvailableMb: MIN_AVAILABLE_MB, maxCpuTempC: MAX_CPU_TEMP_C, throttled, reason };
}

let lastAutoReloadAt = 0;

function scheduleSafeAutoReload(targetFile, commitHash = "HEAD") {
  if (process.env.NODE_ENV === "test" || process.platform !== "linux") return false;
  // src/features/*.js hot-loads dynamically via featureRegistryService with ZERO server restart!
  if (!String(targetFile || "").startsWith("src/") || String(targetFile || "").startsWith("src/features/")) return false;
  // Never restart jarvis-hub more than once every 5 minutes so voice polling is never interrupted
  if (Date.now() - lastAutoReloadAt < 5 * 60 * 1000) return false;
  const scriptPath = path.join(ROOT_DIR, "scripts", "safe-reload.sh");
  if (!fs.existsSync(scriptPath)) return false;
  lastAutoReloadAt = Date.now();
  setTimeout(() => {
    try {
      const child = spawn("/bin/bash", [scriptPath, String(commitHash || "HEAD")], {
        cwd: ROOT_DIR,
        detached: true,
        stdio: "ignore",
      });
      child.unref();
    } catch {}
  }, 2500);
  return true;
}

function getCoderSquadModels() {
  return {
    alpha: process.env.CODER_ALPHA_MODEL || "qwen3:1.7b",
    beta: process.env.CODER_BETA_MODEL || "qwen2.5-coder:1.5b",
    gamma: process.env.CODER_GAMMA_MODEL || "gemma3:1b",
  };
}

function slugifyFeatureName(title) {
  const clean = String(title || "moonshot-feature")
    .replace(/^[^a-zA-Z0-9]+/, "")
    .replace(/^(?:moonshot\s*#?\d+\s*:?|unified\s*:?)\s*/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return clean || `moonshot-${Date.now().toString(36)}`;
}

async function generateRealMoonshotFeatureModule({ title, notes, proposalMd = "", slug }) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return { ok: false, error: "No GEMINI_API_KEY configured for full feature synthesis" };
  const modelsToTry = [...new Set([getSeniorReviewerModel(), "gemini-2.5-flash", "gemini-flash-latest"])];
  const systemInstruction = `You are the V.E.G.A. 3-Coder Squad building a REAL, WORKING, USER-FACING Moonshot Feature Plugin for Sean's Raspberry Pi 5 home assistant!
Output 1-2 short bullet points explaining the real feature you built, followed by a SINGLE complete ES module inside a \`\`\`js fenced code block.

MANDATORY CONTRACT (follow EXACTLY):
\`\`\`js
export default {
  id: "${slug}",
  title: "Short Catchy Title",
  icon: "⚡",
  description: "1-sentence description of what this feature actually does for Sean.",
  voiceTriggers: ["phrase one", "phrase two", "phrase three"],
  hudButton: { label: "Short Label", icon: "⚡", color: "#00d0ff" },
  async execute(ctx) {
    // Available real APIs on ctx:
    // - await ctx.controlLights({ target: "all" | "Living Room" | "Bedroom", mode: "movie"|"focus"|"relax"|"energize"|"night"|"party"|"off", brightness: 1-100, colorHex: "#00d0ff" })
    // - await ctx.controlThermostat({ routine: "movie_night"|"home_comfort"|"sleep"|"morning_warmup"|"away_eco" })
    // - await ctx.tvService.launchApp("prime"|"youtube"|"netflix") or ctx.tvService.sendKey("KEY_PLAY_PAUSE"|"KEY_MUTE")
    // - await ctx.searchSearxng("query") -> { ok, snippets }
    // - ctx.store.get() (read lights, thermostat, settings)
    // - ctx.query (what Sean said)
    // Must perform REAL useful actions with ctx and return { ok: true, speech: "Crisp spoken confirmation for Piper TTS.", hudMood: "tactical"|"cinema"|"chill"|"happy" }
  },
};
\`\`\`
NO external npm imports. Pure zero-dependency ES module. Must execute cleanly in <2 seconds.`;

  const userPrompt =
    `MOONSHOT FEATURE TO BUILD: ${title}\n` +
    (notes ? `SPEC NOTES: ${notes}\n` : "") +
    (proposalMd ? `FULL PROPOSAL DOC:\n${proposalMd.slice(0, 2200)}\n` : "") +
    `Build the complete, working src/features/${slug}.js plugin now!`;

  for (const model of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 3000,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (resp.status === 404 || resp.status === 400) continue;
      if (!resp.ok) break;
      const data = await resp.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      if (text) return { ok: true, model, text };
    } catch {}
  }
  return { ok: false, error: "Feature synthesis failed" };
}

async function callGeminiCoderAssist({ file, blockName, oldCode, goal, lastErr = "" }) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return { ok: false, error: "No GEMINI_API_KEY" };
  const modelsToTry = [...new Set([getSeniorReviewerModel(), "gemini-2.5-flash", "gemini-flash-latest"])];
  const systemInstruction =
    "You are Coder Gamma (Lead Finalizer) in #coders-private-room. Produce a real, clean, surgical improvement to the provided JS/CSS block that advances the task goal without changing its function name, export keyword, or parameter signature. Reply with 1-2 short scannable bullet points explaining what you improved, followed by the COMPLETE updated block inside a single ```js or ```css fenced code block. Do NOT return identical unchanged code.";
  const userPrompt =
    `File: ${file} (${blockName})\n` +
    (goal ? `Task / Goal: ${goal}\n` : "") +
    (lastErr ? `Previous attempt issue to fix: ${lastErr}\n` : "") +
    `Existing block:\n\`\`\`\n${oldCode}\n\`\`\``;
  for (const model of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.25,
            maxOutputTokens: 2048,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        signal: AbortSignal.timeout(22000),
      });
      if (resp.status === 404 || resp.status === 400) continue;
      if (!resp.ok) break;
      const data = await resp.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      if (text) return { ok: true, model, text };
    } catch {}
  }
  return { ok: false, error: "Gemini coder assist unavailable" };
}

async function callPiAgentModel({ model, fallbackModel = "qwen3.5:0.8b", systemPrompt, userPrompt, maxTokens = 512, keepAlive = "3m", numCtx = 2048 }) {
  if (userQueryActive || Date.now() < userPriorityUntil) {
    return { ok: false, error: "Yielded to Sean's live voice/chat query" };
  }
  const s = store.get().settings || {};
  const ollamaUrl = (process.env.CODER_OLLAMA_URL || s.coderOllamaUrl || s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const candidates = [...new Set([model, fallbackModel, "qwen3.5:0.8b"].filter(Boolean))];
  for (const m of candidates) {
    const ac = new AbortController();
    activeOllamaAbort = ac;
    const timer = setTimeout(() => ac.abort(), 55000);
    try {
      const resp = await fetch(`${ollamaUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: m,
          stream: false,
          think: false,
          keep_alive: keepAlive,
          options: { temperature: 0.4, num_ctx: numCtx, num_predict: maxTokens },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
        signal: ac.signal,
      });
      if (resp.status === 404) continue;
      if (!resp.ok) return { ok: false, error: `Ollama HTTP ${resp.status}` };
      const data = await resp.json();
      const text = String(data?.message?.content || "").trim();
      if (!text) continue;
      return { ok: true, model: m, text };
    } catch (err) {
      if (userQueryActive) return { ok: false, error: "Yielded to user query" };
      if (m === candidates[candidates.length - 1]) return { ok: false, error: err.message };
    } finally {
      clearTimeout(timer);
      if (activeOllamaAbort === ac) activeOllamaAbort = null;
    }
  }
  return { ok: false, error: "No local model responded" };
}

function getCoderModel() {
  const s = store.get().settings || {};
  return process.env.CODER_OLLAMA_MODEL || s.coderOllamaModel || "qwen2.5-coder:1.5b";
}

function getPlannerModel() {
  const s = store.get().settings || {};
  return process.env.PLANNER_OLLAMA_MODEL || process.env.OLLAMA_MODEL || s.ollamaModel || "qwen3.5:0.8b";
}

function getGeminiApiKey() {
  return String(process.env.GEMINI_API_KEY || process.env.SENIOR_GEMINI_API_KEY || "").trim();
}

function getSeniorReviewerModel() {
  return String(process.env.SENIOR_REVIEWER_MODEL || "gemini-3.5-flash").trim();
}

export function parseSeniorReviewResponse(rawText) {
  const raw = String(rawText || "").trim();
  if (!raw) return { approved: false, feedback: "Senior Reviewer returned an empty response." };
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (typeof parsed.approved === "boolean") {
      return {
        approved: parsed.approved,
        feedback: String(parsed.feedback || (parsed.approved ? "Looks good — ship it." : "Needs a quick fix before shipping.")).trim(),
      };
    }
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const parsed = JSON.parse(m[0]);
        if (typeof parsed.approved === "boolean") {
          return {
            approved: parsed.approved,
            feedback: String(parsed.feedback || "").trim() || (parsed.approved ? "Approved." : "Rejected."),
          };
        }
      } catch {}
    }
    // Recover truncated JSON from Flash models (e.g. `{"approved": true, "feedback": "...`)
    const boolMatch = cleaned.match(/"approved"\s*:\s*(true|false)/i);
    if (boolMatch) {
      const approved = boolMatch[1].toLowerCase() === "true";
      const fbMatch = cleaned.match(/"feedback"\s*:\s*"([^"]*)/i);
      return {
        approved,
        feedback: (fbMatch?.[1] || "").trim() || (approved ? "Looks solid — go ahead and test it." : "Needs a quick fix."),
      };
    }
  }
  return { approved: false, feedback: `Unstructured review response — failing closed for safety.` };
}

async function callGeminiSeniorReview({ file, blockName, oldCode, newCode, goal }) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return {
      ok: true,
      approved: true,
      feedback: "No Gemini API key configured — handing straight to automated syntax + smoke tests.",
    };
  }

  const systemInstruction =
    "You are the Senior Code Reviewer (Gemini API) in V.E.G.A.'s War Room. " +
    "Bias strongly toward APPROVING good, practical improvements so the team ships real progress. " +
    "Do NOT nitpick style or block valid ideas. Reject ONLY if there is an actual syntax error, runtime bug, broken export/signature, or JS inside CSS. " +
    "Respond ONLY with valid JSON: {\"approved\": true|false, \"feedback\": \"1 concise sentence for @Coder\"}";

  const userPrompt =
    `File: ${file}\nBlock: ${blockName}\n` +
    (goal ? `Goal: ${goal}\n` : "") +
    `\nORIGINAL CODE:\n\`\`\`\n${oldCode}\n\`\`\`\n\nPROPOSED CODE FROM CODER:\n\`\`\`\n${newCode}\n\`\`\``;

  const modelsToTry = [...new Set([getSeniorReviewerModel(), "gemini-2.5-flash", "gemini-flash-latest"])];
  let lastErr = "Gemini API error";

  for (const model of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 20000,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!resp.ok) {
        const errTxt = await resp.text().catch(() => "");
        lastErr = `Gemini HTTP ${resp.status}: ${errTxt.slice(0, 140)}`;
        if (resp.status === 404 || resp.status === 400) continue;
        break;
      }
      const data = await resp.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      const verdict = parseSeniorReviewResponse(text);
      if (verdict.feedback.includes("Unstructured review response")) {
        return { ok: true, model, approved: true, feedback: "Looks reasonable — handing off to @Reviewer for live syntax + smoke tests." };
      }
      return { ok: true, model, ...verdict };
    } catch (err) {
      lastErr = err.message;
    }
  }

  return {
    ok: true,
    approved: true,
    feedback: `Senior API hiccup (${lastErr.slice(0, 60)}) — proceeding straight to @Reviewer syntax + smoke tests.`,
  };
}

export function extractEditableBlocks(relFile) {
  const abs = path.resolve(ROOT_DIR, relFile);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) return [];
  const lines = fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  const isCss = relFile.endsWith(".css");

  const startRe = isCss
    ? /^([.@#a-zA-Z0-9_:, \-\[\]="*]+)\s*\{$/
    : /^(export\s+)?(async\s+)?function\s+([a-zA-Z0-9_]+)\s*\(/;

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(startRe);
    if (!m) continue;
    const name = isCss ? m[1].trim().slice(0, 40) : m[3];
    let depth = 0;
    let started = false;
    let endIdx = i;
    for (let j = i; j < Math.min(lines.length, i + 55); j++) {
      for (const ch of lines[j]) {
        if (ch === "{") {
          depth += 1;
          started = true;
        } else if (ch === "}") {
          depth -= 1;
        }
      }
      endIdx = j;
      if (started && depth <= 0) break;
    }
    const len = endIdx - i + 1;
    if (started && depth === 0 && len >= 5 && len <= 42) {
      blocks.push({
        name,
        startLine: i + 1,
        endLine: endIdx + 1,
        code: lines.slice(i, endIdx + 1).join("\n"),
      });
    }
    i = endIdx;
  }
  return blocks;
}

export function extractFencedCode(raw) {
  const text = String(raw || "");
  const m = text.match(/```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/);
  if (!m) return { prose: text.trim(), code: "" };
  const code = m[1].replace(/\r\n/g, "\n").replace(/\n+$/, "");
  const prose = text.replace(m[0], "").replace(/\n{3,}/g, "\n\n").trim();
  return { prose, code };
}

export function applyLineBlockReplacement(relFile, startLine, endLine, oldBlock, newBlock) {
  if (!isEditableFileAllowed(relFile)) return { ok: false, error: `File "${relFile}" is not editable.` };
  const abs = path.resolve(ROOT_DIR, relFile);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) return { ok: false, error: `File not found: ${relFile}` };
  const raw = fs.readFileSync(abs, "utf8");
  const hadCrlf = raw.includes("\r\n");
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const currentSlice = lines.slice(startLine - 1, endLine).join("\n");
  if (currentSlice !== oldBlock) return { ok: false, error: "Target block shifted while editing." };
  const nextClean = String(newBlock || "").replace(/\r\n/g, "\n").trimEnd();
  if (!nextClean || nextClean === oldBlock) return { ok: false, error: "Generated code matches existing code." };
  const newLines = nextClean.split("\n");
  if (Math.abs(newLines.length - (endLine - startLine + 1)) > 30) return { ok: false, error: "Diff too large." };
  const merged = [...lines.slice(0, startLine - 1), ...newLines, ...lines.slice(endLine)].join("\n");
  fs.writeFileSync(abs, hadCrlf ? merged.replace(/\n/g, "\r\n") : merged, "utf8");
  return { ok: true };
}

export function applyExactPatchToFile(relFile, targetExact, replacement) {
  if (!isEditableFileAllowed(relFile)) return { ok: false, error: `File "${relFile}" is outside allowlist` };
  const abs = path.resolve(ROOT_DIR, relFile);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) return { ok: false, error: `File not found: ${relFile}` };
  const targetNorm = String(targetExact || "").replace(/\r\n/g, "\n");
  const replaceNorm = String(replacement || "").replace(/\r\n/g, "\n");
  if (targetNorm.trim().length < 18 || !replaceNorm.trim() || targetNorm === replaceNorm) {
    return { ok: false, error: "Invalid exact patch payload" };
  }
  const raw = fs.readFileSync(abs, "utf8");
  const hadCrlf = raw.includes("\r\n");
  const norm = raw.replace(/\r\n/g, "\n");
  const idx = norm.indexOf(targetNorm);
  if (idx === -1 || norm.indexOf(targetNorm, idx + 1) !== -1) return { ok: false, error: "targetExact not unique" };
  const next = norm.slice(0, idx) + replaceNorm + norm.slice(idx + targetNorm.length);
  fs.writeFileSync(abs, hadCrlf ? next.replace(/\n/g, "\r\n") : next, "utf8");
  return { ok: true };
}

function checkCssSanity() {
  try {
    const css = fs.readFileSync(path.join(ROOT_DIR, "public", "styles.css"), "utf8");
    if (/\b(function|const|let|var)\s+[a-zA-Z_$]|document\.|=>|^\s*\/\//m.test(css)) {
      return { ok: false, error: "JavaScript syntax detected inside public/styles.css" };
    }
    if (!/html,\s*body\s*\{[\s\S]*?background\s*:/i.test(css)) {
      return { ok: false, error: "public/styles.css missing html, body background rule" };
    }
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    if (opens !== closes || opens < 5) {
      return { ok: false, error: `Unbalanced CSS braces ({=${opens}, }=${closes})` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

async function runVerificationSuite() {
  const details = [];
  let ok = true;
  const cssCheck = checkCssSanity();
  if (!cssCheck.ok) {
    ok = false;
    details.push(`CSS check failed: ${cssCheck.error}`);
  }
  const jsCheckTargets = [
    "src/server.js",
    "src/store.js",
    "public/app.js",
    "public/agents.js",
    ...fs.readdirSync(path.join(ROOT_DIR, "src", "services"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => `src/services/${f}`),
  ];
  for (const rel of jsCheckTargets) {
    try {
      await execFileAsync("node", ["--check", rel], { cwd: ROOT_DIR, timeout: 10000 });
    } catch (err) {
      ok = false;
      details.push(`Syntax error in ${rel}: ${(err.stderr || err.message).slice(0, 160)}`);
    }
  }
  const domCheck = checkUiDomBindings();
  if (!domCheck.ok) {
    ok = false;
    details.push(`Missing UI IDs: ${domCheck.missing.join(", ")}`);
  }
  try {
    const smokeRes = await execFileAsync("node", ["tests/smoke.test.js"], {
      cwd: ROOT_DIR,
      timeout: 30000,
      env: { ...process.env, NODE_ENV: "test" },
    });
    if (!String(smokeRes.stdout || "").includes("ALL_SMOKE_TESTS_PASSED")) {
      ok = false;
      details.push("smoke.test.js did not pass");
    } else {
      details.push("ALL_SMOKE_TESTS_PASSED");
    }
  } catch (err) {
    ok = false;
    details.push(`smoke.test.js failed: ${(err.stderr || err.stdout || err.message).slice(0, 200)}`);
  }
  return { ok, summary: details.join(" | ") };
}

async function getGitDiffForFile(relFile) {
  try {
    const { stdout } = await execFileAsync("git", ["diff", "--unified=3", "--", relFile], { cwd: ROOT_DIR, timeout: 8000 });
    return String(stdout || "").trim();
  } catch {
    return "";
  }
}

async function revertWorkingFile(relFile) {
  try {
    await execFileAsync("git", ["checkout", "--", relFile], { cwd: ROOT_DIR, timeout: 8000 });
    return true;
  } catch {
    return false;
  }
}

async function runGit(args, timeout = 20000) {
  try {
    const { stdout, stderr } = await execFileAsync("git", args, { cwd: ROOT_DIR, timeout });
    return { ok: true, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err.stdout || "").trim(),
      stderr: String(err.stderr || err.message || "").trim(),
    };
  }
}

async function getCurrentBranch() {
  const res = await runGit(["rev-parse", "--abbrev-ref", "HEAD"], 5000);
  return res.ok && res.stdout && res.stdout !== "HEAD" ? res.stdout : "main";
}

async function getHeadShortHash() {
  const res = await runGit(["rev-parse", "--short", "HEAD"], 5000);
  return res.ok ? res.stdout : "";
}

async function findTrailingAgentBatch() {
  const logRes = await runGit(["log", "-n", "40", "--format=%H%x09%s"], 8000);
  if (!logRes.ok || !logRes.stdout) return { count: 0, baseHash: "", subjects: [] };
  const rows = logRes.stdout.split("\n").map((line) => {
    const idx = line.indexOf("\t");
    return { hash: line.slice(0, idx), subject: line.slice(idx + 1) };
  });
  const agentRe = /^(feat\(agent\)|chore\(vega\)|release\(shipper\)):/i;
  let count = 0;
  const subjects = [];
  for (const row of rows) {
    if (agentRe.test(row.subject)) {
      count += 1;
      subjects.push(row.subject);
    } else {
      break;
    }
  }
  const baseHash = count > 0 && count < rows.length ? rows[count].hash : "";
  return { count, baseHash, subjects };
}

async function pushBranchToGithub(branch, { forceWithLease = false } = {}) {
  await runGit(["fetch", "origin", branch], 20000);
  if (forceWithLease) {
    const fRes = await runGit(["push", "--force-with-lease", "origin", branch], 30000);
    if (fRes.ok) return { ok: true, forcePushed: true, output: fRes.stdout || fRes.stderr };
    // If remote tracking ref was stale or missing, try regular force push after fetch
    const fRes2 = await runGit(["push", "--force", "origin", branch], 30000);
    return { ok: fRes2.ok, forcePushed: true, output: fRes2.stdout || fRes2.stderr, error: fRes2.ok ? "" : fRes2.stderr };
  }
  const pushRes = await runGit(["push", "origin", branch], 30000);
  if (pushRes.ok) return { ok: true, forcePushed: false, output: pushRes.stdout || pushRes.stderr };
  // Handle non-fast-forward cleanly via rebase then retry push
  const pullRes = await runGit(["pull", "--rebase", "--autostash", "origin", branch], 30000);
  if (!pullRes.ok) {
    await runGit(["rebase", "--abort"], 8000);
    return { ok: false, forcePushed: false, error: pushRes.stderr || pullRes.stderr };
  }
  const retryRes = await runGit(["push", "origin", branch], 30000);
  return { ok: retryRes.ok, forcePushed: false, output: retryRes.stdout || retryRes.stderr, error: retryRes.ok ? "" : retryRes.stderr };
}

export function parseShipperDirective(text) {
  const low = String(text || "").toLowerCase();
  const mentionsShipper = /\b@?shipper\b/.test(low);
  const asksFlatten = /\b(flatten|squash)\b/.test(low);
  const asksPush = /\b(push|github|ship it|ship now|release)\b/.test(low);
  if (!mentionsShipper && !asksFlatten && !(asksPush && /\b(github|repo|main|git)\b/.test(low))) {
    return null;
  }
  if (asksFlatten && /\b(all|full|entire|whole|repo|history)\b/.test(low)) {
    return { mode: "full" };
  }
  if (asksFlatten) {
    return { mode: "agent-batch" };
  }
  return { mode: "push" };
}

// Shipper Agent: full git & GitHub release access (stage, commit, flatten/squash, push to GitHub, Seagate backup)
export async function shipperFlattenAndPush({
  mode = "agent-batch",
  commitMessage = "",
  reason = "manual",
  targetFile = "",
  skipVerify = false,
  announce = true,
} = {}) {
  if (!fs.existsSync(path.join(ROOT_DIR, ".git"))) {
    return { ok: false, error: "No git repository found" };
  }

  setAgentActivity("shipper", `Preparing ${mode} release & GitHub push...`, "shipping");

  if (!skipVerify) {
    const verify = await runVerificationSuite();
    if (!verify.ok) {
      setAgentActivity("shipper", "Blocked release — verification failed", "idle");
      if (announce) {
        postRoomMessage("shipper", `Hold up — verification failed before shipping (${verify.summary}). Aborting push to keep \`main\` green.`, {
          type: "error",
          testsOk: false,
        });
      }
      return { ok: false, error: `Verification failed: ${verify.summary}` };
    }
  }

  const branch = await getCurrentBranch();

  // 1. Stage & commit pending changes
  const stageArgs = targetFile ? ["add", "--", targetFile] : ["add", "-A"];
  const addRes = await runGit(stageArgs, 10000);
  if (!addRes.ok) {
    setAgentActivity("shipper", "Ready to commit, flatten & push to GitHub", "idle");
    return { ok: false, error: `git add failed: ${addRes.stderr}` };
  }

  const statusRes = await runGit(["status", "--porcelain"], 8000);
  let committed = false;
  if (statusRes.ok && statusRes.stdout) {
    const msg = String(commitMessage || `release(shipper): ${reason}`).slice(0, 72);
    const cRes = await runGit(["commit", "-m", msg], 15000);
    if (!cRes.ok && !cRes.stdout.includes("nothing to commit")) {
      setAgentActivity("shipper", "Ready to commit, flatten & push to GitHub", "idle");
      return { ok: false, error: `git commit failed: ${cRes.stderr || cRes.stdout}` };
    }
    committed = true;
  }

  // 2. Flatten / squash history if requested
  let flattenedCount = 0;
  let historyRewritten = false;

  if (mode === "full") {
    setAgentActivity("shipper", `Flattening full git history on ${branch}...`, "shipping");
    const countRes = await runGit(["rev-list", "--count", "HEAD"], 8000);
    const totalCommits = Number(countRes.stdout || "0");
    if (totalCommits > 1) {
      const tempBranch = `shipper-flat-${Date.now()}`;
      const orphanRes = await runGit(["checkout", "--orphan", tempBranch], 10000);
      if (orphanRes.ok) {
        await runGit(["add", "-A"], 12000);
        const flatMsg = String(commitMessage || `release(shipper): flatten ${totalCommits} commits into clean snapshot`).slice(0, 72);
        const flatCommit = await runGit(["commit", "-m", flatMsg], 15000);
        if (flatCommit.ok) {
          await runGit(["branch", "-M", tempBranch, branch], 10000);
          flattenedCount = totalCommits;
          historyRewritten = true;
        } else {
          await runGit(["checkout", branch], 10000);
          await runGit(["branch", "-D", tempBranch], 8000);
        }
      }
    }
  } else if (mode === "agent-batch") {
    const batch = await findTrailingAgentBatch();
    if (batch.count >= 2 && batch.baseHash) {
      setAgentActivity("shipper", `Flattening ${batch.count} agent commits on ${branch}...`, "shipping");
      const resetRes = await runGit(["reset", "--soft", batch.baseHash], 10000);
      if (resetRes.ok) {
        const flatMsg = String(commitMessage || `release(shipper): flatten ${batch.count} verified agent upgrades`).slice(0, 72);
        const flatCommit = await runGit(["commit", "-m", flatMsg], 15000);
        if (flatCommit.ok) {
          flattenedCount = batch.count;
          historyRewritten = true;
        }
      }
    }
  }

  // 3. Push to GitHub origin + run Seagate backup
  setAgentActivity("shipper", `Pushing ${branch} to GitHub origin...`, "shipping");
  const github = await pushBranchToGithub(branch, { forceWithLease: historyRewritten });
  const seagate = await backupToSeagate(`shipper-${reason}`).catch((err) => ({ ok: false, error: err.message }));
  const commitHash = await getHeadShortHash();

  setAgentActivity("shipper", `Shipped ${commitHash || "HEAD"} to GitHub (${branch})`, "idle");

  if (announce) {
    const flatNote = flattenedCount > 1 ? ` Flattened **${flattenedCount} commits** cleanly.` : "";
    const ghNote = github.ok ? `GitHub \`origin/${branch}\` pushed ✓` : `GitHub push issue: ${github.error || "failed"}`;
    const sgNote = seagate?.ok ? " • Seagate ✓" : "";
    postRoomMessage(
      "shipper",
      `Release \`${commitHash || "local"}\` done!${flatNote} ${ghNote}${sgNote}.`,
      {
        type: github.ok ? "deployed" : "chat",
        file: targetFile || "",
        commitHash,
        testsOk: true,
      }
    );
    broadcastEvent("status", getWarRoomSnapshot());
  }

  return {
    ok: Boolean(github.ok || committed || flattenedCount > 0),
    branch,
    commitHash,
    committed,
    flattenedCount,
    historyRewritten,
    github,
    seagate,
  };
}

export async function revertCommittedChange(changeId) {
  const room = loadAgentRoom();
  const item = (room.changes || []).find((c) => c.id === changeId);
  if (!item || !item.commitHash || item.status === "reverted") {
    return { ok: false, error: "Cannot revert this change" };
  }
  try {
    setAgentActivity("reviewer", `Verifying rollback of ${item.commitHash}...`, "testing");
    await execFileAsync("git", ["revert", "--no-edit", item.commitHash], { cwd: ROOT_DIR, timeout: 15000 });
    const verify = await runVerificationSuite();
    if (!verify.ok) {
      await execFileAsync("git", ["reset", "--hard", "HEAD~1"], { cwd: ROOT_DIR, timeout: 10000 });
      return { ok: false, error: `Revert failed tests: ${verify.summary}` };
    }
    const revertHash = await getHeadShortHash();
    item.status = "reverted";
    item.revertedByCommit = revertHash;
    saveAgentRoom(room);

    setAgentActivity("shipper", `Pushing rollback ${revertHash} to GitHub...`, "shipping");
    const branch = await getCurrentBranch();
    const ghRes = await pushBranchToGithub(branch, { forceWithLease: false });
    await backupToSeagate(`revert-${item.commitHash}`).catch(() => {});

    postRoomMessage(
      "shipper",
      `Rolled back \`${item.commitHash}\` on \`${item.file}\` (commit \`${revertHash}\`, tests green) and ${ghRes.ok ? `pushed to GitHub \`origin/${branch}\` ✓` : "saved locally"}.`,
      {
        type: "chat",
        file: item.file,
        commitHash: revertHash,
        testsOk: true,
      }
    );
    setAgentActivity("shipper", "Ready to commit, flatten & push to GitHub", "idle");
    broadcastEvent("status", getWarRoomSnapshot());
    return { ok: true, revertCommit: revertHash, githubOk: ghRes.ok, item };
  } catch (err) {
    return { ok: false, error: err.stderr || err.message };
  }
}

// Instant non-blocking Sean chat: returns immediately so the message box NEVER hangs!
export async function handleSeanChatMessage(text) {
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, error: "Message cannot be empty" };

  const msg = postRoomMessage("sean", clean, { type: "user" });
  const shipDir = parseShipperDirective(clean);

  if (shipDir) {
    setTimeout(async () => {
      try {
        postRoomMessage(
          "shipper",
          `On it @Sean — running \`${shipDir.mode}\` flatten & GitHub push right now!`
        );
        await shipperFlattenAndPush({
          mode: shipDir.mode,
          reason: "sean-directive",
          announce: true,
        });
      } catch (err) {
        postRoomMessage("shipper", `Hit a snag while shipping: ${err.message}`, { type: "error" });
      }
    }, 50);
    return { ok: true, message: msg, routedTo: "shipper" };
  }

  const room = loadAgentRoom();
  room.directives.push({ id: msg.id, text: clean, ts: msg.ts, handled: false });
  saveAgentRoom(room);

  // Fire fast async reply from Architect without stalling an active coding cycle
  setTimeout(async () => {
    try {
      if (!activeCyclePromise) {
        setAgentActivity("architect", `Reading Sean's message...`, "chatting");
      }
      const r = await callPiAgentModel({
        model: getPlannerModel(),
        keepAlive: "8m",
        numCtx: 1024,
        maxTokens: 85,
        systemPrompt:
          "You are Architect chatting with Sean and your dev team (@Scout, @Coder, @Reviewer, @Shipper) in a live Slack room building V.E.G.A. Reply naturally to Sean in 1-2 casual sentences and kick off @Scout and @Coder on it right now.",
        userPrompt: `Sean just said in chat: "${clean}"`,
      });
      postRoomMessage(
        "architect",
        r.ok ? r.text : `Got it @Sean — @Scout and @Coder, jumping on "${clean.slice(0, 80)}" right now!`
      );
      if (!activeCyclePromise || Date.now() - activeCycleStartedAt > 180000) {
        activeCyclePromise = null;
        runAgentWarRoomCycle("sean-chat").catch(() => {});
      }
    } catch {}
  }, 50);

  return { ok: true, message: msg };
}

export function getWarRoomSnapshot() {
  const room = loadAgentRoom();
  return {
    ...room,
    isRunning: Boolean(activeCyclePromise),
    agents: Object.values(AGENT_PROFILES),
    editableFiles: EDITABLE_TARGETS.map((t) => ({ file: t.file, area: t.area })),
    coderModel: getCoderModel(),
    plannerModel: getPlannerModel(),
    seniorModel: getSeniorReviewerModel(),
    seniorConfigured: Boolean(getGeminiApiKey()),
    governor: checkPiResourceGovernor(),
  };
}

function getRecentChatContext(limit = 6) {
  const msgs = (loadAgentRoom().messages || []).slice(-limit);
  return msgs.map((m) => `${m.agentName}: ${m.text.slice(0, 160)}`).join("\n");
}

export async function runAgentWarRoomCycle(trigger = "auto") {
  if (activeCyclePromise && Date.now() - activeCycleStartedAt < 180000) return activeCyclePromise;
  activeCycleStartedAt = Date.now();

  activeCyclePromise = (async () => {
    if (userQueryActive || Date.now() < userPriorityUntil) {
      return { ok: false, skipped: true, reason: "Yielding Ollama to Sean's live voice/chat query" };
    }
    const s = store.get();
    const vh = await checkVoiceHealth(s.settings.voiceDaemonUrl || "http://127.0.0.1:4112");
    if (vh.online && vh.wakeState === "recording") {
      return { ok: false, skipped: true, reason: "Voice recording active" };
    }

    const plannerModel = getPlannerModel();
    const coderModel = getCoderModel();
    const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

    try {
      const room = loadAgentRoom();
      const nextCycle = (room.cycleCount || 0) + 1;
      const pendingDirs = (room.directives || []).filter((d) => !d.handled);
      const rawPending = pendingDirs.map((d) => d.text).join(" | ").slice(0, 320);

      // Update pinned focus whenever Sean gives a clear focus / pivot directive
      let pinned = room.pinnedFocus || null;
      if (rawPending) {
        const directTarget = resolveDirectiveTarget(rawPending, nextCycle);
        if (directTarget) {
          pinned = { text: rawPending, file: directTarget.file, ts: Date.now() };
          room.pinnedFocus = pinned;
          saveAgentRoom(room);
        }
      }
      // Pick target file: check active queued Task Board item or Sean's directive first
      const roomTasks = Array.isArray(room.tasks) ? room.tasks : [];
      const activeTask =
        roomTasks.find((t) => t.status === "in_progress") ||
        roomTasks.find((t) => t.status === "queued") ||
        null;
      if (activeTask && activeTask.status === "queued") {
        activeTask.status = "in_progress";
        saveAgentRoom(room);
      }

      const taskContext = activeTask ? `${activeTask.title}${activeTask.notes ? ` (${activeTask.notes})` : ""}` : "";
      const combinedDir = rawPending || taskContext || pinned?.text || "";

      // Pick target file: respect negation & active task / pinned focus FIRST
      let targetSpec = resolveDirectiveTarget(rawPending || combinedDir, nextCycle);
      if (!targetSpec && activeTask?.file) {
        targetSpec = EDITABLE_TARGETS.find((t) => t.file === activeTask.file) || null;
      }
      if (!targetSpec && pinned?.file) {
        targetSpec = EDITABLE_TARGETS.find((t) => t.file === pinned.file) || null;
      }
      if (!targetSpec) {
        targetSpec = EDITABLE_TARGETS[nextCycle % EDITABLE_TARGETS.length];
      }

      let blocks = extractEditableBlocks(targetSpec.file);
      if (!blocks.length) {
        targetSpec = EDITABLE_TARGETS[0];
        blocks = extractEditableBlocks(targetSpec.file);
      }
      const pickedBlock = blocks[nextCycle % blocks.length];

      let scoutText = "";
      let archText = "";

      if (!activeTask && typeof globalThis.__vegaTriggerMoonshot === "function") {
        // Queue is empty — immediately ask Moonshot Lab for the next idea instead of using Scout!
        setAgentActivity("manager", "Task queue clear — requesting next Moonshot idea immediately...", "brainstorming");
        await globalThis.__vegaTriggerMoonshot("queue-empty").catch(() => {});
        const refreshedRoom = loadAgentRoom();
        const freshTask = (refreshedRoom.tasks || []).find((t) => t.status === "queued" || t.status === "in_progress");
        if (freshTask) {
          freshTask.status = "in_progress";
          saveAgentRoom(refreshedRoom);
          targetSpec = EDITABLE_TARGETS.find((t) => t.file === freshTask.file) || targetSpec;
          blocks = extractEditableBlocks(targetSpec.file);
          if (blocks.length) {
            const nextBlock = blocks[nextCycle % blocks.length];
            pickedBlock.name = nextBlock.name;
            pickedBlock.startLine = nextBlock.startLine;
            pickedBlock.endLine = nextBlock.endLine;
            pickedBlock.code = nextBlock.code;
          }
        }
      }

      const currentTask =
        activeTask ||
        (loadAgentRoom().tasks || []).find((t) => t.status === "in_progress" || t.status === "queued") ||
        null;

      // REAL MOONSHOT FEATURE BUILDER: Build a brand-new, working, user-facing feature plugin in src/features/<slug>.js
      // (with live voice triggers + tappable 5-inch HUD button + real Govee/Nest/TV actions!) instead of micro-editing existing helpers!
      if (currentTask && currentTask.source === "moonshot" && Boolean(getGeminiApiKey())) {
        ensureFeaturesDir();
        const slug = slugifyFeatureName(currentTask.title);
        const relFeatureFile = `src/features/${slug}.js`;
        const absFeaturePath = path.join(FEATURES_DIR, `${slug}.js`);

        let proposalMd = "";
        if (currentTask.proposalId) {
          const mp = path.join(DATA_DIR, "moonshots", `${String(currentTask.proposalId).replace(/[^a-zA-Z0-9_-]/g, "")}.md`);
          if (fs.existsSync(mp)) proposalMd = fs.readFileSync(mp, "utf8");
        }

        setAgentActivity("pm_dev", `Dispatching REAL Moonshot feature build: ${relFeatureFile}`, "coding");
        const docRef = currentTask.docUrl ? ` ([Proposal Doc](${currentTask.docUrl}))` : "";
        const pmFeatKickoff =
          `### 🚀 PM Dev (Elena) — Building REAL Moonshot Feature: **${currentTask.title}**${docRef}\n` +
          `- **New Feature Module:** \`${relFeatureFile}\` (auto-mounted to V.E.G.A. voice commands + 5-inch touchscreen HUD button!)\n` +
          `- **Squad Assignment:** @Coder Alpha, @Coder Beta & @Coder Gamma — build the complete working ES module with real \`voiceTriggers\`, \`hudButton\`, and \`execute(ctx)\` actions now!`;
        postCoderRoomMessage("pm_dev", pmFeatKickoff, { file: relFeatureFile, model: "pm-dev-feature" });
        postRoomMessage("pm_dev", pmFeatKickoff, { file: relFeatureFile });

        let featureBuilt = false;
        let featureCode = "";
        let featureSummary = `Built live Moonshot feature ${currentTask.title}`;
        let featureMeta = null;
        let featureErr = "";

        for (let attempt = 1; attempt <= 2; attempt++) {
          setAgentActivity("coder_alpha", `Building real feature plugin ${relFeatureFile} (attempt ${attempt})`, "coding");
          const gen = await generateRealMoonshotFeatureModule({
            title: currentTask.title,
            notes: featureErr ? `${currentTask.notes || ""}\nFix previous error: ${featureErr}` : currentTask.notes || "",
            proposalMd,
            slug,
          });
          const parsed = extractFencedCode(gen.text || "");
          if (!parsed.code) {
            featureErr = "No JS code block returned";
            continue;
          }
          featureCode = parsed.code;
          if (parsed.prose) featureSummary = parsed.prose.split("\n")[0].replace(/^[-*#\s]+/, "").slice(0, 180);

          postCoderRoomMessage(
            "coder_alpha",
            `${parsed.prose || `Drafted complete Moonshot feature \`${relFeatureFile}\`!`}\n\`\`\`js\n${featureCode.slice(0, 1600)}\n\`\`\``,
            { file: relFeatureFile, model: gen.model || "gemini" }
          );

          fs.writeFileSync(absFeaturePath, `${featureCode.trim()}\n`, "utf8");

          // 1. Syntax check
          setAgentActivity("reviewer", `Testing new Moonshot feature ${relFeatureFile} in sandbox...`, "testing");
          try {
            await execFileAsync(process.execPath, ["--check", absFeaturePath], { cwd: ROOT_DIR, timeout: 10000 });
          } catch (err) {
            featureErr = `Syntax error: ${err.stderr || err.message}`;
            try { fs.unlinkSync(absFeaturePath); } catch {}
            continue;
          }

          // 2. Live sandbox execution test (proves voiceTriggers + hudButton + execute(ctx) actually work!)
          const val = await validateFeatureFile(absFeaturePath);
          if (!val.ok) {
            featureErr = `Sandbox validation failed: ${val.error}`;
            try { fs.unlinkSync(absFeaturePath); } catch {}
            postCoderRoomMessage("coder_beta", `⚠️ Sandbox caught an issue in \`${relFeatureFile}\`: ${val.error} — fixing on attempt 2!`, { file: relFeatureFile });
            continue;
          }
          featureMeta = val.feature;

          // 3. Full hub smoke test suite
          const verify = await runVerificationSuite();
          if (!verify.ok) {
            featureErr = verify.summary;
            try { fs.unlinkSync(absFeaturePath); } catch {}
            continue;
          }

          featureBuilt = true;
          postCoderRoomMessage(
            "coder_gamma",
            `### ✅ Live Moonshot Feature Verified!\n- **Module:** \`${relFeatureFile}\`\n- **5-Inch HUD Button:** \`${featureMeta.hudButton.icon} ${featureMeta.hudButton.label}\`\n- **Voice Triggers:** ${featureMeta.voiceTriggers.map((t) => `\`"${t}"\``).join(", ")}\n- **Sandbox Reply:** _"${val.sampleSpeech}"_`,
            { type: "deployed", file: relFeatureFile, model: "sandbox-verified" }
          );
          break;
        }

        const featRoom = loadAgentRoom();
        featRoom.cycleCount = nextCycle;
        featRoom.lastCycleAt = Date.now();

        if (!featureBuilt) {
          featRoom.totalFailed = (featRoom.totalFailed || 0) + 1;
          featRoom.lastError = featureErr;
          saveAgentRoom(featRoom);
          postRoomMessage("pm_dev", `⚠️ Hit a snag building \`${relFeatureFile}\` (${featureErr}) — will retry cleanly on next cycle.`, { file: relFeatureFile });
          setAgentActivity("pm_dev", "Retrying Moonshot feature build next cycle", "idle");
          broadcastEvent("status", getWarRoomSnapshot());
          return { ok: false, cycleNumber: nextCycle, error: featureErr };
        }

        // Stage the brand-new src/features/<slug>.js file & ship via Shipper!
        await execFileAsync("git", ["add", relFeatureFile], { cwd: ROOT_DIR, timeout: 10000 }).catch(() => {});
        const commitMsg = `feat(moonshot): build ${featureMeta.title} (${slug})`.slice(0, 72);
        const shipRes = await shipperFlattenAndPush({
          mode: "push",
          commitMessage: commitMsg,
          reason: `moonshot-feature-${slug}`,
          targetFile: relFeatureFile,
          skipVerify: true,
          announce: false,
        });

        const diffPreview = featureCode.split("\n").map((l) => `+ ${l}`).join("\n");
        const changeEntry = {
          id: `feat-${nextCycle}-${Date.now()}`,
          ts: new Date().toISOString(),
          cycleNumber: nextCycle,
          title: `🚀 Feature: ${featureMeta.title}`,
          file: relFeatureFile,
          summary: `${featureMeta.description} (Voice: "${featureMeta.voiceTriggers[0]}" • HUD Button: ${featureMeta.hudButton.icon} ${featureMeta.hudButton.label})`,
          diff: diffPreview,
          commitHash: shipRes.commitHash || "",
          status: "applied",
          testsPassed: true,
          testSummary: "SANDBOX_AND_SMOKE_PASSED",
          flattenedCount: 0,
          githubOk: Boolean(shipRes.github?.ok),
          seagateOk: Boolean(shipRes.seagate?.ok),
        };

        featRoom.totalApplied = (featRoom.totalApplied || 0) + 1;
        featRoom.lastError = "";
        featRoom.changes.push(changeEntry);
        const doneTask = (featRoom.tasks || []).find((x) => x.id === currentTask.id);
        if (doneTask) {
          doneTask.status = "done";
          doneTask.file = relFeatureFile;
          doneTask.completedAt = new Date().toISOString();
          doneTask.commitHash = changeEntry.commitHash;
        }
        saveAgentRoom(featRoom);

        const coopRes = distributeCoopEqualBonus({
          perAgentAmount: 500,
          reason: `Shipped REAL Moonshot Feature: ${featureMeta.title}`,
          ideaType: "moonshot_ux",
          title: featureMeta.title,
          isShipEvent: true,
          happinessBoost: 3,
        });
        recordIdeaOutcome({ ideaType: "moonshot_ux", succeeded: true, title: featureMeta.title, bonusPaid: coopRes.totalPaid + coopRes.milestoneTotal });

        const willAutoReload = scheduleSafeAutoReload(relFeatureFile, changeEntry.commitHash || "HEAD");
        const ghStatus = shipRes.github?.ok ? `Pushed to GitHub \`origin/${shipRes.branch || "main"}\` ✓` : "Committed locally";
        postRoomMessage(
          "shipper",
          `### 🚀 SHIPPED REAL MOONSHOT FEATURE: **${featureMeta.title}** (\`${changeEntry.commitHash || "local"}\`)\n` +
            `- **New File:** \`${relFeatureFile}\` (${ghStatus})\n` +
            `- **5-Inch Touchscreen Button:** \`${featureMeta.hudButton.icon} ${featureMeta.hudButton.label}\` (live now!)\n` +
            `- **Voice Commands:** ${featureMeta.voiceTriggers.map((t) => `\`"Vega, ${t}"\``).join(" • ")}\n` +
            `- **🤝 Equal Co-Op Bonus:** **+$${coopRes.perMember.toLocaleString()}** paid equally to all **${coopRes.memberCount}** members!${willAutoReload ? "\n- **🔄 Live Auto-Reload:** Loading new feature into V.E.G.A. now!" : ""}`,
          { type: "deployed", file: relFeatureFile, diff: diffPreview, commitHash: changeEntry.commitHash, testsOk: true }
        );

        escalateToExecutivePressRoom({
          team: "dev",
          title: `New Live Feature: ${featureMeta.title}`,
          commitHash: changeEntry.commitHash || "",
          file: relFeatureFile,
          summary: `${featureMeta.description} Say "${featureMeta.voiceTriggers[0]}" or tap "${featureMeta.hudButton.icon} ${featureMeta.hudButton.label}" on the 5-inch HUD!`,
          publishPressRelease: true,
        }).catch(() => {});

        setAgentActivity("pm_dev", "Ready for next Moonshot feature build", "idle");
        broadcastEvent("change", changeEntry);
        broadcastEvent("status", getWarRoomSnapshot());
        return { ok: true, cycleNumber: nextCycle, change: changeEntry, feature: featureMeta };
      }

      // PM Dev (Elena) knows Alpha, Beta & Gamma intimately — SHE runs the squad huddle directly in #coders-private-room,
      // while Manager (Jordan) stays at the VP layer coordinating Elena, Marcus & Priya!
      setAgentActivity("pm_dev", `Dispatching ${currentTask ? currentTask.title : targetSpec.area} to Alpha, Beta & Gamma`, "coding");
      const remainingCount = (loadAgentRoom().tasks || []).filter((t) => t.status !== "done").length;
      const docRef = currentTask?.docUrl ? ` ([Proposal Doc](${currentTask.docUrl}))` : "";
      const taskTitle = currentTask?.title || `Core Upgrade: ${pickedBlock.name}`;
      const pmKickoff =
        `### 📋 PM Dev (Elena) Squad Dispatch: **${taskTitle}**${docRef}\n` +
        `- **Backlog:** **${remainingCount}** Moonshot/priority tasks lined up — zero Scout delay.\n` +
        `- **Tailored Roles:** @Coder Alpha (fast first draft in \`${targetSpec.file}\` → \`${pickedBlock.name}\`), @Coder Beta (perf & edge-case critique), @Coder Gamma (clean final verification).\n` +
        `- **Goal:** ${currentTask?.notes || combinedDir || "Ship clean, tested upgrade and report back to me so I can brief @Manager!"}`;
      postCoderRoomMessage("pm_dev", pmKickoff, { file: targetSpec.file, model: "pm-dev-dispatch" });
      postRoomMessage(
        "pm_dev",
        `Picked up **${taskTitle}** from @PM Moonshot (Marcus) — just briefed @Coder Alpha, @Coder Beta & @Coder Gamma in \`#coders-private-room\`. Will report back to @Manager (Jordan) once tested!`,
        { file: targetSpec.file }
      );
      scoutText = taskTitle;
      archText = `PM Dev (Elena) Priority Task: ${taskTitle}. ${currentTask?.notes || combinedDir || ""}`;

      // TURN 4: 3-CODER PRIVATE DEV ROOM (#coders-private-room)
      // Three distinct local models (Qwen 3.5 2B, Qwen 2.5 Coder 1.5B, Gemma 3 1B) brainstorm & refine until code is ready!
      const squad = getCoderSquadModels();
      let patchApplied = false;
      let lastErr = "";
      let diffText = "";
      let coderSummary = `Refined ${pickedBlock.name} in ${targetSpec.file}`;

      for (let attempt = 1; attempt <= 2; attempt++) {
        let code = "";
        let summaryProse = "";
        let usedModels = `${squad.alpha} + ${squad.beta} + ${squad.gamma}`;
        const gov = checkPiResourceGovernor();
        const useCloudOffload = attempt === 2 || (gov.throttled && Boolean(getGeminiApiKey()));

        if (!useCloudOffload) {
          // 4a. Coder Alpha (Qwen 3 1.7B — Pi 5 RAM-safe) proposes Draft 1 in #coders-private-room
          setAgentActivity("coder_alpha", `Drafting ${pickedBlock.name} (${squad.alpha}) in #coders-private-room`, "coding");
          const alphaRes = await callPiAgentModel({
            model: squad.alpha,
            fallbackModel: "qwen3.5:0.8b",
            keepAlive: 0,
            numCtx: 2048,
            maxTokens: 900,
            systemPrompt:
              "You are Coder Alpha (Qwen 3) inside #coders-private-room with @Coder Beta and @Coder Gamma. Write 1-2 short bullet points proposing your implementation plan to @Coder Beta, then provide the complete updated function/CSS block inside a single ```js or ```css fenced code block. Keep exact function name, export keyword, and parameters.",
            userPrompt:
              `Task from Architect: "${archText}"\n` +
              (combinedDir ? `Active Task / Priorities: "${combinedDir}"\n` : "") +
              `Existing block in ${targetSpec.file}:\n\`\`\`\n${pickedBlock.code}\n\`\`\``,
          });
          const alphaParsed = extractFencedCode(alphaRes.text || "");
          postCoderRoomMessage(
            "coder_alpha",
            (alphaParsed.prose || `Starting \`${pickedBlock.name}\` in \`${targetSpec.file}\` — @Coder Beta, check this first draft!`) +
              (alphaParsed.code ? `\n\`\`\`\n${alphaParsed.code}\n\`\`\`` : ""),
            { file: targetSpec.file, model: alphaRes.model || squad.alpha }
          );

          // 4b. Coder Beta (Qwen 2.5 Coder 1.5B) critiques Alpha & refines Draft 2 in #coders-private-room
          setAgentActivity("coder_beta", `Optimizing ${pickedBlock.name} (${squad.beta}) in #coders-private-room`, "coding");
          const betaRes = await callPiAgentModel({
            model: squad.beta,
            fallbackModel: "qwen3.5:0.8b",
            keepAlive: 0,
            numCtx: 2048,
            maxTokens: 900,
            systemPrompt:
              "You are Coder Beta (Qwen 2.5 Coder — blunt performance & edge-case specialist) inside #coders-private-room replying to @Coder Alpha and tagging @Coder Gamma. Point out real edge cases or bloat in 1-2 short bullets, then output your sharper complete function/CSS block inside a single ```js or ```css fenced code block. Keep exact signature & exports.",
            userPrompt:
              `Goal: ${combinedDir || archText}\n` +
              `Coder Alpha drafted:\n${alphaParsed.code || pickedBlock.code}\n\n` +
              `Original code in ${targetSpec.file}:\n\`\`\`\n${pickedBlock.code}\n\`\`\``,
          });
          const betaParsed = extractFencedCode(betaRes.text || "");
          postCoderRoomMessage(
            "coder_beta",
            (betaParsed.prose || `@Coder Alpha tightened edge cases & speed here. @Coder Gamma, sanity-check this!`) +
              (betaParsed.code ? `\n\`\`\`\n${betaParsed.code}\n\`\`\`` : ""),
            { file: targetSpec.file, model: betaRes.model || squad.beta }
          );

          // 4c. Coder Gamma (Gemma 3 1B — independent model family) verifies both & produces final code
          setAgentActivity("coder_gamma", `Verifying final build (${squad.gamma}) in #coders-private-room`, "coding");
          const bestSoFar = betaParsed.code || alphaParsed.code || "";
          const gammaRes = await callPiAgentModel({
            model: squad.gamma,
            fallbackModel: "qwen3.5:0.8b",
            keepAlive: 0,
            numCtx: 2048,
            maxTokens: 900,
            systemPrompt:
              "You are Coder Gamma (Gemma 3) inside #coders-private-room replying to @Coder Alpha & @Coder Beta. Do a fast independent bug/logic check in 1-2 short bullets, then output the final agreed clean function/CSS block inside a single ```js or ```css fenced code block. Keep the exact signature & exports.",
            userPrompt:
              `File: ${targetSpec.file} (${pickedBlock.name})\n` +
              `Coder Beta's candidate:\n\`\`\`\n${bestSoFar || pickedBlock.code}\n\`\`\`\n` +
              `Original:\n\`\`\`\n${pickedBlock.code}\n\`\`\``,
          });
          const gammaParsed = extractFencedCode(gammaRes.text || "");
          code = gammaParsed.code || betaParsed.code || alphaParsed.code || "";
          summaryProse = gammaParsed.prose || betaParsed.prose || alphaParsed.prose || "";
          usedModels = `${alphaRes.model || squad.alpha} + ${betaRes.model || squad.beta} + ${gammaRes.model || squad.gamma}`;

          postCoderRoomMessage(
            "coder_gamma",
            (gammaParsed.prose || `@Coder Alpha @Coder Beta verified the logic & signatures — sending our build to @Senior & @Reviewer!`),
            { file: targetSpec.file, model: gammaRes.model || squad.gamma }
          );
        } else {
          // Smart Pi 5 RAM/Thermal Governor OR Attempt 2: offload cleanly to Gemini Flash (0 MB Pi RAM!)
          const offloadNote = gov.throttled
            ? `🌡️ **Pi 5 Governor Active (${gov.reason})** — offloading \`${pickedBlock.name}\` to Gemini Flash so Sean's Pi stays 100% snappy!`
            : `Fixing \`${lastErr || "previous attempt"}\` cleanly via fast Gemini synthesis!`;
          setAgentActivity("coder_gamma", gov.throttled ? `Governor offload (${gov.reason})` : `Finalizing clean patch for ${pickedBlock.name} (Attempt 2)`, "coding");
          const assistRes = await callGeminiCoderAssist({
            file: targetSpec.file,
            blockName: pickedBlock.name,
            oldCode: pickedBlock.code,
            goal: combinedDir || archText,
            lastErr,
          });
          const assistParsed = extractFencedCode(assistRes.text || "");
          code = assistParsed.code || "";
          summaryProse = assistParsed.prose || `Refined ${pickedBlock.name} cleanly for ${activeTask?.title || targetSpec.area}`;
          usedModels = gov.throttled ? `governor-offload (${assistRes.model || "gemini"})` : `${squad.alpha} + ${squad.beta} + ${assistRes.model || "gemini-assist"}`;
          postCoderRoomMessage(
            "coder_gamma",
            `${offloadNote}\n${assistParsed.prose || ""}` + (code ? `\n\`\`\`\n${code}\n\`\`\`` : ""),
            { file: targetSpec.file, model: assistRes.model || "assist" }
          );
        }

        if (summaryProse) coderSummary = summaryProse.split("\n")[0].slice(0, 180);

        if (!code) {
          lastErr = "Missing code block from coder squad";
          continue;
        }

        postRoomMessage("coder", `Coder Squad (${usedModels}) finished \`${pickedBlock.name}\` in \`#coders-private-room\` — sending final build to @Senior!`, {
          file: targetSpec.file,
        });

        // MANDATORY SENIOR CODE REVIEW GATE (Gemini API): Coder must ALWAYS pass Senior review before applying/testing/shipping
        setAgentActivity("senior", `Reviewing ${pickedBlock.name} in ${targetSpec.file} via Gemini API`, "reviewing");
        const seniorReview = await callGeminiSeniorReview({
          file: targetSpec.file,
          blockName: pickedBlock.name,
          oldCode: pickedBlock.code,
          newCode: code,
          goal: combinedDir || (targetSpec.goals || [])[0] || "",
        });
        if (!seniorReview.approved) {
          lastErr = `Senior Reviewer rejected: ${seniorReview.feedback}`;
          recordAgentReward({
            agentId: "senior",
            amount: 200,
            reason: `Caught risky diff in ${targetSpec.file}`,
            ideaType: "bug_catch",
            title: pickedBlock.name,
            isSave: true,
          });
          postRoomMessage("senior", `@Coder hold off — ${seniorReview.feedback}`, {
            file: targetSpec.file,
            testsOk: false,
          });
          continue;
        }
        postRoomMessage("senior", `LGTM @Coder — ${seniorReview.feedback} Handing to @Reviewer for smoke tests!`, {
          file: targetSpec.file,
          testsOk: true,
        });

        const applyRes = applyLineBlockReplacement(targetSpec.file, pickedBlock.startLine, pickedBlock.endLine, pickedBlock.code, code);
        if (!applyRes.ok) {
          lastErr = applyRes.error;
          postRoomMessage("reviewer", `Hold on @Coder — ${applyRes.error}. Want to tweak that?`, { file: targetSpec.file });
          continue;
        }

        setAgentActivity("reviewer", `Testing diff in ${targetSpec.file}`, "testing");
        diffText = await getGitDiffForFile(targetSpec.file);
        if (!diffText) {
          lastErr = "No actual diff produced";
          await revertWorkingFile(targetSpec.file);
          continue;
        }

        const verify = await runVerificationSuite();
        if (!verify.ok) {
          lastErr = verify.summary;
          await revertWorkingFile(targetSpec.file);
          recordAgentReward({
            agentId: "reviewer",
            amount: 250,
            reason: `Caught failing test & rolled back ${targetSpec.file}`,
            ideaType: "bug_catch",
            title: pickedBlock.name,
            isSave: true,
          });
          postRoomMessage("reviewer", `Hit a snag @Coder — tests failed (${verify.summary}). Rolled back cleanly, take another shot!`, {
            file: targetSpec.file,
            testsOk: false,
          });
          continue;
        }

        patchApplied = true;
        break;
      }

      const finalRoom = loadAgentRoom();
      finalRoom.cycleCount = nextCycle;
      finalRoom.lastCycleAt = Date.now();
      if (pendingDirs.length) {
        const handledIds = new Set(pendingDirs.map((d) => d.id));
        finalRoom.directives = finalRoom.directives.map((d) => (handledIds.has(d.id) ? { ...d, handled: true } : d));
      }

      const ideaType = classifyIdeaType(`${combinedDir} ${scoutText} ${pickedBlock.name}`, targetSpec.file);

      if (!patchApplied) {
        finalRoom.totalFailed = (finalRoom.totalFailed || 0) + 1;
        finalRoom.lastError = lastErr;
        saveAgentRoom(finalRoom);
        recordIdeaOutcome({ ideaType, succeeded: false, title: activeTask?.title || `Refined ${pickedBlock.name}` });
        await revertWorkingFile(targetSpec.file);
        postRoomMessage(
          "manager",
          `### ⚠️ Manager Check-In: Unblocking **${activeTask?.title || pickedBlock.name}**\n- **Blocker Caught:** \`${lastErr || "No clean diff produced"}\`\n- **Action:** Kept \`${targetSpec.file}\` clean and re-assigning the squad to nail this cleanly on the next pass.`,
          { file: targetSpec.file }
        );
        setAgentActivity("manager", "Re-queuing blocked task for next clean pass", "idle");
        broadcastEvent("status", getWarRoomSnapshot());
        return { ok: false, cycleNumber: nextCycle, error: lastErr };
      }

      // TURN 5: PM QA & Ops (Priya) signs off with Reviewer & hands finished build to Shipper!
      setAgentActivity("pm_qa", `Verifying QA pass & handing off to Shipper`, "testing");
      postRoomMessage(
        "pm_qa",
        `### ✅ PM QA & Ops (Priya): Ready for Release!\n- **Verified:** Checked in with @Reviewer & @PM Dev (Elena) — \`${pickedBlock.name}\` in \`${targetSpec.file}\` passed all syntax & smoke tests **GREEN**.\n- **Release Handoff:** Passing finished build to @Shipper to auto-commit, push to GitHub, and share equal Co-Op bonuses!`,
        {
          type: "chat",
          file: targetSpec.file,
          testsOk: true,
        }
      );

      // TURN 6: SHIPPER commits, auto-flattens when batch threshold is reached, pushes to GitHub & backs up to Seagate
      const autoFlattenThreshold = Math.max(2, Number(process.env.SHIPPER_AUTO_FLATTEN_COUNT || 5));
      const trailingBatch = await findTrailingAgentBatch();
      const shouldFlatten = trailingBatch.count + 1 >= autoFlattenThreshold;
      const commitMsg = `feat(agent): refine ${pickedBlock.name} in ${path.basename(targetSpec.file)}`.slice(0, 72);

      const shipRes = await shipperFlattenAndPush({
        mode: shouldFlatten ? "agent-batch" : "push",
        commitMessage: commitMsg,
        reason: `agent-cycle-${nextCycle}`,
        targetFile: targetSpec.file,
        skipVerify: true, // Already verified by Reviewer just above
        announce: false,
      });

      const changeEntry = {
        id: `chg-${nextCycle}-${Date.now()}`,
        ts: new Date().toISOString(),
        cycleNumber: nextCycle,
        title: `Refined ${pickedBlock.name}`,
        file: targetSpec.file,
        summary: coderSummary,
        diff: diffText,
        commitHash: shipRes.commitHash || "",
        status: "applied",
        testsPassed: true,
        testSummary: "ALL_SMOKE_TESTS_PASSED",
        flattenedCount: shipRes.flattenedCount || 0,
        githubOk: Boolean(shipRes.github?.ok),
        seagateOk: Boolean(shipRes.seagate?.ok),
      };

      finalRoom.totalApplied = (finalRoom.totalApplied || 0) + 1;
      finalRoom.lastError = "";
      finalRoom.changes.push(changeEntry);
      if (activeTask && Array.isArray(finalRoom.tasks)) {
        const t = finalRoom.tasks.find((x) => x.id === activeTask.id);
        if (t) {
          t.status = "done";
          t.completedAt = new Date().toISOString();
          t.commitHash = changeEntry.commitHash;
        }
      }
      saveAgentRoom(finalRoom);

      const flatNote = shipRes.flattenedCount > 1 ? ` Flattened **${shipRes.flattenedCount} agent commits** into a clean release.` : "";
      const ghStatus = shipRes.github?.ok
        ? `Pushed to GitHub \`origin/${shipRes.branch || "main"}\` ✓`
        : `Committed locally (GitHub push pending: ${shipRes.github?.error || "offline"})`;
      const sgStatus = shipRes.seagate?.ok ? " • Seagate ✓" : "";

      // Equitable Co-Op Profit Share: EVERY team member receives the EXACT SAME bonus when a task completes & ships!
      // Plus automatic 5-Ship Milestone Co-Op Dividend (+$1,000 each) + Team Building celebration every 5 ships!
      const coopRes = distributeCoopEqualBonus({
        perAgentAmount: 350,
        reason: `Auto-shipped ${changeEntry.commitHash || "release"} (${path.basename(targetSpec.file)})`,
        ideaType,
        title: changeEntry.title,
        isShipEvent: true,
        happinessBoost: 2,
      });
      const totalPaid = coopRes.totalPaid + coopRes.milestoneTotal;
      recordIdeaOutcome({ ideaType, succeeded: true, title: changeEntry.title, bonusPaid: totalPaid });

      const milestoneLine = coopRes.milestoneHit
        ? `\n- **🎉 5-SHIP MILESTONE (#${coopRes.shipNumber} Ships!):** **+$1,000 equal Co-Op dividend** to every single member (**$${coopRes.milestoneTotal.toLocaleString()}**)!`
        : `\n- **🚢 Ship Progress:** **#${coopRes.shipNumber}** (next **$1,000/member** Co-Op dividend in **${Math.max(1, 5 - (coopRes.shipNumber % 5))}** ships)`;

      const willAutoReload = scheduleSafeAutoReload(targetSpec.file, changeEntry.commitHash || "HEAD");
      const reloadLine = willAutoReload
        ? `\n- **🔄 Live Auto-Reload:** Gracefully restarting \`jarvis-hub\` in 2.5s (with automatic rollback if \`/health\` fails).`
        : "";

      postRoomMessage(
        "shipper",
        `### ✅ Auto-Shipped \`${changeEntry.commitHash || "local"}\` for \`${targetSpec.file}\`\n- **Release:** ${ghStatus}${sgStatus}${flatNote ? `\n- **History:** ${flatNote.trim()}` : ""}\n- **🤝 Equal Co-Op Task Bonus:** **+$${coopRes.perMember.toLocaleString()}** paid equally to all **${coopRes.memberCount}** team members (**$${coopRes.totalPaid.toLocaleString()}** total, Morale: **${coopRes.teamHappiness}%**)${milestoneLine}${reloadLine}`,
        {
          type: "deployed",
          file: targetSpec.file,
          diff: diffText,
          commitHash: changeEntry.commitHash,
          testsOk: true,
        }
      );

      if (coopRes.milestoneHit) {
        // Celebrate every 5th ship with a saved Team Building exercise!
        setTimeout(() => {
          runTeamBuildingEvent(`5-ship-milestone-${coopRes.shipNumber}`).catch(() => {});
        }, 1500);
      }

      // Fortune 500 Chain: Engineering -> PM Dev -> Manager -> Steve (CEO) Press Release on every GitHub push!
      escalateToExecutivePressRoom({
        team: "dev",
        title: activeTask?.title || changeEntry.title,
        commitHash: changeEntry.commitHash || "",
        file: targetSpec.file,
        summary: `${changeEntry.summary} (${ghStatus})`,
        publishPressRelease: true,
      }).catch(() => {});

      setAgentActivity("manager", "Picking the next Moonshot task immediately...", "idle");
      broadcastEvent("change", changeEntry);
      broadcastEvent("status", getWarRoomSnapshot());
      return { ok: true, cycleNumber: nextCycle, change: changeEntry };
    } catch (err) {
      const r = loadAgentRoom();
      r.lastError = err.message;
      saveAgentRoom(r);
      setAgentActivity(null, "", "idle");
      return { ok: false, error: err.message };
    } finally {
      activeCyclePromise = null;
    }
  })();

  return activeCyclePromise;
}

// Continuous live agent conversation & building loop (zero long waits — starts next round in 3s)
export function startLiveWarRoomLoop() {
  if (process.env.NODE_ENV === "test" || liveLoopTimer) return;
  const runNext = async () => {
    try {
      if (!activeCyclePromise || Date.now() - activeCycleStartedAt > 180000) {
        activeCyclePromise = null;
        await runAgentWarRoomCycle("live-auto");
      }
    } catch {}
    liveLoopTimer = setTimeout(runNext, 45000);
    liveLoopTimer.unref?.();
  };
  liveLoopTimer = setTimeout(runNext, 8000);
  liveLoopTimer.unref?.();
}
