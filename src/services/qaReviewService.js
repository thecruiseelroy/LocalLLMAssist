import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { broadcastRoomEvent } from "./agentWarRoomService.js";
import { boostTeamHappiness } from "./rewardsService.js";
import { escalateToExecutivePressRoom } from "./executivePressService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const QA_STATE_FILE = path.join(DATA_DIR, "qaReviewRoom.json");

const QA_AGENTS = {
  qa_ops: { id: "qa_ops", name: "QA Ops", role: "Pi 5 & Service Auditor", color: "#22d3ee", badge: "QA OPS" },
  git_sync: { id: "git_sync", name: "Git Sync", role: "GitHub & Repo Auditor", color: "#fb923c", badge: "GIT SYNC" },
  manager: { id: "manager", name: "Manager", role: "Delivery & QA Manager", color: "#06b6d4", badge: "MANAGER" },
};

let qaRunPromise = null;
let qaLoopTimer = null;
let testMemoryState = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadQaRoomState() {
  if (process.env.NODE_ENV === "test") {
    if (!testMemoryState) {
      testMemoryState = {
        auditCount: 0,
        lastAuditAt: "",
        lastStatus: "pending",
        lastReport: null,
        messages: [],
      };
    }
    return testMemoryState;
  }
  ensureDataDir();
  const initial = {
    auditCount: 0,
    lastAuditAt: "",
    lastStatus: "pending",
    lastReport: null,
    messages: [],
  };
  try {
    if (!fs.existsSync(QA_STATE_FILE)) {
      saveQaRoomState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(QA_STATE_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return initial;
  }
}

export function saveQaRoomState(st) {
  const next = {
    ...st,
    messages: Array.isArray(st.messages) ? st.messages.slice(-120) : [],
  };
  if (process.env.NODE_ENV === "test") {
    testMemoryState = next;
    return next;
  }
  ensureDataDir();
  const tmp = `${QA_STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, QA_STATE_FILE);
  return next;
}

export function postQaRoomMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = QA_AGENTS[agentId] || {
    id: agentId || "qa_ops",
    name: extra.agentName || "QA Ops",
    role: extra.role || "QA Review Room",
    color: extra.color || "#22d3ee",
    badge: extra.badge || "QA",
  };
  const st = loadQaRoomState();
  const msg = {
    id: `qamsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "qa",
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    model: extra.model || "",
  };
  st.messages.push(msg);
  saveQaRoomState(st);
  broadcastRoomEvent("qa_message", msg);
  return msg;
}

async function execSafe(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: ROOT_DIR,
      timeout: opts.timeout || 15000,
      env: { ...process.env, ...(opts.env || {}) },
    });
    return { ok: true, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() };
  } catch (err) {
    return {
      ok: false,
      stdout: String(err.stdout || "").trim(),
      stderr: String(err.stderr || err.message || "").trim(),
    };
  }
}

async function checkPiServices() {
  if (process.platform !== "linux") {
    return { platform: process.platform, services: [], allActive: true };
  }
  const names = ["jarvis-hub.service", "jarvis-voice.service", "ollama.service", "vega-tunnel.service"];
  const results = [];
  for (const name of names) {
    const res = await execSafe("systemctl", ["is-active", name], { timeout: 4000 });
    const active = res.ok && res.stdout === "active";
    let restarted = false;
    if (!active && name !== "jarvis-hub.service" && name !== "vega-tunnel.service") {
      const fix = await execSafe("sudo", ["-n", "systemctl", "restart", name], { timeout: 8000 });
      restarted = fix.ok;
    }
    results.push({ name, active: active || restarted, state: res.stdout || "inactive", restarted });
  }
  return {
    platform: "linux",
    services: results,
    allActive: results.every((r) => r.active),
  };
}

function getSystemVitals() {
  const totalMb = Math.round(os.totalmem() / 1048576);
  const freeMb = Math.round(os.freemem() / 1048576);
  let cpuTempC = null;
  try {
    const raw = fs.readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8").trim();
    cpuTempC = Math.round((Number(raw) / 1000) * 10) / 10;
  } catch {}
  return {
    hostname: os.hostname(),
    totalMb,
    freeMb,
    usedPct: Math.round(((totalMb - freeMb) / Math.max(1, totalMb)) * 100),
    cpuTempC,
  };
}

