import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { runFullBackup } from "./backupService.js";
import { loadUserProfile } from "./profileService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const ROOM_FILE = path.join(DATA_DIR, "agentRoom.json");

// Strict allowlist of real V.E.G.A. codebase files that autonomous agents can inspect & modify.
// Core server boot, auth portal, war-room engine, and backup scripts remain protected.
export const EDITABLE_TARGETS = [
  {
    file: "src/services/geminiService.js",
    area: "AI Prompting, Command Routing & Grounding",
    goals: [
      "Improve local Qwen prompt clarity, concise spoken responses, or smart command intent handling",
      "Improve SearXNG grounding query cleanup or context extraction",
      "Reduce fallback latency and improve error handling in AI calls",
    ],
  },
  {
    file: "src/services/factCacheService.js",
    area: "Instant Memory & Fact Cache",
    goals: [
      "Improve question normalization so natural phrasings hit instant local memory more reliably",
      "Add clean helpers or edge-case guards for cache lookup/expiry",
    ],
  },
  {
    file: "src/services/lightsService.js",
    area: "Govee LAN Smart Lighting Control",
    goals: [
      "Improve UDP/LAN light scene reliability, color presets, or room matching",
    ],
  },
  {
    file: "src/services/climateService.js",
    area: "Nest Thermostat Control",
    goals: [
      "Improve thermostat routine feedback, temperature validation, or error recovery",
    ],
  },
  {
    file: "public/app.js",
    area: "Touchscreen Frontend UX & Voice Interaction",
    goals: [
      "Improve talking-head feedback, thinking/speaking state UX, or responsive button feedback",
      "Improve Web Speech/TTS fallback handling or system telemetry formatting",
    ],
  },
  {
    file: "public/styles.css",
    area: "HUD Visual Polish & Animations",
    goals: [
      "Enhance V.E.G.A. glowing neon HUD visual states, subtle animations, or readability on 800x480 screen",
    ],
  },
  {
    file: "public/index.html",
    area: "Touchscreen HUD Layout",
    goals: [
      "Keep all DOM IDs intact while refining quick-action accessibility or status indicators",
    ],
  },
  {
    file: "scripts/voice_daemon.py",
    area: "Whisper STT, VAD & Wake-Word Pipeline",
    goals: [
      "Improve voice activity gating clarity, noise threshold robustness, or snapshot reliability",
    ],
  },
];

export const AGENT_PROFILES = {
  scout: { id: "scout", name: "Scout", role: "Codebase & Web Researcher", color: "#38bdf8", badge: "SCOUT" },
  architect: { id: "architect", name: "Architect", role: "System Planner", color: "#a78bfa", badge: "ARCHITECT" },
  coder: { id: "coder", name: "Coder", role: "Qwen 2.5 Coder (1.5B)", color: "#34d399", badge: "CODER" },
  reviewer: { id: "reviewer", name: "Reviewer", role: "QA & Git Verifier", color: "#fbbf24", badge: "QA" },
  sean: { id: "sean", name: "Sean", role: "Owner", color: "#f472b6", badge: "OWNER" },
  system: { id: "system", name: "V.E.G.A. Core", role: "Runtime", color: "#94a3b8", badge: "SYS" },
};

const listeners = new Set();
let activeCyclePromise = null;

export function subscribeAgentRoom(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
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
    autoMode: true,
    cycleCount: 0,
    totalApplied: 0,
    totalFailed: 0,
    lastCycleAt: 0,
    currentPhase: "idle",
    activeAgent: null,
    lastError: "",
    directives: [],
    messages: [],
    changes: [],
  };
  try {
    if (!fs.existsSync(ROOM_FILE)) {
      const seeded = {
        ...initial,
        messages: [
          {
            id: `msg-boot-${Date.now()}`,
            ts: new Date().toISOString(),
            agentId: "system",
            agentName: AGENT_PROFILES.system.name,
            role: AGENT_PROFILES.system.role,
            color: AGENT_PROFILES.system.color,
            badge: AGENT_PROFILES.system.badge,
            type: "status",
            text: "Multi-Agent War Room initialized on Raspberry Pi 5. Agents work directly on V.E.G.A. source files with live syntax + smoke test verification and instant git rollback.",
          },
        ],
      };
      saveAgentRoom(seeded);
      return seeded;
    }
    const parsed = JSON.parse(fs.readFileSync(ROOM_FILE, "utf8"));
    return { ...initial, ...parsed };
  } catch {
    return initial;
  }
}

