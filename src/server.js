import "dotenv/config";
import { execFile } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { WebSocketServer } from "ws";

import { store } from "./store.js";
import { tvService } from "./services/tvController.js";
import { controlLights, scanLanLights, LIGHTING_MODES } from "./services/lightsService.js";
import { controlThermostat, refreshThermostat } from "./services/climateService.js";
import { connectSteam, submitSteamPin, steamHealth } from "./services/steamService.js";
import { runJarvisCommand, generatePrimeCurator, prewarmOllama, checkOllamaHealth, checkVoiceHealth, checkSearxngHealth } from "./services/geminiService.js";
import { getSystemDevices, setAudioSink, setAudioVolume, scanBluetoothDevices, runBluetoothAction } from "./services/systemDevices.js";
import { loadEvolverState, setEvolverPaused, getScheduleMode, getEdmontonHour, runEvolutionCycle, advancePlanBrainstorm, listAllPlans, runNightlyQaCycle, pollAndProcessApprovals, executeApprovedPlan, startEvolverLoops } from "./services/evolverService.js";
import { APPS_SCRIPT_BRIDGE, renderPlansDashboardHtml } from "./services/plansWebView.js";
import { runFullBackup } from "./services/backupService.js";
import { loadUserProfile, loadLearnedSkills } from "./services/profileService.js";
import { searchYouTubeVideos, getCuratedVideosForSean } from "./services/youtubeService.js";
import { loadWeeklyResearch, runDaily6AmResearch, compileFridayUpdate, sendMondayNewsletter } from "./services/newsletterService.js";
import { runGameAgentNightlyStep } from "./services/gameAgentService.js";
import {
  getAuthenticatedUser,
  isAuthConfigured,
  verifyCredentials,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures,
  createSessionToken,
  buildSessionCookieHeader,
  buildLogoutCookieHeader,
  getClientIp,
  getPublicTunnelUrl,
} from "./services/authService.js";
import {
  getWarRoomSnapshot,
  subscribeAgentRoom,
  runAgentWarRoomCycle,
  handleSeanChatMessage,
  setWarRoomPaused,
  revertCommittedChange,
  shipperFlattenAndPush,
  updateCoderTaskAction,
  postRoomMessage,
  broadcastRoomEvent,
} from "./services/agentWarRoomService.js";
import {
  getMoonshotSnapshot,
  getMoonshotProposalDoc,
  renderMoonshotProposalHtml,
  postMoonshotMessage,
  runMoonshotCycle,
  runMoonshotBacklogConsolidation,
} from "./services/moonshotService.js";
import { getRewardsSnapshot, grantSeanBonus } from "./services/rewardsService.js";
import { getTeamBuildingSnapshot, runTeamBuildingEvent } from "./services/teamBuildingService.js";
import { getQaRoomSnapshot, postQaRoomMessage, runQaReviewAudit } from "./services/qaReviewService.js";
import { getPressRoomSnapshot, postPressRoomMessage, escalateToExecutivePressRoom } from "./services/executivePressService.js";
import { listFeaturesMetadata, runFeatureById } from "./services/featureRegistryService.js";
import { getDebugRoomSnapshot, postDebugRoomMessage, runDebugRoomCycle } from "./services/debugRoomService.js";
import { getUiStudioSnapshot, enqueueUiDirective, runUiStudioCycle } from "./services/uiStudioService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.resolve(__dirname, "..", "public");
const GAMES_DIR = path.resolve(__dirname, "..", "data", "games");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function getCpuTempC() {
  try {
    const raw = fs.readFileSync("/sys/class/thermal/thermal_zone0/temp", "utf8").trim();
    return Math.round((Number(raw) / 1000) * 10) / 10;
  } catch {
    return null;
  }
}