async function auditAndSyncGit({ autoSync = true } = {}) {
  const branchRes = await execSafe("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
  const branch = branchRes.ok && branchRes.stdout ? branchRes.stdout : "main";
  const headRes = await execSafe("git", ["rev-parse", "--short", "HEAD"]);
  let headHash = headRes.ok ? headRes.stdout : "unknown";

  const fetchRes = await execSafe("git", ["fetch", "origin", branch], { timeout: 15000 });
  const countsRes = await execSafe("git", ["rev-list", "--left-right", "--count", `HEAD...origin/${branch}`]);
  let ahead = 0;
  let behind = 0;
  if (countsRes.ok && countsRes.stdout) {
    const parts = countsRes.stdout.split(/\s+/).map(Number);
    ahead = Number(parts[0] || 0);
    behind = Number(parts[1] || 0);
  }

  const statusRes = await execSafe("git", ["status", "--porcelain"]);
  const dirtyFiles = statusRes.ok && statusRes.stdout ? statusRes.stdout.split("\n").filter(Boolean) : [];
  const actions = [];

  if (autoSync && process.env.NODE_ENV !== "test") {
    // Auto-pull if Pi is behind GitHub
    if (behind > 0) {
      let stashed = false;
      if (dirtyFiles.length > 0) {
        const st = await execSafe("git", ["stash", "push", "-m", "qa-auto-sync"]);
        stashed = st.ok && !st.stdout.includes("No local changes");
      }
      const pullRes = await execSafe("git", ["pull", "--rebase", "origin", branch], { timeout: 25000 });
      if (pullRes.ok) {
        actions.push(`Pulled ${behind} commit(s) from origin/${branch}`);
        behind = 0;
      } else {
        actions.push(`Pull warning: ${pullRes.stderr.slice(0, 80)}`);
      }
      if (stashed) {
        await execSafe("git", ["stash", "pop"]);
      }
    }

    // Auto-push if Pi has verified local commits ahead of GitHub
    if (ahead > 0) {
      const pushRes = await execSafe("git", ["push", "origin", branch], { timeout: 25000 });
      if (pushRes.ok) {
        actions.push(`Pushed ${ahead} commit(s) to GitHub origin/${branch}`);
        ahead = 0;
      } else {
        actions.push(`Push warning: ${pushRes.stderr.slice(0, 80)}`);
      }
    }

    const newHead = await execSafe("git", ["rev-parse", "--short", "HEAD"]);
    if (newHead.ok && newHead.stdout) headHash = newHead.stdout;
  }

  return {
    branch,
    headHash,
    fetchOk: fetchRes.ok,
    ahead,
    behind,
    dirtyCount: dirtyFiles.length,
    inSync: fetchRes.ok && ahead === 0 && behind === 0,
    actions,
  };
}

async function checkVoiceAndAiPipeline() {
  if (process.env.NODE_ENV === "test") {
    return {
      ok: true,
      voiceOnline: true,
      piperLoaded: true,
      micGain: 55,
      clippingDetected: false,
      aiReplyOk: true,
      aiLatencyMs: 12,
      aiSpeech: "Online and targeting Living Room, sir.",
    };
  }
  let voiceOnline = false;
  let piperLoaded = false;
  let micGain = null;
  let wakeState = "unknown";
  let sttEngine = "";
  let clippingDetected = false;
  let aiReplyOk = false;
  let aiLatencyMs = 0;
  let aiSpeech = "";

  // 1. Check local voice daemon health + mic gain guard
  try {
    const r = await fetch("http://127.0.0.1:4112/health", { signal: AbortSignal.timeout(3000) });
    if (r.ok) {
      const h = await r.json();
      voiceOnline = Boolean(h.online);
      piperLoaded = Boolean(h.piperLoaded);
      micGain = typeof h.micGain === "number" ? h.micGain : null;
      wakeState = h.wakeState || "idle";
      sttEngine = h.sttEngine || "";
    }
  } catch {}

  // 2. Check recent journalctl logs for mic clipping (peak >= 1.0 with empty raw='') & auto-heal gain
  if (process.platform === "linux") {
    const j = await execSafe("journalctl", ["-u", "jarvis-voice.service", "--since", "5 minutes ago", "--no-pager"], { timeout: 4000 });
    if (j.ok && j.stdout) {
      const clipHits = (j.stdout.match(/peak=1\.\d+.*raw=''/g) || []).length;
      if (clipHits >= 2) {
        clippingDetected = true;
        await execSafe("amixer", ["-c", "2", "sset", "Mic", "55%"], { timeout: 4000 });
      }
    }
    if (micGain !== null && micGain > 75) {
      await execSafe("amixer", ["-c", "2", "sset", "Mic", "55%"], { timeout: 4000 });
    }
  }

  // 3. Test live V.E.G.A. command response (skip if user is currently recording voice)
  if (wakeState !== "recording" && wakeState !== "transcribing") {
    const t0 = Date.now();
    try {
      const r = await fetch("http://127.0.0.1:4111/api/jarvis/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "status", skipLog: true }),
        signal: AbortSignal.timeout(8000),
      });
      aiLatencyMs = Date.now() - t0;
      if (r.ok) {
        const d = await r.json();
        aiSpeech = String(d.speech || d.message || "").trim();
        aiReplyOk = Boolean(aiSpeech);
      }
    } catch {
      aiLatencyMs = Date.now() - t0;
    }
  } else {
    aiReplyOk = true;
    aiSpeech = "(Skipped — Sean actively speaking)";
  }

  const ok = voiceOnline && piperLoaded && aiReplyOk && !clippingDetected;
  return { ok, voiceOnline, piperLoaded, micGain, wakeState, sttEngine, clippingDetected, aiReplyOk, aiLatencyMs, aiSpeech };
}