export function saveAgentRoom(room) {
  ensureDataDir();
  const next = { ...room };
  if (Array.isArray(next.messages) && next.messages.length > 160) {
    next.messages = next.messages.slice(-160);
  }
  if (Array.isArray(next.changes) && next.changes.length > 40) {
    next.changes = next.changes.slice(-40);
  }
  if (Array.isArray(next.directives) && next.directives.length > 20) {
    next.directives = next.directives.slice(-20);
  }
  const tmp = `${ROOM_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, ROOM_FILE);
  return next;
}

export function postRoomMessage(agentId, text, extra = {}) {
  const room = loadAgentRoom();
  const profile = AGENT_PROFILES[agentId] || AGENT_PROFILES.system;
  const msg = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: String(text || "").trim(),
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

function setRoomPhase(phase, activeAgent = null) {
  const room = loadAgentRoom();
  room.currentPhase = phase;
  room.activeAgent = activeAgent;
  saveAgentRoom(room);
  broadcastEvent("phase", { phase, activeAgent, isRunning: Boolean(activeCyclePromise) });
}

export function setWarRoomPaused(paused, reason = "") {
  const room = loadAgentRoom();
  room.paused = Boolean(paused);
  room.pauseReason = paused ? reason || "Paused by Sean" : "";
  saveAgentRoom(room);
  postRoomMessage("system", paused ? `Agent loop paused (${room.pauseReason}).` : "Agent loop resumed.");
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

function parseJsonObjectFromText(raw) {
  const clean = String(raw || "").replace(/```json|```/gi, "").trim();
  const a = clean.indexOf("{");
  const b = clean.lastIndexOf("}");
  if (a === -1 || b <= a) return null;
  try {
    return JSON.parse(clean.slice(a, b + 1));
  } catch {
    return null;
  }
}

async function callPiAgentModel({ model, systemPrompt, userPrompt, maxTokens = 320, jsonMode = false, keepAlive = "3m", numCtx = 1536 }) {
  const s = store.get().settings || {};
  const ollamaUrl = (process.env.CODER_OLLAMA_URL || s.coderOllamaUrl || s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const body = {
    model,
    stream: false,
    think: false,
    keep_alive: keepAlive,
    options: {
      temperature: 0.2,
      num_ctx: numCtx,
      num_predict: maxTokens,
    },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };
  if (jsonMode) body.format = "json";
  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    if (!resp.ok) return { ok: false, error: `Ollama HTTP ${resp.status}` };
    const data = await resp.json();
    const text = String(data?.message?.content || "").trim();
    if (!text) return { ok: false, error: "Empty response from Ollama" };
    return { ok: true, model, text };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function getCoderModel() {
  const s = store.get().settings || {};
  return process.env.CODER_OLLAMA_MODEL || s.coderOllamaModel || "qwen2.5-coder:1.5b";
}

function getPlannerModel() {
  const s = store.get().settings || {};
  return process.env.PLANNER_OLLAMA_MODEL || process.env.OLLAMA_MODEL || s.ollamaModel || "qwen3.5:0.8b";
}

function extractNumberedSlice(relFile, startLine = 1, maxLines = 65) {
  const abs = path.resolve(ROOT_DIR, relFile);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) return { ok: false, error: "File not found" };
  const allLines = fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n").split("\n");
  const totalLines = allLines.length;
  const clampedStart = Math.max(1, Math.min(totalLines, startLine));
  const endLine = Math.min(totalLines, clampedStart + maxLines - 1);
  const snippet = allLines.slice(clampedStart - 1, endLine).join("\n");
  return { ok: true, totalLines, startLine: clampedStart, endLine, snippet };
}

function pickInspectionSlices(relFile, hint = "") {
  const abs = path.resolve(ROOT_DIR, relFile);
  const content = fs.readFileSync(abs, "utf8").replace(/\r\n/g, "\n");
  const lines = content.split("\n");
  if (lines.length <= 75) {
    return [{ startLine: 1, endLine: lines.length, snippet: content }];
  }
  const kw = String(hint || "").toLowerCase().split(/\s+/).filter((w) => w.length >= 4);
  let bestLine = 1;
  let bestScore = -1;
  for (let i = 0; i < lines.length; i++) {
    const low = lines[i].toLowerCase();
    let score = 0;
    for (const k of kw) {
      if (low.includes(k)) score += 2;
    }
    if (/^(export\s+)?(async\s+)?function\b|^def\s+/.test(lines[i])) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestLine = Math.max(1, i - 6);
    }
  }
  const slice = extractNumberedSlice(relFile, bestLine, 60);
  return [slice];
}

export function applyExactPatchToFile(relFile, targetExact, replacement) {
  if (!isEditableFileAllowed(relFile)) {
    return { ok: false, error: `File "${relFile}" is outside EDITABLE_TARGETS allowlist` };
  }
  const abs = path.resolve(ROOT_DIR, relFile);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) {
    return { ok: false, error: `File not found: ${relFile}` };
  }
  const targetNorm = String(targetExact || "").replace(/\r\n/g, "\n");
  const replaceNorm = String(replacement || "").replace(/\r\n/g, "\n");
  if (targetNorm.trim().length < 18) {
    return { ok: false, error: "targetExact too short (must be >= 18 chars to avoid ambiguous edits)" };
  }
  if (!replaceNorm.trim()) {
    return { ok: false, error: "replacement cannot be empty" };
  }
  if (targetNorm === replaceNorm) {
    return { ok: false, error: "replacement is identical to targetExact (no actual code change)" };
  }
  const rawContent = fs.readFileSync(abs, "utf8");
  const hadCrlf = rawContent.includes("\r\n");
  const normContent = rawContent.replace(/\r\n/g, "\n");

  const firstIdx = normContent.indexOf(targetNorm);
  if (firstIdx === -1) {
    return { ok: false, error: "targetExact did not match the target file verbatim" };
  }
  if (normContent.indexOf(targetNorm, firstIdx + 1) !== -1) {
    return { ok: false, error: "targetExact matched multiple locations; include more surrounding lines" };
  }

  const lineDelta = Math.abs(replaceNorm.split("\n").length - targetNorm.split("\n").length);
  if (lineDelta > 45) {
    return { ok: false, error: `Patch line delta (${lineDelta}) exceeds 45-line safety bound` };
  }

  const nextNorm =
    normContent.slice(0, firstIdx) + replaceNorm + normContent.slice(firstIdx + targetNorm.length);
  const finalText = hadCrlf ? nextNorm.replace(/\n/g, "\r\n") : nextNorm;
  fs.writeFileSync(abs, finalText, "utf8");
  return { ok: true };
}

async function runVerificationSuite(changedRelFile = "") {
  const details = [];
  let ok = true;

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
      details.push(`Syntax fail (${rel}): ${(err.stderr || err.message).slice(0, 220)}`);
    }
  }

  if (!changedRelFile || changedRelFile.endsWith(".py")) {
    try {
      const pyBin = os.platform() === "linux" ? "python3" : "python";
      await execFileAsync(pyBin, ["-m", "py_compile", "scripts/voice_daemon.py"], { cwd: ROOT_DIR, timeout: 10000 });
    } catch (err) {
      ok = false;
      details.push(`Python syntax fail: ${(err.stderr || err.message).slice(0, 220)}`);
    }
  }

  const domCheck = checkUiDomBindings();
  if (!domCheck.ok) {
    ok = false;
    details.push(`UI DOM binding mismatch: missing ${domCheck.missing.join(", ")}`);
  }

  try {
    const smokeRes = await execFileAsync("node", ["tests/smoke.test.js"], {
      cwd: ROOT_DIR,
      timeout: 30000,
      env: { ...process.env, NODE_ENV: "test" },
    });
    if (!String(smokeRes.stdout || "").includes("ALL_SMOKE_TESTS_PASSED")) {
      ok = false;
      details.push("smoke.test.js did not print ALL_SMOKE_TESTS_PASSED");
    } else {
      details.push("ALL_SMOKE_TESTS_PASSED");
    }
  } catch (err) {
    ok = false;
    details.push(`smoke.test.js failed: ${(err.stderr || err.stdout || err.message).slice(0, 260)}`);
  }

  return { ok, summary: details.join(" | ") };
}

async function getGitDiffForFile(relFile) {
  try {
    const { stdout } = await execFileAsync("git", ["diff", "--unified=3", "--", relFile], {
      cwd: ROOT_DIR,
      timeout: 8000,
    });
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

async function commitSingleFileChange(relFile, commitMessage) {
  if (!fs.existsSync(path.join(ROOT_DIR, ".git"))) return { ok: false, error: "No git repo" };
  try {
    await execFileAsync("git", ["add", "--", relFile], { cwd: ROOT_DIR, timeout: 8000 });
    await execFileAsync("git", ["commit", "-m", commitMessage], { cwd: ROOT_DIR, timeout: 15000 });
    const { stdout } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT_DIR, timeout: 5000 });
    return { ok: true, commitHash: stdout.trim() };
  } catch (err) {
    return { ok: false, error: err.stderr || err.message };
  }
}

export async function revertCommittedChange(changeId) {
  const room = loadAgentRoom();
  const item = (room.changes || []).find((c) => c.id === changeId);
  if (!item) return { ok: false, error: "Change not found" };
  if (!item.commitHash) return { ok: false, error: "Change has no commit hash to revert" };
  if (item.status === "reverted") return { ok: false, error: "Change was already reverted" };

  try {
    await execFileAsync("git", ["revert", "--no-edit", item.commitHash], { cwd: ROOT_DIR, timeout: 15000 });
    const verify = await runVerificationSuite(item.file);
    if (!verify.ok) {
      await execFileAsync("git", ["reset", "--hard", "HEAD~1"], { cwd: ROOT_DIR, timeout: 10000 });
      return { ok: false, error: `Revert broke verification and was aborted: ${verify.summary}` };
    }
    const { stdout } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT_DIR, timeout: 5000 });
    const revertHash = stdout.trim();
    item.status = "reverted";
    item.revertedAt = new Date().toISOString();
    item.revertedByCommit = revertHash;
    saveAgentRoom(room);
    await runFullBackup(`revert-${item.commitHash}`).catch(() => {});
    postRoomMessage("reviewer", `Reverted commit ${item.commitHash} (${item.file}) -> new commit ${revertHash}. All tests pass.`, {
      type: "revert",
      file: item.file,
      commitHash: revertHash,
      testsOk: true,
    });
    broadcastEvent("status", getWarRoomSnapshot());
    return { ok: true, revertCommit: revertHash, item };
  } catch (err) {
    return { ok: false, error: err.stderr || err.message };
  }
}

export async function handleSeanChatMessage(text, triggerCycle = false) {
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, error: "Message cannot be empty" };
  const msg = postRoomMessage("sean", clean, { type: "user" });

  // Built-in quick chat controls
  if (/^\/?(pause|stop)\b/i.test(clean)) {
    setWarRoomPaused(true, clean.slice(0, 80));
    return { ok: true, message: msg, action: "paused" };
  }
  if (/^\/?resume\b/i.test(clean)) {
    setWarRoomPaused(false);
    if (triggerCycle) runAgentWarRoomCycle("sean-resume").catch(() => {});
    return { ok: true, message: msg, action: "resumed" };
  }

  const room = loadAgentRoom();
  room.directives.push({ id: msg.id, text: clean, ts: msg.ts, handled: false });
  saveAgentRoom(room);

  // Fast in-room acknowledgement from Architect/Coder (non-blocking if cycle triggered)
  const roomTail = (loadAgentRoom().messages || [])
    .slice(-5)
    .map((m) => `${m.agentName}: ${m.text.slice(0, 140)}`)
    .join("\n");
  const replyRes = await callPiAgentModel({
    model: getPlannerModel(),
    systemPrompt:
      "You are Architect in V.E.G.A.'s Raspberry Pi 5 coding War Room. Reply to Sean concisely in 1-2 sentences acknowledging what code file or improvement you and Coder will work on next. Focus strictly on the V.E.G.A. codebase (AI, voice, UI, smart-home, tests). NO fake skills or unrelated topics.",
    userPrompt: `Recent room chat:\n${roomTail}\nSean just wrote: "${clean}"`,
    maxTokens: 110,
    jsonMode: false,
    keepAlive: "2m",
    numCtx: 1024,
  });

  const ack = replyRes.ok
    ? replyRes.text
    : `Got it, Sean — queued "${clean.slice(0, 90)}" at top priority for the next Pi coding cycle.`;
  const replyMsg = postRoomMessage("architect", ack, { type: "chat" });

  if (triggerCycle || /^\/?(run|go|code|build|fix|evolve)\b/i.test(clean)) {
    runAgentWarRoomCycle("sean-directive").catch(() => {});
  }

  return { ok: true, message: msg, reply: replyMsg };
}

export function getWarRoomSnapshot() {
  const room = loadAgentRoom();
  let recentCommits = [];
  if (fs.existsSync(path.join(ROOT_DIR, ".git"))) {
    // Sync snapshot avoids blocking on network; git log via read-only is cheap in async endpoints,
    // so keep snapshot strictly synchronous & fast.
  }
  return {
    ...room,
    isRunning: Boolean(activeCyclePromise),
    agents: Object.values(AGENT_PROFILES),
    editableFiles: EDITABLE_TARGETS.map((t) => ({ file: t.file, area: t.area })),
    coderModel: getCoderModel(),
    plannerModel: getPlannerModel(),
    recentCommits,
  };
}

export async function runAgentWarRoomCycle(trigger = "auto") {
  if (activeCyclePromise) return activeCyclePromise;

  activeCyclePromise = (async () => {
    const roomCheck = loadAgentRoom();
    if (roomCheck.paused && trigger !== "manual" && trigger !== "sean-directive") {
      return { ok: false, skipped: true, reason: `Paused: ${roomCheck.pauseReason}` };
    }

    const s = store.get();
    const vh = await checkVoiceHealth(s.settings.voiceDaemonUrl || "http://127.0.0.1:4112");
    if (vh.online && vh.wakeState === "recording") {
      return { ok: false, skipped: true, reason: "Voice recording active; deferring cycle" };
    }

    const plannerModel = getPlannerModel();
    const coderModel = getCoderModel();
    const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

    try {
      setRoomPhase("scout", "scout");
      const room = loadAgentRoom();
      const nextCycle = (room.cycleCount || 0) + 1;
      const pendingDir = (room.directives || []).find((d) => !d.handled);
      const targetSpec = pendingDir
        ? EDITABLE_TARGETS.find((t) => pendingDir.text.toLowerCase().includes(path.basename(t.file, path.extname(t.file)).toLowerCase())) ||
          EDITABLE_TARGETS[nextCycle % EDITABLE_TARGETS.length]
        : EDITABLE_TARGETS[nextCycle % EDITABLE_TARGETS.length];

      const recentLogs = (s.jarvisLog || [])
        .slice(-5)
        .map((l) => `${l.role}: ${String(l.text || "").slice(0, 75)}`)
        .join(" | ");
      const sr = await searchSearxng(`node.js raspberry pi local llm ${targetSpec.area}`, searxngUrl);
      const webHints = (sr.snippets || []).slice(0, 2);

      // Step 1: Scout analyzes target area + recent logs + web hints
      const scoutMsg = pendingDir
        ? `[Cycle #${nextCycle}] Prioritizing Sean's directive ("${pendingDir.text.slice(0, 110)}") -> inspecting \`${targetSpec.file}\` (${targetSpec.area}).`
        : `[Cycle #${nextCycle}] Inspecting \`${targetSpec.file}\` (${targetSpec.area}). Web refs: ${webHints[0] ? webHints[0].slice(0, 120) : "local baseline"}. Recent V.E.G.A. activity: ${recentLogs || "idle"}.`;
      postRoomMessage("scout", scoutMsg, { type: "research", file: targetSpec.file });

      // Step 2: Architect reads actual target lines & chooses concrete micro-improvement
      setRoomPhase("architect", "architect");
      const slices = pickInspectionSlices(targetSpec.file, pendingDir?.text || targetSpec.goals[0]);
      const activeSlice = slices[0];

      const archRes = await callPiAgentModel({
        model: plannerModel,
        keepAlive: plannerModel === coderModel ? "3m" : 0, // Unload planner before coder loads on 4GB Pi
        numCtx: 1536,
        maxTokens: 220,
        jsonMode: true,
        systemPrompt:
          `You are Architect on V.E.G.A. (Node.js ESM + vanilla JS + Python Pi 5 assistant). You MUST propose ONE real, small, surgical code improvement inside the provided snippet of ${targetSpec.file}. NO SEO/marketing/Nvidia/climbing skill fluff. Return ONLY JSON: {"title":"short change title","why":"1 sentence user benefit","focusSymbol":"function or block name in snippet","instruction":"exact code edit instruction for Coder"}`,
        userPrompt:
          `Target file: ${targetSpec.file} (lines ${activeSlice.startLine}-${activeSlice.endLine})\n` +
          `Goals: ${targetSpec.goals.join("; ")}\n` +
          (pendingDir ? `Sean's Directive: ${pendingDir.text}\n` : "") +
          `Code snippet:\n\`\`\`\n${activeSlice.snippet}\n\`\`\``,
      });

      const archJson = archRes.ok ? parseJsonObjectFromText(archRes.text) : null;
      const changeTitle = archJson?.title || `Refine ${targetSpec.area}`;
      const archInstruction = archJson?.instruction || targetSpec.goals[0];
      postRoomMessage(
        "architect",
        `Proposal for \`${targetSpec.file}\`: **${changeTitle}** — ${archJson?.why || "Clean code quality & reliability improvement."}\nTask for Coder: ${archInstruction}`,
        { type: "proposal", file: targetSpec.file }
      );

      // Step 3: Coder (qwen2.5-coder:1.5b) writes an exact verbatim search/replace code patch
      setRoomPhase("coder", "coder");
      const buildCoderPrompt = (extraError = "") =>
        `Target file: ${targetSpec.file} (lines ${activeSlice.startLine}-${activeSlice.endLine})\n` +
        `Architect task: ${archInstruction}\n` +
        (pendingDir ? `Sean's request: ${pendingDir.text}\n` : "") +
        (extraError ? `PREVIOUS ATTEMPT ERROR (fix this): ${extraError}\n` : "") +
        `EXACT SOURCE CODE:\n\`\`\`\n${activeSlice.snippet}\n\`\`\`\n` +
        `Return ONLY JSON with verbatim targetExact copied character-for-character from the snippet above, and clean improved replacement code:\n` +
        `{"summary":"what changed in 1 sentence","commitMessage":"feat(agent): short description","targetExact":"exact lines copied from snippet","replacement":"improved code lines"}`;

      let patchApplied = false;
      let lastPatchErr = "";
      let patchSpec = null;
      let diffText = "";

      for (let attempt = 1; attempt <= 2; attempt++) {
        const coderRes = await callPiAgentModel({
          model: coderModel,
          keepAlive: "3m",
          numCtx: 2048,
          maxTokens: 420,
          jsonMode: true,
          systemPrompt:
            "You are Coder (Qwen 2.5 Coder) in a Pi 5 dev team. Write safe, idiomatic, bug-free ES module JS / CSS / HTML / Python matching the existing code style. NEVER invent missing variables or delete DOM element IDs. targetExact MUST match the source snippet verbatim.",
          userPrompt: buildCoderPrompt(lastPatchErr),
        });

        patchSpec = coderRes.ok ? parseJsonObjectFromText(coderRes.text) : null;
        if (!patchSpec || !patchSpec.targetExact || !patchSpec.replacement) {
          lastPatchErr = coderRes.ok ? "Coder returned invalid JSON patch format." : coderRes.error;
          postRoomMessage("coder", `[Attempt ${attempt}/2] Failed to draft structured patch (${lastPatchErr}).`, { type: "error", file: targetSpec.file });
          continue;
        }

        postRoomMessage(
          "coder",
          `[Attempt ${attempt}/2] Drafted patch for \`${targetSpec.file}\`: ${patchSpec.summary || changeTitle}. Applying to working tree for Reviewer verification...`,
          { type: "patch", file: targetSpec.file }
        );

        const applyRes = applyExactPatchToFile(targetSpec.file, patchSpec.targetExact, patchSpec.replacement);
        if (!applyRes.ok) {
          lastPatchErr = applyRes.error;
          postRoomMessage("reviewer", `Patch rejected before test run: ${applyRes.error}`, { type: "error", file: targetSpec.file });
          continue;
        }

        // Step 4: Reviewer & QA runs git diff + node --check + DOM consistency + full smoke tests
        setRoomPhase("reviewer", "reviewer");
        diffText = await getGitDiffForFile(targetSpec.file);
        if (!diffText) {
          lastPatchErr = "git diff is empty after applying replacement.";
          await revertWorkingFile(targetSpec.file);
          continue;
        }

        const verify = await runVerificationSuite(targetSpec.file);
        if (!verify.ok) {
          lastPatchErr = verify.summary;
          await revertWorkingFile(targetSpec.file);
          postRoomMessage("reviewer", `Verification FAILED & rolled back cleanly: ${verify.summary}`, {
            type: "error",
            file: targetSpec.file,
            diff: diffText,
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
      if (pendingDir) {
        finalRoom.directives = finalRoom.directives.map((d) => (d.id === pendingDir.id ? { ...d, handled: true } : d));
      }

      if (!patchApplied) {
        finalRoom.totalFailed = (finalRoom.totalFailed || 0) + 1;
        finalRoom.lastError = lastPatchErr;
        saveAgentRoom(finalRoom);
        await revertWorkingFile(targetSpec.file);
        setRoomPhase("idle", null);
        broadcastEvent("status", getWarRoomSnapshot());
        return { ok: false, cycleNumber: nextCycle, error: lastPatchErr };
      }

      // Commit real change & back up to Seagate + GitHub
      const commitMsg = String(patchSpec.commitMessage || `feat(vega): ${changeTitle}`).replace(/[^\x20-\x7E]/g, "").slice(0, 72);
      const commitRes = await commitSingleFileChange(targetSpec.file, commitMsg);
      const backupRes = await runFullBackup(`agent-cycle-${nextCycle}`).catch(() => null);

      const changeEntry = {
        id: `chg-${nextCycle}-${Date.now()}`,
        ts: new Date().toISOString(),
        cycleNumber: nextCycle,
        title: changeTitle,
        file: targetSpec.file,
        summary: patchSpec.summary || archInstruction,
        diff: diffText,
        commitHash: commitRes.commitHash || "",
        status: "applied",
        testsPassed: true,
        testSummary: "node --check + DOM bindings + ALL_SMOKE_TESTS_PASSED",
        githubOk: Boolean(backupRes?.github?.ok),
        seagateOk: Boolean(backupRes?.seagate?.ok),
      };

      finalRoom.totalApplied = (finalRoom.totalApplied || 0) + 1;
      finalRoom.lastError = "";
      finalRoom.changes.push(changeEntry);
      saveAgentRoom(finalRoom);

      postRoomMessage(
        "reviewer",
        `VERIFIED & DEPLOYED \`${targetSpec.file}\` (${commitEntryLabel(changeEntry)}): ${changeEntry.summary}`,
        {
          type: "deployed",
          file: targetSpec.file,
          diff: diffText,
          commitHash: changeEntry.commitHash,
          testsOk: true,
        }
      );

      setRoomPhase("idle", null);
      broadcastEvent("change", changeEntry);
      broadcastEvent("status", getWarRoomSnapshot());
      return { ok: true, cycleNumber: nextCycle, change: changeEntry };
    } catch (err) {
      const r = loadAgentRoom();
      r.lastError = err.message;
      saveAgentRoom(r);
      postRoomMessage("system", `Cycle error: ${err.message}`, { type: "error" });
      setRoomPhase("idle", null);
      broadcastEvent("status", getWarRoomSnapshot());
      return { ok: false, error: err.message };
    } finally {
      activeCyclePromise = null;
    }
  })();

  return activeCyclePromise;
}

function commitEntryLabel(c) {
  return c.commitHash ? `commit ${c.commitHash}` : "committed locally";
}
