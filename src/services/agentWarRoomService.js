import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { runFullBackup } from "./backupService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const ROOM_FILE = path.join(DATA_DIR, "agentRoom.json");

// Protected files cannot be modified by autonomous agents.
export const EDITABLE_TARGETS = [
  {
    file: "src/services/geminiService.js",
    area: "AI Routing, Prompts & Search Grounding",
    goals: [
      "Make spoken replies cleaner and faster for voice output (strip markdown symbols or redundant phrasing)",
      "Improve web search query cleanup or error fallback resilience",
    ],
  },
  {
    file: "src/services/factCacheService.js",
    area: "Instant Memory & Fact Cache",
    goals: [
      "Improve question normalization and cache edge-case handling so repeat questions answer instantly",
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
    area: "Nest Thermostat Routines",
    goals: [
      "Improve temperature clamping, routine summaries, or status error handling",
    ],
  },
  {
    file: "public/app.js",
    area: "Touchscreen UI & Talking-Head UX",
    goals: [
      "Polish V.E.G.A. UI responsiveness, voice state feedback, or clean error messages",
    ],
  },
  {
    file: "public/styles.css",
    area: "Dark HUD Styling & Face Animations",
    goals: [
      "Improve visual glow polish, button readability, or talking-head smoothness on 800x480 screen",
    ],
  },
];

export const AGENT_PROFILES = {
  scout: { id: "scout", name: "Scout", role: "Researcher", color: "#38bdf8", badge: "SCOUT" },
  architect: { id: "architect", name: "Architect", role: "Tech Lead", color: "#a78bfa", badge: "ARCHITECT" },
  coder: { id: "coder", name: "Coder", role: "Qwen 2.5 Coder (1.5B)", color: "#34d399", badge: "CODER" },
  reviewer: { id: "reviewer", name: "Reviewer", role: "QA & Git", color: "#fbbf24", badge: "QA" },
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
    nextCycleAt: 0,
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
            text: "War Room live on Raspberry Pi 5. Your AI team discusses improvements here, writes real code patches, tests them automatically, and commits verified upgrades.",
          },
        ],
      };
      saveAgentRoom(seeded);
      return seeded;
    }
    return { ...initial, ...JSON.parse(fs.readFileSync(ROOM_FILE, "utf8")) };
  } catch {
    return initial;
  }
}