function serveStatic(reqPath, res) {
  const cleanReq = reqPath.split("?")[0];
  if (cleanReq.startsWith("/games/")) {
    const rel = cleanReq.replace(/^\/games\//, "");
    const target = rel.endsWith("/") || !rel.includes(".") ? path.join(rel, "index.html") : rel;
    const resolvedGame = path.resolve(GAMES_DIR, target);
    if (resolvedGame.startsWith(GAMES_DIR) && fs.existsSync(resolvedGame) && !fs.statSync(resolvedGame).isDirectory()) {
      const ext = path.extname(resolvedGame).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "text/html; charset=utf-8" });
      fs.createReadStream(resolvedGame).pipe(res);
      return true;
    }
    return false;
  }
  const safePath = cleanReq === "/" ? "/index.html" : cleanReq;
  const resolved = path.resolve(PUBLIC_DIR, `.${safePath}`);
  if (!resolved.startsWith(PUBLIC_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return false;
  }
  const ext = path.extname(resolved).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": "no-store, no-cache, must-revalidate",
  });
  fs.createReadStream(resolved).pipe(res);
  return true;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type,Authorization",
      });
      res.end();
      return;
    }

    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    const pathname = url.pathname;

    try {
      // External Login & Auth Endpoints (always accessible before session gate)
      if (req.method === "GET" && pathname === "/login") {
        serveStatic("/login.html", res);
        return;
      }
      if (req.method === "POST" && pathname === "/api/auth/login") {
        const ip = getClientIp(req);
        const rate = checkLoginRateLimit(ip);
        if (!rate.allowed) {
          return sendJson(res, 429, { ok: false, error: `Too many login attempts. Retry in ${rate.retryAfterSec}s.` });
        }
        if (!isAuthConfigured()) {
          return sendJson(res, 503, { ok: false, error: "Portal password is not configured on Pi (.env AGENT_PORTAL_PASS_HASH)." });
        }
        const body = await readJsonBody(req);
        if (!verifyCredentials(body.username, body.password)) {
          recordLoginFailure(ip);
          return sendJson(res, 401, { ok: false, error: "Invalid username or password" });
        }
        clearLoginFailures(ip);
        const token = createSessionToken(String(body.username || "sean").trim());
        const isHttps =
          req.headers["x-forwarded-proto"] === "https" ||
          String(req.headers["cf-visitor"] || "").includes("https");
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Set-Cookie": buildSessionCookieHeader(token, isHttps),
        });
        return res.end(JSON.stringify({ ok: true, user: String(body.username || "sean").trim() }));
      }
      if (req.method === "POST" && pathname === "/api/auth/logout") {
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Set-Cookie": buildLogoutCookieHeader(),
        });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (req.method === "GET" && pathname === "/api/auth/me") {
        const auth = getAuthenticatedUser(req);
        return sendJson(res, 200, { ...auth, tunnelUrl: getPublicTunnelUrl() });
      }

      // Health & Always-On API Status (also Mastra /health compatible)
      if (req.method === "GET" && (pathname === "/health" || pathname === "/api/health")) {
        const s = store.get();
        const [ollama, voice, searxng] = await Promise.all([
          checkOllamaHealth(s.settings.ollamaUrl),
          checkVoiceHealth(s.settings.voiceDaemonUrl),
          checkSearxngHealth(s.settings.searxngUrl),
        ]);
        return sendJson(res, 200, {
          status: "ONLINE",
          platform: `${os.platform()}/${os.arch()}`,
          hostname: os.hostname(),
          uptimeSec: Math.round(os.uptime()),
          cpuTempC: getCpuTempC(),
          aiProvider: "ollama",
          aiModel: s.settings.ollamaModel || "qwen3.5:0.8b",
          ollamaOnline: ollama.online,
          ollamaModels: ollama.models,
          voiceOnline: Boolean(voice.online),
          searxngOnline: Boolean(searxng.online),
          webSearchEnabled: Boolean(s.settings.webSearchEnabled ?? true),
          wakeEnabled: Boolean(voice.wakeEnabled),
          tv: tvService.getStatus(),
          timestamp: new Date().toISOString(),
        });
      }

      // External auth gate is opt-in (set AGENT_REQUIRE_AUTH=true in .env to require login)
      if (process.env.AGENT_REQUIRE_AUTH === "true") {
        const auth = getAuthenticatedUser(req);
        if (!auth.authenticated) {
          if (pathname.startsWith("/api/")) {
            return sendJson(res, 401, { ok: false, error: "Authentication required", loginUrl: "/login" });
          }
          res.writeHead(302, { Location: `/login?next=${encodeURIComponent(pathname)}` });
          return res.end();
        }
      }

      // Multi-Agent War Room, Coder Squad, Moonshot Lab, QA Review Room, Debug Room, UI Studio & CEO Press Room Routes
      if (req.method === "GET" && (pathname === "/agents" || pathname === "/coders" || pathname === "/moonshot" || pathname === "/qa" || pathname === "/debug" || pathname === "/ui-studio" || pathname === "/press")) {
        res.setHeader("Cache-Control", "no-store");
        serveStatic("/agents.html", res);
        return;
      }
      if (req.method === "GET" && pathname === "/agents.js") {
        res.setHeader("Cache-Control", "no-store");
        serveStatic("/agents.js", res);
        return;
      }
      if (req.method === "GET" && pathname === "/api/agents/state") {
        let recentCommits = [];
        try {
          const { stdout } = await execFileAsync("git", ["log", "-n", "10", "--oneline"], { cwd: ROOT_DIR, timeout: 5000 });
          recentCommits = String(stdout || "").trim().split("\n").filter(Boolean);
        } catch {}
        return sendJson(res, 200, {
          ...getWarRoomSnapshot(),
          moonshot: getMoonshotSnapshot(),
          rewards: getRewardsSnapshot(),
          teamBuilding: getTeamBuildingSnapshot(),
          qa: getQaRoomSnapshot(),
          debug: getDebugRoomSnapshot(),
          uiStudio: getUiStudioSnapshot(),
          press: getPressRoomSnapshot(),
          scheduleMode: getScheduleMode(),
          tunnelUrl: getPublicTunnelUrl(),
          recentCommits,
        });
      }
      if (req.method === "GET" && pathname.startsWith("/api/moonshot/doc/")) {
        const id = pathname.slice("/api/moonshot/doc/".length);
        const md = getMoonshotProposalDoc(id);
        if (!md) return sendJson(res, 404, { ok: false, error: "Proposal doc not found" });
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        });
        return res.end(renderMoonshotProposalHtml(md));
      }
      if (req.method === "POST" && pathname === "/api/moonshot/chat") {
        const body = await readJsonBody(req);
        const msg = postMoonshotMessage("sean", body.text, { agentName: "Sean", role: "Owner", color: "#f472b6", badge: "OWNER", type: "user" });
        runMoonshotCycle("sean-moonshot").catch(() => {});
        return sendJson(res, 200, { ok: true, message: msg });
      }
      if (req.method === "POST" && pathname === "/api/moonshot/consolidate") {
        const result = await runMoonshotBacklogConsolidation();
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/agents/chat") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await handleSeanChatMessage(body.text, Boolean(body.triggerCycle)));
      }
      if (req.method === "POST" && pathname === "/api/agents/run") {
        runAgentWarRoomCycle("manual").catch(() => {});
        return sendJson(res, 200, { ok: true, started: true, isRunning: true });
      }
      if (req.method === "POST" && pathname === "/api/agents/pause") {
        const body = await readJsonBody(req);
        const paused = typeof body.paused === "boolean" ? body.paused : true;
        return sendJson(res, 200, { ok: true, state: setWarRoomPaused(paused, body.reason || "") });
      }
      if (req.method === "POST" && pathname === "/api/agents/revert") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await revertCommittedChange(body.changeId));
      }
      if (req.method === "POST" && pathname === "/api/agents/tasks/action") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, updateCoderTaskAction(body.taskId, body.action));
      }
      if (req.method === "POST" && pathname === "/api/agents/rewards/bonus") {
        const body = await readJsonBody(req);
        const result = grantSeanBonus(body.agentId, body.amount || 500, body.reason || "Sean Co-Op Spot Bonus");
        if (result.ok) {
          postRoomMessage(
            "sean",
            `🤝 **Co-Op Bonus Awarded!** Gave **${result.entry.agentName}** **+$${result.entry.amount.toLocaleString()}** — _${result.entry.reason}_`,
            { type: "deployed" }
          );
          broadcastRoomEvent("status", { ...getWarRoomSnapshot(), rewards: result.snapshot });
        }
        return sendJson(res, result.ok ? 200 : 400, result);
      }
      if (req.method === "POST" && pathname === "/api/agents/team-building/run") {
        const result = await runTeamBuildingEvent("manual-ui");
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/qa/run") {
        const result = await runQaReviewAudit("manual-ui");
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/qa/chat") {
        const body = await readJsonBody(req);
        const msg = postQaRoomMessage("sean", body.text, { agentName: "Sean", role: "Owner", color: "#f472b6", badge: "OWNER", type: "user" });
        runQaReviewAudit("sean-request").catch(() => {});
        return sendJson(res, 200, { ok: true, message: msg });
      }
      if (req.method === "POST" && pathname === "/api/debug/scan") {
        const result = await runDebugRoomCycle("manual-ui");
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/debug/chat") {
        const body = await readJsonBody(req);
        const msg = postDebugRoomMessage("sean", body.text, { agentName: "Sean", role: "Owner", color: "#f472b6", badge: "OWNER", type: "user" });
        runDebugRoomCycle("sean-request").catch(() => {});
        return sendJson(res, 200, { ok: true, message: msg });
      }
      if (req.method === "POST" && pathname === "/api/ui-studio/run") {
        const result = await runUiStudioCycle("manual-ui");
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/ui-studio/chat") {
        const body = await readJsonBody(req);
        const msg = enqueueUiDirective(body.text);
        runUiStudioCycle("sean-feedback").catch(() => {});
        return sendJson(res, 200, { ok: true, message: msg });
      }
      if (req.method === "POST" && pathname === "/api/press/brief") {
        const body = await readJsonBody(req);
        const result = await escalateToExecutivePressRoom({
          team: body.team || "dev",
          title: body.title || "V.E.G.A. Executive Release Update",
          commitHash: body.commitHash || "",
          file: body.file || "V.E.G.A. Platform",
          summary: body.summary || "Latest verified upgrades across Engineering, Moonshot R&D, and QA Ops.",
          publishPressRelease: true,
        });
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/press/chat") {
        const body = await readJsonBody(req);
        const msg = postPressRoomMessage("sean", body.text, { agentName: "Sean", role: "Board Chair", color: "#f472b6", badge: "CHAIR", type: "user" });
        escalateToExecutivePressRoom({
          team: "dev",
          title: body.text.slice(0, 70),
          summary: `Board Chair Sean requested a keynote press brief: "${body.text}"`,
          publishPressRelease: true,
        }).catch(() => {});
        return sendJson(res, 200, { ok: true, message: msg });
      }
      if (req.method === "POST" && pathname === "/api/agents/ship") {
        const body = await readJsonBody(req);
        const mode = ["push", "agent-batch", "full"].includes(body.mode) ? body.mode : "agent-batch";
        const result = await shipperFlattenAndPush({
          mode,
          commitMessage: body.message || "",
          reason: body.reason || "manual-ui",
          announce: true,
        });
        return sendJson(res, 200, result);
      }

      if (req.method === "GET" && pathname === "/api/features") {
        return sendJson(res, 200, { ok: true, features: await listFeaturesMetadata() });
      }
      if (req.method === "POST" && pathname.startsWith("/api/features/") && pathname.endsWith("/run")) {
        const id = pathname.slice("/api/features/".length, -"/run".length);
        const body = await readJsonBody(req);
        const result = await runFeatureById(id, {
          query: body.query || "",
          controlLights,
          controlThermostat,
          tvService,
          store,
          searchSearxng: (q) => import("./services/geminiService.js").then((m) => m.searchSearxng(q)),
        });
        if (result.speech) store.appendJarvisLog("jarvis", result.speech, `moonshot:${id}`);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      // Full dashboard state snapshot
      if (req.method === "GET" && pathname === "/api/state") {
        const s = store.get();
        const voice = await checkVoiceHealth(s.settings.voiceDaemonUrl);
        const features = await listFeaturesMetadata();
        return sendJson(res, 200, {
          tv: tvService.getStatus(),
          devices: s.devices,
          lights: s.lights,
          lightingModes: LIGHTING_MODES,
          thermostat: s.thermostat,
          climateRoutines: s.climateRoutines,
          climatePrefs: s.climatePrefs,
          watchHistory: s.watchHistory,
          recommendations: s.recommendations,
          tasteSummary: s.tasteSummary,
          jarvisLog: s.jarvisLog,
          features,
          settings: {
            aiProvider: "ollama",
            ollamaUrl: s.settings.ollamaUrl || "http://127.0.0.1:11434",
            ollamaModel: s.settings.ollamaModel || "qwen3.5:0.8b",
            visionEnabled: Boolean(s.settings.visionEnabled ?? true),
            webSearchEnabled: Boolean(s.settings.webSearchEnabled ?? true),
            alwaysOnMic: Boolean(voice.online ? voice.wakeEnabled : s.settings.alwaysOnMic),
            voiceOnline: Boolean(voice.online),
            micDevice: voice.micDevice || s.settings.micDevice || "plughw:2,0",
            camDevice: voice.camDevice || s.settings.camDevice || "/dev/video0",
            micGain: typeof voice.micGain === "number" ? voice.micGain : (s.settings.micGain ?? 86),
            hasGoveeKey: Boolean(s.settings.goveeApiKey),
            steamPcHost: s.settings.steamPcHost,
            steamHelperPort: s.settings.steamHelperPort,
            steamPin: s.settings.steamPin,
            ttsEnabled: s.settings.ttsEnabled,
            faceTheme: s.settings.faceTheme || "bmo",
          },
        });
      }

      // Local Camera & Voice Daemon Proxies
      if (req.method === "GET" && pathname === "/api/camera/snapshot") {
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        const r = await fetch(`${vUrl}/camera/snapshot`, { signal: AbortSignal.timeout(5000) });
        if (!r.ok) return sendJson(res, 503, { success: false, error: "Camera unavailable" });
        const buf = Buffer.from(await r.arrayBuffer());
        res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "Content-Length": buf.length });
        res.end(buf);
        return;
      }

      if (req.method === "GET" && pathname === "/api/voice/poll") {
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        try {
          const r = await fetch(`${vUrl}/wake/poll`, { signal: AbortSignal.timeout(1500) });
          return sendJson(res, 200, await r.json());
        } catch {
          return sendJson(res, 200, { online: false, wakeEnabled: false, wakeState: "idle", pendingText: null });
        }
      }

      if (req.method === "POST" && pathname === "/api/voice/listen") {
        const body = await readJsonBody(req);
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        const r = await fetch(`${vUrl}/listen`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(20000),
        });
        return sendJson(res, r.status, await r.json());
      }

      if (req.method === "POST" && pathname === "/api/voice/stop") {
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        const r = await fetch(`${vUrl}/listen/stop`, { method: "POST", body: "{}", signal: AbortSignal.timeout(2000) });
        return sendJson(res, r.status, await r.json());
      }

      if (req.method === "POST" && pathname === "/api/voice/wake") {
        const body = await readJsonBody(req);
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        const enabled = Boolean(body.enabled);
        store.get().settings.alwaysOnMic = enabled;
        store.save();
        const r = await fetch(`${vUrl}/wake`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ enabled }),
          signal: AbortSignal.timeout(3000),
        });
        return sendJson(res, r.status, await r.json());
      }

      if (req.method === "POST" && pathname === "/api/voice/tts") {
        const body = await readJsonBody(req);
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        const r = await fetch(`${vUrl}/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: body.text || "", playOnPi: Boolean(body.playOnPi) }),
          signal: AbortSignal.timeout(15000),
        });
        if (!r.ok) return sendJson(res, 503, { success: false, error: "TTS unavailable" });
        if (body.playOnPi) {
          return sendJson(res, 200, await r.json());
        }
        const wav = Buffer.from(await r.arrayBuffer());
        res.writeHead(200, { "Content-Type": "audio/wav", "Cache-Control": "no-store", "Content-Length": wav.length });
        res.end(wav);
        return;
      }

      // System Hardware Devices & Bluetooth Control
      if (req.method === "GET" && pathname === "/api/system/devices") {
        const s = store.get();
        const [devs, voice] = await Promise.all([
          getSystemDevices(),
          checkVoiceHealth(s.settings.voiceDaemonUrl),
        ]);
        return sendJson(res, 200, {
          ...devs,
          activeMic: voice.micDevice || s.settings.micDevice || "plughw:2,0",
          activeCamera: voice.camDevice || s.settings.camDevice || "/dev/video0",
          micGain: typeof voice.micGain === "number" ? voice.micGain : (s.settings.micGain ?? 75),
        });
      }

      if (req.method === "POST" && pathname === "/api/system/audio-sink") {
        const body = await readJsonBody(req);
        const resSink = await setAudioSink(body.sinkId);
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        fetch(`${vUrl}/config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ manualSinkOverride: true }),
          signal: AbortSignal.timeout(2000),
        }).catch(() => {});
        return sendJson(res, 200, resSink);
      }

      if (req.method === "POST" && pathname === "/api/system/auto-detect") {
        const vUrl = (store.get().settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        const r = await fetch(`${vUrl}/config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoDetect: true }),
          signal: AbortSignal.timeout(4000),
        });
        return sendJson(res, 200, await r.json());
      }

      if (req.method === "POST" && pathname === "/api/system/audio-volume") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await setAudioVolume(body.volume));
      }

      if (req.method === "POST" && pathname === "/api/system/bluetooth/scan") {
        return sendJson(res, 200, await scanBluetoothDevices());
      }

      if (req.method === "POST" && pathname === "/api/system/bluetooth/action") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await runBluetoothAction(body.action, body.mac, body.enabled));
      }

      if (req.method === "POST" && pathname === "/api/system/media-config") {
        const body = await readJsonBody(req);
        const s = store.get();
        if (typeof body.micDevice === "string" && body.micDevice.trim()) s.settings.micDevice = body.micDevice.trim();
        if (typeof body.camDevice === "string" && body.camDevice.trim()) s.settings.camDevice = body.camDevice.trim();
        if (body.micGain !== undefined) s.settings.micGain = Number(body.micGain);
        store.save();
        const vUrl = (s.settings.voiceDaemonUrl || "http://127.0.0.1:4112").replace(/\/+$/, "");
        try {
          const r = await fetch(`${vUrl}/config`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              micDevice: s.settings.micDevice,
              camDevice: s.settings.camDevice,
              micGain: s.settings.micGain,
            }),
            signal: AbortSignal.timeout(4000),
          });
          return sendJson(res, 200, await r.json());
        } catch (err) {
          return sendJson(res, 200, { success: true, savedOnly: true, error: err.message });
        }
      }

      // J.A.R.V.I.S. Always-On AI Command
      if (req.method === "POST" && pathname === "/api/jarvis/command") {
        const body = await readJsonBody(req);
        const result = await runJarvisCommand(body.query || body.command || "", {
          vision: typeof body.vision === "boolean" ? body.vision : undefined,
        });
        return sendJson(res, 200, result);
      }

      // Mastra-compatible TV Remote Agent Endpoint
      if (req.method === "POST" && pathname === "/api/agents/tv-remote/command") {
        const body = await readJsonBody(req);
        if (body.deviceIp) {
          const match = tvService.getDevices().find((d) => d.ipAddress === body.deviceIp);
          if (match) tvService.setActiveDevice(match.id);
        }
        const result = await runJarvisCommand(body.command || "");
        return sendJson(res, 200, { success: result.success, data: result.speech, result });
      }

      // TV Endpoints
      if (req.method === "GET" && pathname === "/api/tv/devices") {
        return sendJson(res, 200, { devices: tvService.getDevices(), ...tvService.getStatus() });
      }
      if (req.method === "POST" && pathname === "/api/tv/active") {
        const body = await readJsonBody(req);
        const dev = tvService.setActiveDevice(body.id || body.target);
        return sendJson(res, dev ? 200 : 404, { success: Boolean(dev), ...tvService.getStatus() });
      }
      if (req.method === "POST" && pathname === "/api/tv/devices") {
        const body = await readJsonBody(req);
        const dev = tvService.addOrUpdateDevice(body);
        return sendJson(res, 200, { success: true, device: dev, ...tvService.getStatus() });
      }
      if (req.method === "POST" && pathname === "/api/tv/connect") {
        const ok = await tvService.connect();
        return sendJson(res, 200, { success: ok, ...tvService.getStatus() });
      }
      if (req.method === "POST" && pathname === "/api/tv/key") {
        const body = await readJsonBody(req);
        const ok = await tvService.sendKey(body.key);
        return sendJson(res, 200, { success: ok, key: body.key });
      }
      if (req.method === "POST" && pathname === "/api/tv/text") {
        const body = await readJsonBody(req);
        const ok = await tvService.sendText(body.text || "");
        return sendJson(res, 200, { success: ok });
      }
      if (req.method === "POST" && pathname === "/api/tv/app") {
        const body = await readJsonBody(req);
        const ok = await tvService.launchApp(body.app || body.appName, body.title || "");
        return sendJson(res, 200, { success: ok });
      }
      if (req.method === "POST" && pathname === "/api/tv/power") {
        const body = await readJsonBody(req);
        const ok = await tvService.power(body.state || "toggle");
        return sendJson(res, 200, { success: ok });
      }

      // Lights Endpoints
      if (req.method === "GET" && pathname === "/api/lights") {
        return sendJson(res, 200, { lights: store.get().lights, modes: LIGHTING_MODES });
      }
      if (req.method === "POST" && pathname === "/api/lights/scan") {
        const resScan = await scanLanLights();
        return sendJson(res, 200, { success: true, ...resScan });
      }
      if (req.method === "POST" && pathname === "/api/lights/control") {
        const body = await readJsonBody(req);
        const resLight = await controlLights(body);
        return sendJson(res, 200, resLight);
      }

      // Climate Endpoints
      if (req.method === "GET" && pathname === "/api/climate") {
        const s = store.get();
        return sendJson(res, 200, { thermostat: s.thermostat, routines: s.climateRoutines, prefs: s.climatePrefs });
      }
      if (req.method === "POST" && pathname === "/api/climate/refresh") {
        const resRefresh = await refreshThermostat();
        return sendJson(res, 200, resRefresh);
      }
      if (req.method === "POST" && (pathname === "/api/climate/control" || pathname === "/api/climate/routine")) {
        const body = await readJsonBody(req);
        if (typeof body.useFahrenheit === "boolean") {
          store.get().climatePrefs.useFahrenheit = body.useFahrenheit;
          store.save();
        }
        const resClim = await controlThermostat(body);
        return sendJson(res, 200, resClim);
      }

      // Curator Endpoints (plus Mastra-compatible /api/agents/curator/generate)
      if (req.method === "GET" && pathname === "/api/curator") {
        const s = store.get();
        return sendJson(res, 200, {
          watchHistory: s.watchHistory,
          recommendations: s.recommendations,
          tasteSummary: s.tasteSummary,
        });
      }
      if (req.method === "POST" && pathname === "/api/curator/history") {
        const body = await readJsonBody(req);
        if (body.title) {
          store.get().watchHistory.unshift({ title: body.title.trim(), genre: body.genre || "Prime Video" });
          store.save();
        }
        return sendJson(res, 200, { success: true, watchHistory: store.get().watchHistory });
      }
      if (req.method === "POST" && pathname === "/api/curator/generate") {
        const body = await readJsonBody(req);
        const resCur = await generatePrimeCurator(body.history, body.query);
        return sendJson(res, 200, resCur);
      }
      if (req.method === "POST" && pathname === "/api/agents/curator/generate") {
        const body = await readJsonBody(req);
        const resCur = await generatePrimeCurator(body.history, body.query);
        return sendJson(res, 200, {
          success: true,
          data: JSON.stringify({ aiMessage: resCur.aiMessage, recommendations: resCur.recommendations }),
          model: resCur.model,
        });
      }

      // Steam Endpoints
      if (req.method === "GET" && pathname === "/api/steam/health") {
        return sendJson(res, 200, await steamHealth());
      }
      if (req.method === "POST" && pathname === "/api/steam/connect") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await connectSteam(body.pin));
      }
      if (req.method === "POST" && pathname === "/api/steam/pin") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, await submitSteamPin(body.pin));
      }

      // Settings Endpoints
      if (req.method === "GET" && pathname === "/api/evolver/status") {
        return sendJson(res, 200, {
          mode: getScheduleMode(),
          edmontonHour: getEdmontonHour(),
          state: loadEvolverState(),
          profile: loadUserProfile(),
          skills: loadLearnedSkills(),
        });
      }
      if (req.method === "POST" && pathname === "/api/evolver/run") {
        return sendJson(res, 200, await runEvolutionCycle("manual"));
      }
      if (req.method === "POST" && pathname === "/api/evolver/brainstorm") {
        return sendJson(res, 200, await advancePlanBrainstorm("manual-pass"));
      }
      if (req.method === "GET" && pathname === "/api/plans") {
        return sendJson(res, 200, { ok: true, mode: getScheduleMode(), state: loadEvolverState(), ...listAllPlans() });
      }
      if (req.method === "GET" && pathname === "/api/google/apps-script") {
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*" });
        return res.end(APPS_SCRIPT_BRIDGE);
      }
      if (req.method === "GET" && pathname === "/plans") {
        const s = store.get().settings || {};
        const html = renderPlansDashboardHtml({
          mode: getScheduleMode(),
          state: loadEvolverState(),
          ...listAllPlans(),
          webhookConfigured: Boolean(process.env.GOOGLE_DOC_WEBHOOK_URL || s.googleDocWebhookUrl),
        });
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(html);
      }
      if (req.method === "POST" && pathname === "/api/evolver/nightly") {
        return sendJson(res, 200, await runNightlyQaCycle("manual"));
      }
      if (req.method === "POST" && pathname === "/api/evolver/check-mail") {
        return sendJson(res, 200, await pollAndProcessApprovals());
      }
      if (req.method === "POST" && pathname === "/api/evolver/approve") {
        const st = loadEvolverState();
        if (!st.pendingPlan) return sendJson(res, 400, { ok: false, error: "No pending plan" });
        return sendJson(res, 200, await executeApprovedPlan(st.pendingPlan, "Approved via UI"));
      }
      if (req.method === "POST" && pathname === "/api/evolver/pause") {
        const body = await readJsonBody(req);
        return sendJson(res, 200, { ok: true, state: setEvolverPaused(true, body.reason || "Paused from UI") });
      }
      if (req.method === "POST" && pathname === "/api/evolver/resume") {
        return sendJson(res, 200, { ok: true, state: setEvolverPaused(false) });
      }
      if (req.method === "POST" && pathname === "/api/backup/run") {
        return sendJson(res, 200, await runFullBackup("manual"));
      }
      if (req.method === "GET" && pathname === "/api/youtube/search") {
        const q = url.searchParams.get("q") || "bouldering climbing";
        return sendJson(res, 200, await searchYouTubeVideos(q, 5));
      }
      if (req.method === "GET" && pathname === "/api/youtube/curated") {
        return sendJson(res, 200, { ok: true, videos: await getCuratedVideosForSean() });
      }
      if (req.method === "GET" && pathname === "/api/newsletter/status") {
        return sendJson(res, 200, loadWeeklyResearch());
      }
      if (req.method === "POST" && pathname === "/api/research/daily") {
        return sendJson(res, 200, await runDaily6AmResearch(true));
      }
      if (req.method === "POST" && pathname === "/api/newsletter/compile") {
        return sendJson(res, 200, await compileFridayUpdate(true));
      }
      if (req.method === "POST" && pathname === "/api/newsletter/send") {
        return sendJson(res, 200, await sendMondayNewsletter(true));
      }
      if (req.method === "POST" && pathname === "/api/game-agent/step") {
        return sendJson(res, 200, await runGameAgentNightlyStep(true));
      }

      if (req.method === "GET" && pathname === "/api/settings") {
        const s = store.get();
        return sendJson(res, 200, {
          aiProvider: s.settings.aiProvider || "ollama",
          ollamaUrl: s.settings.ollamaUrl || "http://127.0.0.1:11434",
          ollamaModel: s.settings.ollamaModel || "qwen3.5:0.8b",
          geminiModel: s.settings.geminiModel,
          hasGeminiKey: Boolean(s.settings.geminiApiKey),
          hasGoveeKey: Boolean(s.settings.goveeApiKey),
          steamPcHost: s.settings.steamPcHost,
          steamHelperPort: s.settings.steamHelperPort,
          steamPin: s.settings.steamPin,
          ttsEnabled: s.settings.ttsEnabled,
          faceTheme: s.settings.faceTheme || "bmo",
          nestProjectId: s.nestOAuth.projectId,
          googleDocWebhookUrl: s.settings.googleDocWebhookUrl || "",
        });
      }
      if (req.method === "POST" && pathname === "/api/settings") {
        const body = await readJsonBody(req);
        const s = store.get();
        if (typeof body.aiProvider === "string" && (body.aiProvider === "ollama" || body.aiProvider === "gemini")) {
          s.settings.aiProvider = body.aiProvider;
        }
        if (typeof body.ollamaUrl === "string" && body.ollamaUrl.trim()) {
          s.settings.ollamaUrl = body.ollamaUrl.trim();
        }
        if (typeof body.ollamaModel === "string" && body.ollamaModel.trim()) {
          s.settings.ollamaModel = body.ollamaModel.trim();
        }
        if (typeof body.faceTheme === "string" && ["vega", "bmo", "stark"].includes(body.faceTheme)) {
          s.settings.faceTheme = body.faceTheme;
        }
        if (typeof body.visionEnabled === "boolean") {
          s.settings.visionEnabled = body.visionEnabled;
        }
        if (typeof body.webSearchEnabled === "boolean") {
          s.settings.webSearchEnabled = body.webSearchEnabled;
        }
        if (typeof body.searxngUrl === "string" && body.searxngUrl.trim()) {
          s.settings.searxngUrl = body.searxngUrl.trim();
        }
        if (typeof body.alwaysOnMic === "boolean") {
          s.settings.alwaysOnMic = body.alwaysOnMic;
        }
        if (typeof body.geminiApiKey === "string" && body.geminiApiKey.trim()) {
          s.settings.geminiApiKey = body.geminiApiKey.trim();
        }
        if (typeof body.geminiModel === "string" && body.geminiModel.trim()) {
          s.settings.geminiModel = body.geminiModel.trim();
        }
        if (typeof body.goveeApiKey === "string") s.settings.goveeApiKey = body.goveeApiKey.trim();
        if (typeof body.steamPcHost === "string") s.settings.steamPcHost = body.steamPcHost.trim();
        if (body.steamHelperPort) s.settings.steamHelperPort = Number(body.steamHelperPort);
        if (typeof body.steamHelperToken === "string" && body.steamHelperToken.trim()) {
          s.settings.steamHelperToken = body.steamHelperToken.trim();
        }
        if (typeof body.steamPin === "string" && body.steamPin.trim()) s.settings.steamPin = body.steamPin.trim();
        if (typeof body.ttsEnabled === "boolean") s.settings.ttsEnabled = body.ttsEnabled;
        if (typeof body.googleDocWebhookUrl === "string") s.settings.googleDocWebhookUrl = body.googleDocWebhookUrl.trim();
        if (typeof body.nestProjectId === "string") s.nestOAuth.projectId = body.nestProjectId.trim();
        if (typeof body.nestClientId === "string") s.nestOAuth.clientId = body.nestClientId.trim();
        if (typeof body.nestClientSecret === "string") s.nestOAuth.clientSecret = body.nestClientSecret.trim();
        if (typeof body.nestRefreshToken === "string") s.nestOAuth.refreshToken = body.nestRefreshToken.trim();
        store.save();
        return sendJson(res, 200, { success: true });
      }

      if (req.method === "GET" && serveStatic(pathname, res)) {
        return;
      }

      sendJson(res, 404, { error: "Not found" });
    } catch (err) {
      sendJson(res, 500, { success: false, error: err.message });
    }
  });
}

export function attachWarRoomWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (reqUrl.pathname !== "/ws/agents") return;
    if (process.env.AGENT_REQUIRE_AUTH === "true" && !getAuthenticatedUser(req).authenticated) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const unsub = subscribeAgentRoom((frame) => {
        if (ws.readyState === 1) ws.send(frame);
      });
      ws.on("close", unsub);
      ws.on("error", unsub);
    });
  });
  return wss;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 4111;
  const host = process.env.HOST || "0.0.0.0";
  const server = createServer();
  attachWarRoomWebSocket(server);
  server.listen(port, host, () => {
    const s = store.get().settings;
    console.log(
      `⚡ J.A.R.V.I.S. Pi 5 Hub listening on http://${host}:${port} (Provider: ${s.aiProvider}, Model: ${
        s.aiProvider === "ollama" ? s.ollamaModel : s.geminiModel
      })`
    );
    setTimeout(() => prewarmOllama().catch(() => {}), 500);
    startEvolverLoops();
  });
}