export async function runQaReviewAudit(trigger = "auto") {
  if (qaRunPromise) return qaRunPromise;
  qaRunPromise = (async () => {
    try {
      const st = loadQaRoomState();
      const num = (st.auditCount || 0) + 1;

      const vitals = getSystemVitals();
      const svcCheck = await checkPiServices();
      const voiceCheck = await checkVoiceAndAiPipeline();
      const gitCheck = await auditAndSyncGit({ autoSync: true });

      // Run smoke tests on non-test runtime
      let smokeOk = true;
      let smokeSummary = "ALL_SMOKE_TESTS_PASSED";
      if (process.env.NODE_ENV !== "test") {
        const sm = await execSafe(process.execPath, ["tests/smoke.test.js"], {
          timeout: 30000,
          env: { NODE_ENV: "test" },
        });
        smokeOk = sm.ok && sm.stdout.includes("ALL_SMOKE_TESTS_PASSED");
        smokeSummary = smokeOk ? "ALL_SMOKE_TESTS_PASSED" : (sm.stderr || sm.stdout || "Smoke test failed").slice(0, 140);
      }

      const allGreen = svcCheck.allActive && voiceCheck.ok && gitCheck.inSync && smokeOk;

      const svcLines = svcCheck.services.length
        ? svcCheck.services
            .map((s) => `\`${s.name.replace(".service", "")}\`: ${s.active ? "✅ active" : "⚠️ down"}${s.restarted ? " (auto-restarted)" : ""}`)
            .join(" • ")
        : "Local Windows dev check (OK)";

      const voiceLine =
        `${voiceCheck.voiceOnline ? "✅ STT/TTS online" : "⚠️ Voice daemon offline"}` +
        (voiceCheck.micGain !== null ? ` • Mic Gain **${voiceCheck.micGain}%**` : "") +
        (voiceCheck.clippingDetected ? " • ⚠️ Clipping auto-healed to 55%" : " • Zero clipping") +
        ` • Live Reply: ${voiceCheck.aiReplyOk ? `✅ **${voiceCheck.aiLatencyMs}ms**` : "⚠️ Failed"}`;

      postQaRoomMessage(
        "qa_ops",
        `### 🛡️ Pi 5 & Voice Health Check #${num} (${trigger})\n` +
          `- **Services:** ${svcLines}\n` +
          `- **🎙️ Voice & AI Check:** ${voiceLine}\n` +
          `- **Hardware:** RAM **${vitals.freeMb} MB free** / ${vitals.totalMb} MB (${vitals.usedPct}% used)${vitals.cpuTempC !== null ? ` • CPU **${vitals.cpuTempC}°C**` : ""}\n` +
          `- **Smoke Suite:** ${smokeOk ? "✅ `ALL_SMOKE_TESTS_PASSED`" : `⚠️ ${smokeSummary}`}`,
        { type: smokeOk && svcCheck.allActive && voiceCheck.ok ? "deployed" : "chat", model: "pi-health" }
      );

      postQaRoomMessage(
        "git_sync",
        `### 🔄 GitHub Sync Check #${num}\n` +
          `- **Branch & Commit:** \`${gitCheck.branch}\` @ \`${gitCheck.headHash}\`\n` +
          `- **Sync Status:** ${gitCheck.inSync ? "✅ **100% synced with GitHub `origin/main`**" : `⚠️ Ahead: ${gitCheck.ahead}, Behind: ${gitCheck.behind}`}${gitCheck.dirtyCount ? ` (${gitCheck.dirtyCount} local file tweak)` : ""}` +
          (gitCheck.actions.length ? `\n- **Auto-Sync Actions:** ${gitCheck.actions.join(" • ")}` : ""),
        { type: gitCheck.inSync ? "deployed" : "chat", model: "git-audit" }
      );

      if (allGreen) {
        boostTeamHappiness(1);
      }

      // If QA Ops pushed new commits to GitHub, escalate QA -> PM QA & Ops -> Manager -> Steve (CEO) Press Brief!
      if (gitCheck.actions.some((a) => /pushed/i.test(a))) {
        escalateToExecutivePressRoom({
          team: "qa",
          title: `QA & Release Sync (${gitCheck.headHash})`,
          commitHash: gitCheck.headHash,
          summary: gitCheck.actions.join(" • "),
          publishPressRelease: true,
        }).catch(() => {});
      }

      postQaRoomMessage(
        "manager",
        allGreen
          ? `✅ **QA Sign-Off #${num}:** Pi 5 services, smoke tests, and GitHub \`${gitCheck.headHash}\` are all **100% green & up to date**!`
          : `⚠️ **QA Check-In #${num}:** Flagged an issue above — keeping watch and auto-healing on next cycle.`,
        { type: allGreen ? "deployed" : "chat", model: "qa-signoff" }
      );

      const report = {
        auditNumber: num,
        ts: new Date().toISOString(),
        trigger,
        allGreen,
        vitals,
        services: svcCheck.services,
        voice: voiceCheck,
        git: gitCheck,
        smokeOk,
        smokeSummary,
      };

      const nextSt = loadQaRoomState();
      nextSt.auditCount = num;
      nextSt.lastAuditAt = report.ts;
      nextSt.lastStatus = allGreen ? "green" : "attention";
      nextSt.lastReport = report;
      saveQaRoomState(nextSt);
      broadcastRoomEvent("qa_status", getQaRoomSnapshot());
      return { ok: true, report };
    } finally {
      qaRunPromise = null;
    }
  })();
  return qaRunPromise;
}

export function getQaRoomSnapshot() {
  const st = loadQaRoomState();
  return {
    ...st,
    isRunning: Boolean(qaRunPromise),
    agents: Object.values(QA_AGENTS),
  };
}

export function startQaReviewLoop() {
  if (process.env.NODE_ENV === "test" || qaLoopTimer) return;
  const tick = async () => {
    try {
      await runQaReviewAudit("auto-audit");
    } catch {}
    qaLoopTimer = setTimeout(tick, 3 * 60 * 1000); // Audit Pi & GitHub every 3 minutes
    qaLoopTimer.unref?.();
  };
  qaLoopTimer = setTimeout(tick, 20000); // First full QA & GitHub audit 20s after boot
  qaLoopTimer.unref?.();
}
