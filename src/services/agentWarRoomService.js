import { execFile } from "node:child_process";
import fs from "node:fs";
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
  scout: { id: "scout", name: "Scout", role: "App Researcher", color: "#38bdf8", badge: "SCOUT" },
  architect: { id: "architect", name: "Architect", role: "Tech Lead", color: "#a78bfa", badge: "ARCHITECT" },
  coder: { id: "coder", name: "Coder", role: "Qwen 2.5 Coder", color: "#34d399", badge: "CODER" },
  reviewer: { id: "reviewer", name: "Reviewer", role: "QA & Shipping", color: "#fbbf24", badge: "QA" },
  sean: { id: "sean", name: "Sean", role: "Owner", color: "#f472b6", badge: "OWNER" },
};

const listeners = new Set();
let activeCyclePromise = null;
let activeCycleStartedAt = 0;
let liveLoopTimer = null;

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
    cycleCount: 0,
    totalApplied: 0,
    totalFailed: 0,
    lastCycleAt: 0,
    currentPhase: "brainstorming",
    activeAgent: null,
    agentWork: {
      scout: "Scanning V.E.G.A. files for ideas",
      architect: "Planning the next app upgrade",
      coder: "Ready to write & test code",
      reviewer: "Watching diffs & smoke tests",
    },
    lastError: "",
    directives: [],
    messages: [],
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