export function saveAgentRoom(room) {
  ensureDataDir();
  const next = { ...room };
  if (Array.isArray(next.messages) && next.messages.length > 140) {
    next.messages = next.messages.slice(-140);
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
  postRoomMessage("system", paused ? `Paused agent loop (${room.pauseReason}).` : "Resumed automated agent loop.");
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

async function callPiAgentModel({ model, systemPrompt, userPrompt, maxTokens = 320, keepAlive = "3m", numCtx = 1536 }) {
  const s = store.get().settings || {};
  const ollamaUrl = (process.env.CODER_OLLAMA_URL || s.coderOllamaUrl || s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const body = {
    model,
    stream: false,
    think: false,
    keep_alive: keepAlive,
    options: {
      temperature: 0.25,
      num_ctx: numCtx,
      num_predict: maxTokens,
    },
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };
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
    if (!text) return { ok: false, error: "Empty model response" };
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

// Extracts clean, small functions or CSS rule blocks (6-42 lines) so a 1.5B model can rewrite them reliably.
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
    const line = lines[i];
    const m = line.match(startRe);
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
  if (!isEditableFileAllowed(relFile)) {
    return { ok: false, error: `File "${relFile}" is not editable.` };
  }
  const abs = path.resolve(ROOT_DIR, relFile);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) {
    return { ok: false, error: `File not found: ${relFile}` };
  }
  const raw = fs.readFileSync(abs, "utf8");
  const hadCrlf = raw.includes("\r\n");
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const currentSlice = lines.slice(startLine - 1, endLine).join("\n");
  if (currentSlice !== oldBlock) {
    return { ok: false, error: "Target block shifted while editing." };
  }
  const nextClean = String(newBlock || "").replace(/\r\n/g, "\n").trimEnd();
  if (!nextClean || nextClean === oldBlock) {
    return { ok: false, error: "Generated code is empty or identical to existing code." };
  }
  const newLines = nextClean.split("\n");
  if (Math.abs(newLines.length - (endLine - startLine + 1)) > 30) {
    return { ok: false, error: "Change too large for single surgical edit." };
  }
  const merged = [
    ...lines.slice(0, startLine - 1),
    ...newLines,
    ...lines.slice(endLine),
  ].join("\n");
  fs.writeFileSync(abs, hadCrlf ? merged.replace(/\n/g, "\r\n") : merged, "utf8");
  return { ok: true };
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
  if (targetNorm.trim().length < 18 || !replaceNorm.trim() || targetNorm === replaceNorm) {
    return { ok: false, error: "Invalid exact patch payload" };
  }
  const raw = fs.readFileSync(abs, "utf8");
  const hadCrlf = raw.includes("\r\n");
  const norm = raw.replace(/\r\n/g, "\n");
  const idx = norm.indexOf(targetNorm);
  if (idx === -1 || norm.indexOf(targetNorm, idx + 1) !== -1) {
    return { ok: false, error: "targetExact not uniquely matched" };
  }
  const next = norm.slice(0, idx) + replaceNorm + norm.slice(idx + targetNorm.length);
  fs.writeFileSync(abs, hadCrlf ? next.replace(/\n/g, "\r\n") : next, "utf8");
  return { ok: true };
}

async function runVerificationSuite() {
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
      details.push(`Syntax error in ${rel}: ${(err.stderr || err.message).slice(0, 180)}`);
    }
  }

  const domCheck = checkUiDomBindings();
  if (!domCheck.ok) {
    ok = false;
    details.push(`Missing UI DOM IDs: ${domCheck.missing.join(", ")}`);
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
    details.push(`smoke.test.js failed: ${(err.stderr || err.stdout || err.message).slice(0, 220)}`);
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
    const verify = await runVerificationSuite();
    if (!verify.ok) {
      await execFileAsync("git", ["reset", "--hard", "HEAD~1"], { cwd: ROOT_DIR, timeout: 10000 });
      return { ok: false, error: `Revert broke verification: ${verify.summary}` };
    }
    const { stdout } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT_DIR, timeout: 5000 });
    const revertHash = stdout.trim();
    item.status = "reverted";
    item.revertedAt = new Date().toISOString();
    item.revertedByCommit = revertHash;
    saveAgentRoom(room);
    await runFullBackup(`revert-${item.commitHash}`).catch(() => {});
    postRoomMessage("reviewer", `Reverted \`${item.commitHash}\` on \`${item.file}\` (new commit \`${revertHash}\`). Tests are green.`, {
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

  const replyRes = await callPiAgentModel({
    model: getPlannerModel(),
    systemPrompt:
      "You are Architect talking naturally to Sean in a dev team chat room on his Raspberry Pi 5. Reply warmly in 1-2 short sentences about what file you and @Coder will improve next. Never mention JSON, prompts, or unrelated topics.",
    userPrompt: `Sean said: "${clean}"`,
    maxTokens: 90,
    keepAlive: "2m",
    numCtx: 1024,
  });

  const ack = replyRes.ok
    ? replyRes.text
    : `On it, Sean — @Scout and @Coder, let's tackle "${clean.slice(0, 90)}" right now.`;
  const replyMsg = postRoomMessage("architect", ack, { type: "chat" });

  if (triggerCycle || /^\/?(run|go|code|build|fix|evolve)\b/i.test(clean)) {
    runAgentWarRoomCycle("sean-directive").catch(() => {});
  }

  return { ok: true, message: msg, reply: replyMsg };
}

export function getWarRoomSnapshot() {
  const room = loadAgentRoom();
  return {
    ...room,
    isRunning: Boolean(activeCyclePromise),
    authRequired: process.env.AGENT_REQUIRE_AUTH === "true",
    agents: Object.values(AGENT_PROFILES),
    editableFiles: EDITABLE_TARGETS.map((t) => ({ file: t.file, area: t.area })),
    coderModel: getCoderModel(),
    plannerModel: getPlannerModel(),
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
      return { ok: false, skipped: true, reason: "Voice recording active" };
    }

    const plannerModel = getPlannerModel();
    const coderModel = getCoderModel();
    const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

    try {
      const room = loadAgentRoom();
      const nextCycle = (room.cycleCount || 0) + 1;
      const pendingDir = (room.directives || []).find((d) => !d.handled);

      // Pick target file + small clean function/CSS block
      let targetSpec = pendingDir
        ? EDITABLE_TARGETS.find((t) =>
            pendingDir.text.toLowerCase().includes(path.basename(t.file, path.extname(t.file)).toLowerCase())
          ) || EDITABLE_TARGETS[nextCycle % EDITABLE_TARGETS.length]
        : EDITABLE_TARGETS[nextCycle % EDITABLE_TARGETS.length];

      let blocks = extractEditableBlocks(targetSpec.file);
      if (!blocks.length) {
        targetSpec = EDITABLE_TARGETS[0];
        blocks = extractEditableBlocks(targetSpec.file);
      }
      const pickedBlock = blocks[nextCycle % blocks.length];

      // 1. SCOUT speaks naturally in chat
      setRoomPhase("scout", "scout");
      const sr = await searchSearxng(`clean ${targetSpec.area} node.js best practice`, searxngUrl);
      const webTip = (sr.snippets || [])[0] || "";

      const scoutRes = await callPiAgentModel({
        model: plannerModel,
        keepAlive: "2m",
        numCtx: 1536,
        maxTokens: 110,
        systemPrompt:
          "You are Scout, a helpful dev teammate in a casual Slack chat room working on V.E.G.A. (Sean's Raspberry Pi smart home AI). Speak in plain English (2 short sentences max). Point out one real UX or reliability thing we can polish in the snippet shown, tagging @Architect. NEVER output JSON or raw timestamps.",
        userPrompt:
          `File: ${targetSpec.file}, Function/Block: ${pickedBlock.name}\n` +
          (pendingDir ? `Sean asked for: ${pendingDir.text}\n` : "") +
          (webTip ? `Web note: ${webTip.slice(0, 120)}\n` : "") +
          `Code:\n${pickedBlock.code}`,
      });
      const scoutChat = scoutRes.ok
        ? scoutRes.text
        : `Hey @Architect, looking at \`${pickedBlock.name}\` in \`${targetSpec.file}\` — we can tighten edge-case handling and make this cleaner for V.E.G.A.`;
      postRoomMessage("scout", scoutChat, { type: "chat", file: targetSpec.file });

      // 2. ARCHITECT replies to Scout & gives Coder a clear goal
      setRoomPhase("architect", "architect");
      const archRes = await callPiAgentModel({
        model: plannerModel,
        keepAlive: plannerModel === coderModel ? "3m" : 0, // Free RAM before loading 1.5B Coder
        numCtx: 1536,
        maxTokens: 110,
        systemPrompt:
          "You are Architect replying to @Scout in Slack. Keep it to 2 short natural sentences: agree on one concrete code improvement inside the given block (keep the exact function name & signature intact!) and ask @Coder to implement it. NEVER output JSON or fake ideas.",
        userPrompt:
          `Scout said: "${scoutChat}"\n` +
          (pendingDir ? `Sean directive: "${pendingDir.text}"\n` : "") +
          `Target block (${pickedBlock.name} in ${targetSpec.file}):\n${pickedBlock.code}`,
      });
      const archChat = archRes.ok
        ? archRes.text
        : `@Scout agreed. @Coder, let's refine \`${pickedBlock.name}\` in \`${targetSpec.file}\` while keeping its signature and exports identical.`;
      postRoomMessage("architect", archChat, { type: "chat", file: targetSpec.file });

      // 3. CODER (qwen2.5-coder:1.5b) writes human reply + clean fenced block replacement
      let patchApplied = false;
      let lastErr = "";
      let diffText = "";
      let coderSummary = `Improved ${pickedBlock.name} in ${targetSpec.file}`;

      for (let attempt = 1; attempt <= 2; attempt++) {
        setRoomPhase("coder", "coder");
        const coderRes = await callPiAgentModel({
          model: coderModel,
          keepAlive: "3m",
          numCtx: 2048,
          maxTokens: 520,
          systemPrompt:
            "You are Coder (Qwen 2.5 Coder) chatting with Architect and Reviewer in Slack. First write 1 short friendly sentence explaining your edit to @Architect, then put ONLY the complete updated version of that exact function/CSS block inside a single ```js or ```css fenced code block. Keep the EXACT function name, export keyword, and parameters intact. Do NOT invent unknown imports or delete DOM IDs.",
          userPrompt:
            `File: ${targetSpec.file}\nArchitect asked: "${archChat}"\n` +
            (pendingDir ? `Sean asked: "${pendingDir.text}"\n` : "") +
            (lastErr ? `Reviewer caught an error in your last try (${lastErr}). Please fix it.\n` : "") +
            `Existing block (lines ${pickedBlock.startLine}-${pickedBlock.endLine}):\n\`\`\`\n${pickedBlock.code}\n\`\`\``,
        });

        const { prose, code } = extractFencedCode(coderRes.text || "");
        if (prose) coderSummary = prose.split("\n")[0].slice(0, 180);

        if (!code) {
          lastErr = "Missing fenced code block in Coder response";
          postRoomMessage("coder", `Wait — let me rewrite \`${pickedBlock.name}\` cleanly in a code block...`, {
            type: "chat",
            file: targetSpec.file,
          });
          continue;
        }

        postRoomMessage(
          "coder",
          `${prose || `Updated \`${pickedBlock.name}\` cleanly.`}\n\nSending to @Reviewer to run tests.`,
          { type: "chat", file: targetSpec.file }
        );

        const applyRes = applyLineBlockReplacement(
          targetSpec.file,
          pickedBlock.startLine,
          pickedBlock.endLine,
          pickedBlock.code,
          code
        );

        if (!applyRes.ok) {
          lastErr = applyRes.error;
          postRoomMessage("reviewer", `@Coder skipping that one — ${applyRes.error}`, {
            type: "chat",
            file: targetSpec.file,
          });
          continue;
        }

        setRoomPhase("reviewer", "reviewer");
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
          postRoomMessage(
            "reviewer",
            `@Coder checks failed on \`${pickedBlock.name}\`, rolled it back cleanly (${verify.summary}). Can you fix that?`,
            { type: "error", file: targetSpec.file, testsOk: false }
          );
          continue;
        }

        patchApplied = true;
        break;
      }

      const finalRoom = loadAgentRoom();
      finalRoom.cycleCount = nextCycle;
      finalRoom.lastCycleAt = Date.now();
      finalRoom.nextCycleAt = Date.now() + (Number(process.env.WAR_ROOM_INTERVAL_MS) || 3 * 60 * 1000);
      if (pendingDir) {
        finalRoom.directives = finalRoom.directives.map((d) => (d.id === pendingDir.id ? { ...d, handled: true } : d));
      }

      if (!patchApplied) {
        finalRoom.totalFailed = (finalRoom.totalFailed || 0) + 1;
        finalRoom.lastError = lastErr;
        saveAgentRoom(finalRoom);
        await revertWorkingFile(targetSpec.file);
        postRoomMessage("reviewer", `No clean deploy this round on \`${pickedBlock.name}\` — kept codebase untouched & tests passing. Moving to the next target next round.`, {
          type: "status",
          file: targetSpec.file,
        });
        setRoomPhase("idle", null);
        broadcastEvent("status", getWarRoomSnapshot());
        return { ok: false, cycleNumber: nextCycle, error: lastErr };
      }

      // Let Reviewer give a concise human signoff on the real diff
      const revRes = await callPiAgentModel({
        model: coderModel,
        keepAlive: "2m",
        numCtx: 1536,
        maxTokens: 90,
        systemPrompt:
          "You are Reviewer in Slack. All syntax checks and smoke tests just PASSED on this git diff! Write 1-2 short natural sentences congratulating @Coder and summarizing what the diff improved.",
        userPrompt: `File: ${targetSpec.file}\nDiff:\n${diffText.slice(0, 1200)}`,
      });

      const commitMsg = `feat(agent): refine ${pickedBlock.name} in ${path.basename(targetSpec.file)}`.slice(0, 72);
      const commitRes = await commitSingleFileChange(targetSpec.file, commitMsg);
      const backupRes = await runFullBackup(`agent-cycle-${nextCycle}`).catch(() => null);

      const changeEntry = {
        id: `chg-${nextCycle}-${Date.now()}`,
        ts: new Date().toISOString(),
        cycleNumber: nextCycle,
        title: `Refined ${pickedBlock.name}`,
        file: targetSpec.file,
        summary: coderSummary,
        diff: diffText,
        commitHash: commitRes.commitHash || "",
        status: "applied",
        testsPassed: true,
        testSummary: "ALL_SMOKE_TESTS_PASSED",
        githubOk: Boolean(backupRes?.github?.ok),
        seagateOk: Boolean(backupRes?.seagate?.ok),
      };

      finalRoom.totalApplied = (finalRoom.totalApplied || 0) + 1;
      finalRoom.lastError = "";
      finalRoom.changes.push(changeEntry);
      saveAgentRoom(finalRoom);

      const revSay = revRes.ok
        ? revRes.text
        : `Nice work @Coder — diff in \`${targetSpec.file}\` passed all syntax + smoke tests!`;
      postRoomMessage(
        "reviewer",
        `${revSay}\n\nDeployed commit \`${changeEntry.commitHash || "local"}\` (ALL_SMOKE_TESTS_PASSED).`,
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
      postRoomMessage("system", `Cycle paused cleanly after error: ${err.message}`, { type: "error" });
      setRoomPhase("idle", null);
      broadcastEvent("status", getWarRoomSnapshot());
      return { ok: false, error: err.message };
    } finally {
      activeCyclePromise = null;
    }
  })();

  return activeCyclePromise;
}