async function callPiAgentModel({ model, systemPrompt, userPrompt, maxTokens = 160, keepAlive = "5m", numCtx = 1280 }) {
  const s = store.get().settings || {};
  const ollamaUrl = (process.env.CODER_OLLAMA_URL || s.coderOllamaUrl || s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        keep_alive: keepAlive,
        options: { temperature: 0.4, num_ctx: numCtx, num_predict: maxTokens },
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
    if (!text) return { ok: false, error: "Empty response" };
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
  if (!item || !item.commitHash || item.status === "reverted") {
    return { ok: false, error: "Cannot revert this change" };
  }
  try {
    await execFileAsync("git", ["revert", "--no-edit", item.commitHash], { cwd: ROOT_DIR, timeout: 15000 });
    const verify = await runVerificationSuite();
    if (!verify.ok) {
      await execFileAsync("git", ["reset", "--hard", "HEAD~1"], { cwd: ROOT_DIR, timeout: 10000 });
      return { ok: false, error: `Revert failed tests: ${verify.summary}` };
    }
    const { stdout } = await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT_DIR, timeout: 5000 });
    const revertHash = stdout.trim();
    item.status = "reverted";
    item.revertedByCommit = revertHash;
    saveAgentRoom(room);
    await runFullBackup(`revert-${item.commitHash}`).catch(() => {});
    postRoomMessage("reviewer", `Rolled back \`${item.commitHash}\` on \`${item.file}\` cleanly (commit \`${revertHash}\`).`, {
      type: "chat",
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

// Instant non-blocking Sean chat: returns immediately so the message box NEVER hangs!
export async function handleSeanChatMessage(text) {
  const clean = String(text || "").trim();
  if (!clean) return { ok: false, error: "Message cannot be empty" };

  const msg = postRoomMessage("sean", clean, { type: "user" });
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
          "You are Architect chatting with Sean and your dev team (@Scout, @Coder, @Reviewer) in a live Slack room building V.E.G.A. Reply naturally to Sean in 1-2 casual sentences and kick off @Scout and @Coder on it right now.",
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
      const combinedDir = pendingDirs.map((d) => d.text).join(" | ").slice(0, 320);
      const dirLow = combinedDir.toLowerCase();

      // Match Sean's directive to the right UI/Voice/AI file when present
      let targetSpec = null;
      if (combinedDir) {
        if (/\b(css|style|glow|modern|5inch|5-inch|touch|display|design|look|ui)\b/.test(dirLow)) {
          targetSpec = EDITABLE_TARGETS.find((t) => t.file === (nextCycle % 2 === 0 ? "public/styles.css" : "public/app.js"));
        } else if (/\b(voice|mic|speak|assistant|always on|wake|command|ai)\b/.test(dirLow)) {
          targetSpec = EDITABLE_TARGETS.find((t) => t.file === "src/services/geminiService.js");
        } else if (/\b(light|govee)\b/.test(dirLow)) {
          targetSpec = EDITABLE_TARGETS.find((t) => t.file === "src/services/lightsService.js");
        } else if (/\b(thermostat|nest|temp)\b/.test(dirLow)) {
          targetSpec = EDITABLE_TARGETS.find((t) => t.file === "src/services/climateService.js");
        }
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

      // TURN 1: SCOUT googles best practices via SearXNG & kicks off a lively brainstorm in chat
      setAgentActivity("scout", `Googling ideas & inspecting ${targetSpec.file}`, "brainstorming");
      const webQuery = combinedDir
        ? `Raspberry Pi 5 inch touchscreen always on AI voice assistant ${targetSpec.area}`
        : `Raspberry Pi always on AI assistant ${targetSpec.area} best practices`;
      const sr = await searchSearxng(webQuery, searxngUrl);
      const webTip = (sr.snippets || []).slice(0, 2).join(" | ");

      const scoutRes = await callPiAgentModel({
        model: plannerModel,
        keepAlive: "8m",
        numCtx: 1280,
        maxTokens: 95,
        systemPrompt:
          "You are Scout in a lively dev team chat room building V.E.G.A. (Sean's Raspberry Pi 5-inch touch screen AI). Share 1 useful insight from your web search and propose a concrete improvement to the code block below in 2 casual sentences, tagging @Architect & @Coder. No JSON.",
        userPrompt:
          `Recent chat:\n${getRecentChatContext(4) || "(fresh standup)"}\n` +
          (combinedDir ? `Sean's priorities: ${combinedDir}\n` : "") +
          (webTip ? `Web search findings: ${webTip.slice(0, 220)}\n` : "") +
          `Looking at ${targetSpec.file} -> ${pickedBlock.name}:\n${pickedBlock.code}`,
      });
      const scoutText = scoutRes.ok
        ? scoutRes.text
        : `Hey @Architect @Coder, just researched ${targetSpec.area} and looked at \`${pickedBlock.name}\` in \`${targetSpec.file}\` — let's modernize this for Sean's 5-inch Pi display!`;
      postRoomMessage("scout", scoutText, { file: targetSpec.file });

      // TURN 2: ARCHITECT discusses with Scout & asks Coder
      setAgentActivity("architect", `Designing plan for ${pickedBlock.name}`, "brainstorming");
      const archRes = await callPiAgentModel({
        model: plannerModel,
        keepAlive: "5m",
        numCtx: 1280,
        maxTokens: 95,
        systemPrompt:
          "You are Architect replying to @Scout in a live dev chat. Talk casually in 2 short sentences: build on Scout's idea with a concrete improvement for this function/CSS block and ask @Coder what they think.",
        userPrompt:
          `Recent chat:\n${getRecentChatContext(4)}\n` +
          `Target: ${targetSpec.file} (${pickedBlock.name})\n${pickedBlock.code}`,
      });
      const archText = archRes.ok
        ? archRes.text
        : `Good call @Scout! Let's make \`${pickedBlock.name}\` cleaner and more resilient without changing its signature. @Coder, ready to take a pass at it?`;
      postRoomMessage("architect", archText, { file: targetSpec.file });

      // TURN 3: REVIEWER chimes in with a quick safety check before Coder edits
      setAgentActivity("reviewer", `Checking test coverage for ${targetSpec.file}`, "brainstorming");
      const revPreRes = await callPiAgentModel({
        model: plannerModel,
        keepAlive: plannerModel === coderModel ? "5m" : 0, // Free RAM right before loading 1.5B Coder
        numCtx: 1280,
        maxTokens: 75,
        systemPrompt:
          "You are Reviewer in a live dev chat. Reply in 1-2 casual sentences to @Architect and @Coder naming 1 edge case to watch out for when editing this block so smoke tests stay green.",
        userPrompt: `Recent chat:\n${getRecentChatContext(4)}\nCode (${pickedBlock.name}):\n${pickedBlock.code}`,
      });
      const revPreText = revPreRes.ok
        ? revPreRes.text
        : `Sounds solid @Architect — @Coder, just keep the exact export & return behavior intact so \`smoke.test.js\` stays green!`;
      postRoomMessage("reviewer", revPreText, { file: targetSpec.file });

      // TURN 4: CODER (qwen2.5-coder:1.5b) replies & writes real fenced code
      let patchApplied = false;
      let lastErr = "";
      let diffText = "";
      let coderSummary = `Refined ${pickedBlock.name} in ${targetSpec.file}`;

      for (let attempt = 1; attempt <= 2; attempt++) {
        setAgentActivity("coder", `Writing code for ${pickedBlock.name} in ${targetSpec.file}`, "coding");
        const coderRes = await callPiAgentModel({
          model: coderModel,
          keepAlive: "3m",
          numCtx: 2048,
          maxTokens: 480,
          systemPrompt:
            "You are Coder (Qwen 2.5 Coder) chatting with @Architect and @Reviewer. First write 1 short friendly sentence explaining your code update, then put ONLY the complete improved function or CSS block inside a single ```js or ```css fenced code block. Keep the EXACT function name, export keyword, and parameters intact.",
          userPrompt:
            `Team chat:\n${getRecentChatContext(4)}\n` +
            (combinedDir ? `Sean's priorities: "${combinedDir}"\n` : "") +
            (lastErr ? `Fix this issue from last try: ${lastErr}\n` : "") +
            `Existing block in ${targetSpec.file}:\n\`\`\`\n${pickedBlock.code}\n\`\`\``,
        });

        const { prose, code } = extractFencedCode(coderRes.text || "");
        if (prose) coderSummary = prose.split("\n")[0].slice(0, 180);

        if (!code) {
          lastErr = "Missing code block";
          continue;
        }

        postRoomMessage("coder", prose || `On it @Architect — updated \`${pickedBlock.name}\`, handing over to @Reviewer to test!`, {
          file: targetSpec.file,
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

      if (!patchApplied) {
        finalRoom.totalFailed = (finalRoom.totalFailed || 0) + 1;
        finalRoom.lastError = lastErr;
        saveAgentRoom(finalRoom);
        await revertWorkingFile(targetSpec.file);
        postRoomMessage("architect", `No worries @Coder, let's leave \`${pickedBlock.name}\` untouched for now and brainstorm a fresh upgrade next.`, {
          file: targetSpec.file,
        });
        setAgentActivity(null, "", "idle");
        broadcastEvent("status", getWarRoomSnapshot());
        return { ok: false, cycleNumber: nextCycle, error: lastErr };
      }

      const revShip = await callPiAgentModel({
        model: coderModel,
        keepAlive: 0, // Free RAM back for fast 0.8b brainstorming next round
        numCtx: 1536,
        maxTokens: 85,
        systemPrompt:
          "You are Reviewer in Slack. Syntax checks and smoke tests just PASSED on this diff! Write 1-2 upbeat natural sentences to @Coder & @Sean summarizing the improvement.",
        userPrompt: `File: ${targetSpec.file}\nDiff:\n${diffText.slice(0, 1000)}`,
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

      postRoomMessage(
        "reviewer",
        `${revShip.ok ? revShip.text : `Clean diff @Coder — all tests passed on \`${targetSpec.file}\`!`}\nShipped commit \`${changeEntry.commitHash || "local"}\`.`,
        {
          type: "deployed",
          file: targetSpec.file,
          diff: diffText,
          commitHash: changeEntry.commitHash,
          testsOk: true,
        }
      );

      setAgentActivity("scout", "Picking the next app upgrade to brainstorm", "idle");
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
    liveLoopTimer = setTimeout(runNext, 3000);
    liveLoopTimer.unref?.();
  };
  liveLoopTimer = setTimeout(runNext, 2500);
  liveLoopTimer.unref?.();
}
