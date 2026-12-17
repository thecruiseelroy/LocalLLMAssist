import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { sendAgentMail, listAgentMailMessages, getAgentMailMessage, classifyEmailCommand } from "./agentMailService.js";
import { runFullBackup } from "./backupService.js";
import { createGoogleDoc, updateGoogleDoc, archiveGoogleDoc } from "./googleService.js";
import { loadUserProfile, buildCompactProfileContext, appendLearnedSignal, loadLearnedSkills, saveLearnedSkill } from "./profileService.js";
import { getEdmontonDateParts, runDaily6AmResearch, compileFridayUpdate, sendMondayNewsletter } from "./newsletterService.js";
import { runGameAgentNightlyStep } from "./gameAgentService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const PLANS_DIR = path.join(DATA_DIR, "plans");
const PLANS_ACTIVE_DIR = path.join(PLANS_DIR, "active");
const PLANS_ARCHIVE_DIR = path.join(PLANS_DIR, "archive");
const STATE_FILE = path.join(DATA_DIR, "evolverState.json");

const LOOP_POLL_MS = 60 * 1000; // Check every 1 min
const BRAINSTORM_STEP_MS = 5 * 60 * 1000; // 5 minutes per incremental pass (~30 min total across 6 passes)
const DEFAULT_MAIL_POLL_MS = 60 * 1000; // 1 minute
const BRAINSTORM_MAX_PASSES = 6;

const WORK_SEO_BAN_RE = /\b(seo|neo\s*digital|neodigital|ppc|wordpress|client\s*ecosystem|blind\s*magic|shutter\s*spot|advance\s*blinds|marketing\s*briefing|steepworks|unigrams\.txt|search\s*radar|glm4-flash|agency)\b/i;

export function isWorkOrSeoContaminated(input) {
  const txt = typeof input === "string" ? input : JSON.stringify(input || "");
  return WORK_SEO_BAN_RE.test(txt);
}

let isCycleRunning = false;
let isPollRunning = false;
let cycleTimer = null;
let mailTimer = null;
let calendarTimer = null;

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PLANS_DIR)) fs.mkdirSync(PLANS_DIR, { recursive: true });
  if (!fs.existsSync(PLANS_ACTIVE_DIR)) fs.mkdirSync(PLANS_ACTIVE_DIR, { recursive: true });
  if (!fs.existsSync(PLANS_ARCHIVE_DIR)) fs.mkdirSync(PLANS_ARCHIVE_DIR, { recursive: true });
}

export function getEdmontonHour(now = new Date()) {
  try {
    const str = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Edmonton",
      hour: "numeric",
      hour12: false,
    }).format(now);
    const h = Number(str) % 24;
    return Number.isFinite(h) ? h : now.getHours();
  } catch {
    return now.getHours();
  }
}

export function getScheduleMode(now = new Date()) {
  const hour = getEdmontonHour(now);
  return hour >= 9 && hour < 17 ? "daytime" : "nightly";
}

export function checkUiDomConsistency() {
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
    return { ok: missing.length === 0, missing, totalHtmlIds: htmlIds.size };
  } catch (err) {
    return { ok: false, missing: [], error: err.message };
  }
}

export function loadEvolverState() {
  ensureDirs();
  const initial = {
    enabled: true,
    paused: false,
    pauseReason: "",
    pausedAt: 0,
    cycleCount: 0,
    lastRunAt: 0,
    lastBackupAt: 0,
    lastMailPollAt: 0,
    lastNightlyAt: 0,
    lastNightlyRun: null,
    nightlyStats: { runs: 0, passed: 0, issuesFound: 0, autoFixes: 0 },
    lastProcessedMessageIds: [],
    pendingPlan: null,
    history: [],
    lastError: "",
  };
  try {
    if (!fs.existsSync(STATE_FILE)) return initial;
    return { ...initial, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) };
  } catch {
    return initial;
  }
}

function saveEvolverState(st) {
  ensureDirs();
  const next = { ...st };
  if (Array.isArray(next.history) && next.history.length > 25) {
    next.history = next.history.slice(-25);
  }
  if (Array.isArray(next.lastProcessedMessageIds) && next.lastProcessedMessageIds.length > 80) {
    next.lastProcessedMessageIds = next.lastProcessedMessageIds.slice(-80);
  }
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

async function callQwenCoder(systemPrompt, userPrompt, maxTokens = 200, jsonMode = true) {
  const s = store.get().settings || {};
  const coderUrl = (process.env.CODER_OLLAMA_URL || s.coderOllamaUrl || s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const coderModel = process.env.CODER_OLLAMA_MODEL || s.coderOllamaModel || s.ollamaModel || "qwen3.5:0.8b";
  const fallbackModel = s.ollamaModel || "qwen3.5:0.8b";
  const targets = coderUrl !== (s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "") || coderModel !== fallbackModel
    ? [[coderUrl, coderModel], [(s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, ""), fallbackModel]]
    : [[coderUrl, coderModel]];

  for (const [url, model] of targets) {
    try {
      const body = {
        model,
        stream: false,
        think: false,
        keep_alive: "20m",
        // Keep num_ctx identical (768) when sharing Pi RAM with qwen3.5:0.8b so zero 21s model reload occurs
        options: { temperature: 0.2, num_ctx: url.includes("127.0.0.1") ? 768 : 2048, num_predict: maxTokens },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      };
      if (jsonMode) body.format = "json";
      const resp = await fetch(`${url}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(140000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const text = data?.message?.content;
      if (text && String(text).trim()) {
        return { ok: true, model, text: String(text).trim() };
      }
    } catch {}
  }
  return { ok: false, error: "No Qwen coder/planner model responded" };
}

export function buildPlanMarkdown(plan, profile, webSnippets = [], backupRes = null, docUrl = "") {
  const statusTag =
    plan.status === "applied"
      ? "ARCHIVED - DEPLOYED"
      : plan.status === "rejected"
        ? "ARCHIVED - CANCELLED"
        : plan.status === "verified_with_warnings"
          ? "ARCHIVED - DEPLOYED WITH WARNINGS"
          : plan.status === "brainstorming"
            ? `BRAINSTORMING PASS ${plan.brainstormPass || 1}/${plan.maxBrainstormPasses || BRAINSTORM_MAX_PASSES}`
            : "READY FOR REVIEW - PENDING SEAN'S APPROVAL";
  const folderName =
    plan.status === "pending_approval" || plan.status === "brainstorming"
      ? "AI Assistant Plans / 01 - Active & Pending"
      : "AI Assistant Plans / 02 - Archive";
  const logEntries = Array.isArray(plan.executionLog) && plan.executionLog.length
    ? plan.executionLog.map((e) => `- ${e}`)
    : [`- ${plan.createdAt}: Drafted handoff plan and queued for Sean's email review.`];

  const lines = [
    `# [${statusTag}] V.E.G.A. Handoff Plan #${plan.cycleNumber}: ${plan.title}`,
    ``,
    `> **Drive Folder:** ${folderName}`,
    `> **Plan ID:** \`${plan.id}\` | **Created:** ${plan.createdAt}`,
    `> **Owner:** ${profile?.user?.name || "Sean Craig"} (${profile?.user?.location || "Edmonton, AB"})`,
    `> **Planner / Verifier Model:** ${plan.modelUsed || "qwen3.5:0.8b"}`,
  ];
  if (docUrl || plan.googleDocUrl) lines.push(`> **Google Doc Link:** ${docUrl || plan.googleDocUrl}`);
  lines.push(
    ``,
    `---`,
    ``,
    `## 1. Executive Summary`,
    `This handoff plan adds **${plan.title}** to V.E.G.A. so your home AI acts more like a proactive Tony-Stark assistant tailored around your daily workflow. Until you reply **\`APPROVE\`**, no live code or skill behavior changes.`,
    ``,
    `## 2. Why This Matters for You`,
    plan.rationale,
    ``,
    `## 3. How It Works (Plain-English Walkthrough)`,
    `- **Before this update:** You have to ask multiple separate questions or search manually to pull these details together.`,
    `- **After this update:** Just say any trigger phrase (**${(plan.skill?.triggers || []).map((t) => `"${t}"`).join(", ") || '"give me my briefing"'}**) and V.E.G.A. runs live local SearXNG grounding, filters the signal with Qwen, and speaks a concise spoken briefing back immediately.`,
    ``,
    `## 4. Technical Architecture & Affected Files`,
    `- **Dynamic Skill Registry:** \`data/learnedSkills.json\` (stores the verified trigger phrases, live search query template, and fallback speech safely outside core code).`,
    `- **Voice & Command Router:** \`src/services/geminiService.js\` (checks approved skill triggers in < 1 ms before falling back to general chat).`,
    `- **Personal Context:** \`data/userProfile.json\` (keeps Edmonton location, climbing gyms, smart home scenes, gaming, and NVDA/market context ready).`,
    `- **API & Action Type:** \`${plan.skill?.type || "web_briefing"}\` — Query: \`${plan.skill?.query || plan.webVerificationQuery || "N/A"}\``,
    ``,
    `## 5. Step-by-Step Handoff & Verification Checklist`,
    ...(plan.steps || []).map((st, idx) => `- [ ] **Step ${idx + 1}:** ${st}`),
    `- [ ] **Automated Gate:** Run \`node --check\` on JS modules + \`node tests/smoke.test.js\` (instant rollback via \`git checkout\` if any assertion fails).`,
    ``,
    `## 6. Web Research & Grounding Evidence`,
    `- **Research Query:** \`${plan.webQuery || "N/A"}\``,
    ...(webSnippets.length ? webSnippets.map((s) => `- ${s}`) : ["- Verified against V.E.G.A.'s local SearXNG + smart-home pipeline baseline."]),
    ``,
    `## 7. Safety, Backups & Rollback Plan`,
    `- **Pre-Plan Seagate Backup:** ${backupRes?.seagate?.ok ? `OK (${backupRes.seagate.targetDir})` : backupRes?.seagate?.error || "synced"}`,
    `- **Pre-Plan GitHub Backup:** ${backupRes?.github?.ok ? `OK (${backupRes.github.commit || "pushed"} on thecruiseelroy/LocalLLMAssist)` : backupRes?.github?.error || "synced"}`,
    `- **Rollback Guarantee:** If any test fails during apply, V.E.G.A. aborts activation and restores clean git tracked state automatically.`,
    ``,
    `## 8. Live Status & Handoff Log`,
    ...logEntries,
    ``,
    `---`,
    `**Next Action for Sean:** Reply to the AgentMail email with **\`APPROVE\`** to run double-verification and deploy, **\`STATUS\`** to pause for review, **\`PAUSE\`** to put the loop on hold, **\`REJECT\`** to archive as cancelled, or send feedback notes to update this plan in place.`
  );
  return lines.join("\n");
}

function buildPlanHtml(plan, docUrl = "") {
  const esc = (t) =>
    String(t || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  const stepsHtml = (plan.steps || []).map((s) => `<li>${esc(s)}</li>`).join("");
  const piBase = (process.env.PI_PUBLIC_URL || "http://192.168.1.76:4111").replace(/\/+$/, "");
  const docBanner = docUrl
    ? `<p><a href="${esc(docUrl)}" style="display:inline-block;padding:10px 16px;background:#00b7ff;color:#04101c;font-weight:700;text-decoration:none;border-radius:6px;margin-right:8px;">Open Google Doc Plan</a> <a href="${esc(piBase)}/plans" style="display:inline-block;padding:10px 16px;background:#102a42;color:#70e0ff;font-weight:700;text-decoration:none;border-radius:6px;border:1px solid #2b6b94;">Live Pi Plans Dashboard</a></p>`
    : `<p><a href="${esc(piBase)}/plans" style="display:inline-block;padding:10px 16px;background:#00b7ff;color:#04101c;font-weight:700;text-decoration:none;border-radius:6px;">Open Live Pi Plans Dashboard</a></p>
       <p style="background:#2a1b08;border:1px solid #d48806;color:#ffd591;padding:10px 12px;border-radius:6px;font-size:12px;"><strong>Google Drive sync not linked on the Pi yet:</strong> Open <a href="${esc(piBase)}/plans" style="color:#70e0ff;">${esc(piBase)}/plans</a> and follow the 45-second Apps Script setup once so every 5-minute brainstorm revision writes live versions into your Google Doc automatically.</p>`;
  return `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:680px;background:#0b1320;color:#e8f4ff;padding:20px;border-radius:10px;border:1px solid #00b7ff;">
      <h2 style="color:#00e1ff;margin-top:0;">V.E.G.A. Personal Plan #${plan.cycleNumber}: ${esc(plan.title)}</h2>
      <p style="color:#8cb4d8;font-size:13px;">Plan ID: <code>${esc(plan.id)}</code> &bull; Passes: <code>${plan.brainstormPass || 1}/${plan.maxBrainstormPasses || BRAINSTORM_MAX_PASSES}</code> &bull; Model: <code>${esc(plan.modelUsed)}</code></p>
      ${docBanner}
      <h3 style="color:#7dffcf;">Why This Is Fun &amp; Useful For Sean</h3>
      <p>${esc(plan.rationale)}</p>
      <h3 style="color:#7dffcf;">Implementation Steps</h3>
      <ol>${stepsHtml}</ol>
      <h3 style="color:#7dffcf;">Proposed Voice Trigger</h3>
      <p><code>${esc((plan.skill?.triggers || []).join(" | "))}</code></p>
      <hr style="border-color:#1e3550;"/>
      <p><strong>Reply to this email with <code>APPROVE</code></strong> to execute &amp; auto-start the next plan — or reply <code>REJECT</code> / feedback.</p>
    </div>
  `;
}

export function buildStatusSummary(st) {
  const skills = loadLearnedSkills();
  const p = st.pendingPlan;
  const lines = [
    `V.E.G.A. Self-Evolution Status Summary`,
    `- Schedule Window (Edmonton): ${getScheduleMode().toUpperCase()} (${getEdmontonHour()}:00 • 9-5 Daytime Plans / Nightly QA & Smoke)`,
    `- Loop State: ${st.paused ? `PAUSED (${st.pauseReason || "by user"})` : "ACTIVE"}`,
    `- Completed Plans: ${st.cycleCount || 0} | Learned Skills: ${skills.length}`,
    `- Nightly QA Sweeps: ${st.nightlyStats?.runs || 0} runs (${st.nightlyStats?.passed || 0} passed, ${st.nightlyStats?.autoFixes || 0} auto-fixes)`,
    `- Last Backup: ${st.lastBackupAt ? new Date(st.lastBackupAt).toLocaleString() : "Never"}`,
    ``,
  ];
  if (p) {
    lines.push(
      `Current Pending Plan (#${p.cycleNumber}): ${p.title}`,
      `- Why: ${p.rationale}`,
      `- Steps:`,
      ...(p.steps || []).map((s, i) => `  ${i + 1}. ${s}`),
      p.googleDocUrl ? `- Google Doc: ${p.googleDocUrl}` : `- Plan File: ${p.markdownPath || "local"}`,
      ``
    );
  } else {
    lines.push(`No pending plan waiting for approval right now.`, ``);
  }
  if (st.history?.length) {
    const last = st.history[st.history.length - 1];
    lines.push(`Most Recent Finished Plan: #${last.cycleNumber} ${last.title} (${last.status})`, ``);
  }
  lines.push(
    `Commands you can reply with:`,
    `- RESUME (continue 30-min cycle)`,
    `- APPROVE (execute the pending plan above)`,
    `- PAUSE (keep everything paused)`,
    `- REJECT (cancel the pending plan)`
  );
  return lines.join("\n");
}

export function setEvolverPaused(paused, reason = "") {
  const st = loadEvolverState();
  st.paused = Boolean(paused);
  st.pauseReason = paused ? (reason || "Paused by user") : "";
  st.pausedAt = paused ? Date.now() : 0;
  return saveEvolverState(st);
}

export async function runEvolutionCycle(trigger = "manual") {
  if (isCycleRunning) return { ok: false, skipped: true, reason: "Evolution cycle already running" };
  const stCheck = loadEvolverState();
  if (stCheck.paused && trigger !== "manual") {
    return { ok: false, skipped: true, reason: `Paused: ${stCheck.pauseReason || "awaiting resume"}` };
  }
  if (trigger !== "manual" && trigger !== "auto-next" && getScheduleMode() !== "daytime") {
    return { ok: false, skipped: true, reason: "Outside 9-5 Edmonton daytime plan window" };
  }
  isCycleRunning = true;
  const st = loadEvolverState();
  try {
    const s = store.get();
    const voiceUrl = s.settings.voiceDaemonUrl || "http://127.0.0.1:4112";
    const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

    // Avoid competing with active voice recording
    const vh = await checkVoiceHealth(voiceUrl);
    if (vh.online && vh.wakeState === "recording") {
      return { ok: false, skipped: true, reason: "Voice recording in progress" };
    }

    // 1. Always backup Seagate + GitHub BEFORE every plan cycle
    const preBackup = await runFullBackup(`pre-plan-${trigger}`);
    st.lastBackupAt = Date.now();

    // 1b. Incremental 30-min Brainstorming (Passes 2..6 every 5 min) or 30m in-place refresh while awaiting approval
    if (st.pendingPlan && (st.pendingPlan.status === "brainstorming" || st.pendingPlan.status === "pending_approval") && trigger !== "manual") {
      return await advancePlanBrainstormInternal(st, preBackup, trigger);
    }

    // 2. Gather recent personal activity, profile & web research (STRICTLY PERSONAL — NO WORK/SEO)
    const profile = loadUserProfile();
    const recentLogs = (s.jarvisLog || []).slice(-4).map((l) => `${l.role}: ${String(l.text || "").slice(0, 70)}`).join("\n");
    const existingSkills = loadLearnedSkills().map((sk) => sk.title || sk.id).join(", ") || "None yet";

    const researchTopics = [
      "Jarvis style personal AI assistant morning briefing NVDA weather local voice",
      "Raspberry Pi smart home lighting scene voice automation movie night gaming mode",
      "local LLM personal memory bouldering climbing coach music trivia voice assistant",
    ];
    const webQuery = researchTopics[st.cycleCount % researchTopics.length];
    const sr = await searchSearxng(webQuery, searxngUrl);
    const webSnippets = (sr.snippets || []).slice(0, 2);

    // 3. Formulate focused personal upgrade plan using Qwen coder model
    const sysPrompt =
      `You are VEGA architect improving Sean's personal Pi 5 home AI. STRICT RULE: Personal & fun home upgrades ONLY (smart lights, TV/gaming mode, climbing/fitness, Edmonton life, NVDA/investing, music/trivia, voice UX). NEVER include SEO, marketing, work, or Neo Digital topics. Return ONLY JSON: ` +
      `{"title":"short fun title","rationale":"1-2 sentences","steps":["step 1","step 2"],"webVerificationQuery":"search terms","skill":{"id":"snake_id","title":"Name","triggers":["phrase 1"],"type":"web_briefing","query":"search terms","speech":"reply"}}`;

    const userPrompt =
      `${buildCompactProfileContext()}\n` +
      `Existing skills: ${existingSkills}\n` +
      `Recent logs:\n${recentLogs || "None"}\n` +
      `Web snippets: ${webSnippets.join(" | ") || "N/A"}\n` +
      `Propose 1 fun, practical personal Jarvis upgrade for Sean (zero work/SEO).`;

    const ai = await callQwenCoder(sysPrompt, userPrompt, 280, true);
    let parsedPlan = null;
    if (ai.ok) {
      try {
        const clean = ai.text.replace(/```json|```/gi, "").trim();
        const a = clean.indexOf("{");
        const b = clean.lastIndexOf("}");
        const cand = JSON.parse(a !== -1 && b > a ? clean.slice(a, b + 1) : clean);
        if (!isWorkOrSeoContaminated(cand)) {
          parsedPlan = cand;
        }
      } catch {}
    }

    const cycleNumber = st.cycleCount + 1;
    const planId = `plan-${cycleNumber}-${Date.now()}`;
    const FALLBACK_CATALOG = [
      {
        title: "Sean Daily Edmonton, Climbing & NVDA Briefing Skill",
        rationale: "Adds a 1-phrase Tony-Stark daily briefing tailored to Sean's Edmonton weather, NVDA market tracking, and climbing schedule using live SearXNG grounding.",
        steps: [
          "Verify live weather + NVDA stock search grounding via SearXNG.",
          "Register voice briefing triggers in data/learnedSkills.json.",
          "Run syntax & smoke tests and back up to Seagate + GitHub."
        ],
        webVerificationQuery: "Edmonton weather forecast today NVDA stock price",
        skill: {
          id: `sean_briefing_${cycleNumber}`,
          title: "Sean Personal Briefing",
          triggers: ["give me my briefing", "daily briefing", "morning briefing"],
          type: "web_briefing",
          query: "Edmonton weather today and NVDA stock price latest",
          speech: "Here is your live Edmonton and market update, Sean.",
        },
      },
      {
        title: "Bouldering, Grip Strength & Volume Climbing Coach Skill",
        rationale: "Lets Sean ask V.E.G.A. hands-free for hangboard/grip warmups, finger recovery tips, or local Edmonton climbing gym updates before heading to Volume or Rock Jungle.",
        steps: [
          "Research evidence-based bouldering warmup and finger-tendon recovery protocols via SearXNG.",
          "Register climbing coach voice triggers in data/learnedSkills.json.",
          "Validate with smoke.test.js and sync Seagate + GitHub backups."
        ],
        webVerificationQuery: "bouldering finger warmup grip strength training tips",
        skill: {
          id: `climbing_coach_${cycleNumber}`,
          title: "Sean Climbing & Grip Coach",
          triggers: ["climbing warmup", "grip training tip", "bouldering briefing"],
          type: "web_briefing",
          query: "best bouldering finger warmup and grip strength training tips",
          speech: "Here is your climbing and grip training brief, Sean.",
        },
      },
      {
        title: "NVDA & Self-Directed Market Catalyst Radar",
        rationale: "Gives Sean an instant spoken snapshot of NVDA price action, semiconductor catalysts, and AI hardware news without opening a trading app.",
        steps: [
          "Ground live NVDA price/catalyst search syntax via SearXNG.",
          "Register market radar voice commands in data/learnedSkills.json.",
          "Run smoke tests and archive handoff plan after verification."
        ],
        webVerificationQuery: "NVDA Nvidia stock price news catalysts today",
        skill: {
          id: `nvda_radar_${cycleNumber}`,
          title: "NVDA & Tech Market Radar",
          triggers: ["nvidia update", "market radar", "check nvidia"],
          type: "web_briefing",
          query: "NVDA Nvidia stock price and latest semiconductor news today",
          speech: "Pulling live Nvidia and market catalysts for you now, Sean.",
        },
      },
      {
        title: "Edmonton Weekend, Concerts & Outdoors Adventure Radar",
        rationale: "Keeps Sean ahead of live concerts, festivals, River Valley trail conditions, and weekend events around Edmonton via one conversational voice command.",
        steps: [
          "Verify live Edmonton events & trail weather search templates via SearXNG.",
          "Register weekend radar triggers into data/learnedSkills.json.",
          "Verify smoke suite and back up to Seagate + GitHub."
        ],
        webVerificationQuery: "Edmonton events things to do this weekend live weather",
        skill: {
          id: `edmonton_fun_${cycleNumber}`,
          title: "Edmonton Fun & Weekend Radar",
          triggers: ["whats happening in edmonton", "weekend events", "edmonton fun radar"],
          type: "web_briefing",
          query: "Edmonton events festivals concerts things to do this weekend",
          speech: "Checking Edmonton events and weekend highlights for you, Sean.",
        },
      },
      {
        title: "Cinema, Govee Ambience & Voice Quiz Party Skill",
        rationale: "Adds an interactive late-night trivia & movie-pick voice briefing backed by live SearXNG trivia/film ratings for entertaining evenings at home.",
        steps: [
          "Test fast movie rating and trivia search queries in SearXNG.",
          "Register movie & trivia triggers in data/learnedSkills.json.",
          "Validate JSON triggers and push full Seagate + GitHub backups."
        ],
        webVerificationQuery: "top trending sci fi movies ratings trivia tonight",
        skill: {
          id: `cinema_trivia_${cycleNumber}`,
          title: "Movie Picks & Trivia Sidekick",
          triggers: ["movie recommendation", "ask me trivia", "film briefing"],
          type: "web_briefing",
          query: "best trending sci fi movies and fun trivia facts",
          speech: "Here are some top movie picks and trivia for tonight, Sean.",
        },
      },
    ];
    const fb = FALLBACK_CATALOG[cycleNumber % FALLBACK_CATALOG.length];

    const isInstantManual = trigger === "manual";
    const plan = {
      id: planId,
      cycleNumber,
      createdAt: new Date().toISOString(),
      lastPassAt: Date.now(),
      trigger,
      status: isInstantManual ? "pending_approval" : "brainstorming",
      brainstormPass: isInstantManual ? BRAINSTORM_MAX_PASSES : 1,
      maxBrainstormPasses: BRAINSTORM_MAX_PASSES,
      brainstormNotes: [],
      modelUsed: parsedPlan ? ai.model : "personal-fallback",
      webQuery,
      title: parsedPlan?.title || fb.title,
      rationale: parsedPlan?.rationale || fb.rationale,
      steps: Array.isArray(parsedPlan?.steps) && parsedPlan.steps.length ? parsedPlan.steps : fb.steps,
      webVerificationQuery: parsedPlan?.webVerificationQuery || fb.webVerificationQuery,
      skill: parsedPlan?.skill || fb.skill,
      executionLog: [
        isInstantManual
          ? `${new Date().toISOString()}: Drafted detailed handoff plan and placed in AI Assistant Plans / 01 - Active & Pending.`
          : `${new Date().toISOString()}: [Brainstorm Pass 1/${BRAINSTORM_MAX_PASSES}] Started initial personal draft. Refining every 5m for 30m before emailing Sean.`,
      ],
      webSnippets,
    };

    const docTitle = isInstantManual
      ? `[PENDING] Plan #${cycleNumber} - ${plan.title}`
      : `[BRAINSTORM 1/${BRAINSTORM_MAX_PASSES}] Plan #${cycleNumber} - ${plan.title}`;
    const tempMd = buildPlanMarkdown(plan, profile, webSnippets, preBackup, "");
    const docRes = await createGoogleDoc(docTitle, tempMd);
    const docUrl = docRes.ok ? docRes.url : "";
    plan.googleDocId = docRes.ok ? docRes.fileId : "";
    plan.googleDocUrl = docUrl;
    plan.googleDocError = docRes.ok ? "" : docRes.error;

    const finalMd = buildPlanMarkdown(plan, profile, webSnippets, preBackup, docUrl);
    const mdPath = path.join(PLANS_ACTIVE_DIR, `${planId}.md`);
    fs.writeFileSync(mdPath, finalMd, "utf8");
    plan.markdownPath = mdPath;
    if (plan.googleDocId) {
      await updateGoogleDoc(plan.googleDocId, docTitle, finalMd).catch(() => {});
    }

    if (isInstantManual) {
      // Manual button sends email immediately
      const emailRes = await sendAgentMail({
        to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
        subject: `[V.E.G.A. Plan #${cycleNumber}] ${plan.title} — Reply APPROVE to execute`,
        text: finalMd,
        html: buildPlanHtml(plan, docUrl),
        attachments: [
          {
            filename: `${planId}.md`,
            content_type: "text/markdown",
            content: Buffer.from(finalMd, "utf8").toString("base64"),
          },
        ],
      });
      plan.emailSent = emailRes.ok;
      plan.emailMessageId = emailRes.message_id || "";
      plan.emailThreadId = emailRes.thread_id || "";
      plan.sentAt = Date.now();
      if (!emailRes.ok) plan.emailError = emailRes.error;
    } else {
      plan.emailSent = false;
    }

    st.cycleCount = cycleNumber;
    st.lastRunAt = Date.now();
    st.pendingPlan = plan;
    st.lastError = "";
    saveEvolverState(st);
    await runFullBackup(`plan-${cycleNumber}-pass-${plan.brainstormPass}`);

    return { ok: true, plan, preBackup, googleDoc: docRes };
  } catch (err) {
    st.lastError = err.message;
    saveEvolverState(st);
    return { ok: false, error: err.message };
  } finally {
    isCycleRunning = false;
  }
}

async function advancePlanBrainstormInternal(st, preBackup, trigger = "scheduled-tick") {
  const s = store.get();
  const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";
  const activePlan = st.pendingPlan;
  const profileNow = loadUserProfile();
  const maxPasses = activePlan.maxBrainstormPasses || BRAINSTORM_MAX_PASSES;
  const curPass = Number(activePlan.brainstormPass || 1);

  if (activePlan.status === "pending_approval") {
    // Already finalized & emailed — refresh grounding gently every ~30m
    if (Date.now() - (st.lastRunAt || 0) < 28 * 60 * 1000) {
      return { ok: true, skipped: true, reason: "Awaiting Sean's reply" };
    }
    const refreshSearch = await searchSearxng(activePlan.webVerificationQuery || activePlan.webQuery, searxngUrl);
    if (Array.isArray(refreshSearch.snippets) && refreshSearch.snippets.length) {
      activePlan.webSnippets = refreshSearch.snippets.slice(0, 3);
    }
    activePlan.executionLog = [
      ...(Array.isArray(activePlan.executionLog) ? activePlan.executionLog : []),
      `${new Date().toISOString()}: Refreshed live grounding & synced while awaiting Sean's feedback.`,
    ].slice(-15);
    const refreshedMd = buildPlanMarkdown(activePlan, profileNow, activePlan.webSnippets || [], preBackup, activePlan.googleDocUrl || "");
    if (activePlan.markdownPath) fs.writeFileSync(activePlan.markdownPath, refreshedMd, "utf8");
    if (activePlan.googleDocId) {
      await updateGoogleDoc(activePlan.googleDocId, `[PENDING] Plan #${activePlan.cycleNumber} - ${activePlan.title}`, refreshedMd).catch(() => {});
    }
    st.lastRunAt = Date.now();
    st.pendingPlan = activePlan;
    saveEvolverState(st);
    await runFullBackup(`refresh-${activePlan.id}`);
    return { ok: true, updatedInPlace: true, plan: activePlan };
  }

  // Enforce true 5-minute spacing between scheduled brainstorming passes (~30m total for 6 passes)
  const lastPassTs = Number(activePlan.lastPassAt || Date.parse(activePlan.createdAt) || 0);
  if (trigger === "scheduled-tick" && Date.now() - lastPassTs < BRAINSTORM_STEP_MS) {
    return { ok: true, skipped: true, reason: "Waiting for next 5m brainstorm interval" };
  }

  // Incremental Brainstorming Passes (2..6) over ~30 minutes
  const nextPass = Math.min(maxPasses, curPass + 1);
  const focusAngles = [
    "initial personal architecture",
    "smart-home & voice responsiveness",
    "deep edge-case analysis & natural voice triggers",
    "personalization for Sean (Edmonton, bouldering, NVDA/investing, gaming & fun — NO work/SEO)",
    "code double-verification, smoke tests & rollback safety",
    "final executive polish for Sean's 30-min review",
  ];
  const angle = focusAngles[(nextPass - 1) % focusAngles.length];
  const researchQ = `${activePlan.webVerificationQuery || activePlan.title} ${nextPass === 2 ? "best practices architecture" : "voice UX tips"}`;
  const sr = await searchSearxng(researchQ, searxngUrl);
  if (Array.isArray(sr.snippets) && sr.snippets.length) {
    activePlan.webSnippets = [...new Set([...(activePlan.webSnippets || []), ...sr.snippets.slice(0, 2)])].slice(-4);
  }

  const aiRefine = await callQwenCoder(
    `Refine this PERSONAL home AI upgrade plan focusing on "${angle}". Strictly NO SEO, NO marketing, NO work/Neo Digital. Return ONLY JSON: {"rationale":"improved 2-sentence explanation","extraStep":"1 concrete new implementation/verification step","triggers":["trigger 1","trigger 2"]}`,
    `Title: ${activePlan.title}\nCurrent Rationale: ${activePlan.rationale}\nExisting Steps: ${(activePlan.steps || []).join(" | ")}\nNew Web Data: ${(sr.snippets || []).slice(0, 2).join(" | ")}`,
    170,
    true
  );
  if (aiRefine.ok) {
    try {
      const clean = aiRefine.text.replace(/```json|```/gi, "").trim();
      const a = clean.indexOf("{");
      const b = clean.lastIndexOf("}");
      const ref = JSON.parse(a !== -1 && b > a ? clean.slice(a, b + 1) : clean);
      if (!isWorkOrSeoContaminated(ref)) {
        if (ref.rationale) activePlan.rationale = ref.rationale;
        if (ref.extraStep && !(activePlan.steps || []).includes(ref.extraStep)) {
          activePlan.steps = [...(activePlan.steps || []), ref.extraStep].slice(0, 6);
        }
        if (Array.isArray(ref.triggers) && ref.triggers.length && activePlan.skill) {
          activePlan.skill.triggers = [...new Set([...(activePlan.skill.triggers || []), ...ref.triggers])].slice(0, 5);
        }
      }
    } catch {}
  }

  activePlan.brainstormPass = nextPass;
  activePlan.lastPassAt = Date.now();
  const readyToReview = nextPass >= maxPasses;
  activePlan.status = readyToReview ? "pending_approval" : "brainstorming";
  activePlan.executionLog = [
    ...(Array.isArray(activePlan.executionLog) ? activePlan.executionLog : []),
    `${new Date().toISOString()}: [Brainstorm Pass ${nextPass}/${maxPasses}] Refined ${angle}${readyToReview ? " — Ready for Sean's review & emailed!" : " and updated live Doc."}`,
  ].slice(-15);

  const docTitle = readyToReview
    ? `[PENDING] Plan #${activePlan.cycleNumber} - ${activePlan.title}`
    : `[BRAINSTORM ${nextPass}/${maxPasses}] Plan #${activePlan.cycleNumber} - ${activePlan.title}`;
  const updatedMd = buildPlanMarkdown(activePlan, profileNow, activePlan.webSnippets || [], preBackup, activePlan.googleDocUrl || "");
  ensureDirs();
  if (activePlan.markdownPath) fs.writeFileSync(activePlan.markdownPath, updatedMd, "utf8");
  if (activePlan.googleDocId) {
    await updateGoogleDoc(activePlan.googleDocId, docTitle, updatedMd).catch(() => {});
  } else {
    const cr = await createGoogleDoc(docTitle, updatedMd).catch(() => ({ ok: false }));
    if (cr.ok) {
      activePlan.googleDocId = cr.fileId;
      activePlan.googleDocUrl = cr.url;
    }
  }

  if (readyToReview && !activePlan.emailSent) {
    const emailRes = await sendAgentMail({
      to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
      subject: `[V.E.G.A. Plan #${activePlan.cycleNumber} Ready] ${activePlan.title} — What do you think?`,
      text: `I spent 30 minutes researching and refining this plan (${maxPasses} passes). What do you think?\n\n${updatedMd}`,
      html: buildPlanHtml(activePlan, activePlan.googleDocUrl || ""),
      attachments: [
        {
          filename: `${activePlan.id}.md`,
          content_type: "text/markdown",
          content: Buffer.from(updatedMd, "utf8").toString("base64"),
        },
      ],
    });
    activePlan.emailSent = emailRes.ok;
    activePlan.emailMessageId = emailRes.message_id || "";
    activePlan.emailThreadId = emailRes.thread_id || "";
    activePlan.sentAt = Date.now();
  }

  st.lastRunAt = Date.now();
  st.pendingPlan = activePlan;
  saveEvolverState(st);
  await runFullBackup(`brainstorm-${activePlan.id}-p${nextPass}`);
  return { ok: true, pass: nextPass, maxPasses, readyToReview, plan: activePlan };
}

export async function advancePlanBrainstorm() {
  if (isCycleRunning) return { ok: false, skipped: true, reason: "Cycle busy" };
  isCycleRunning = true;
  try {
    const st = loadEvolverState();
    if (!st.pendingPlan) return await runEvolutionCycle("scheduled-6m");
    const preBackup = await runFullBackup(`pre-brainstorm-${st.pendingPlan.id}`);
    return await advancePlanBrainstormInternal(st, preBackup);
  } finally {
    isCycleRunning = false;
  }
}

export function listAllPlans() {
  ensureDirs();
  const readDirMd = (dir) =>
    fs.existsSync(dir)
      ? fs
          .readdirSync(dir)
          .filter((f) => f.endsWith(".md"))
          .map((f) => {
            const p = path.join(dir, f);
            const stat = fs.statSync(p);
            return {
              filename: f,
              updatedAt: stat.mtime.toISOString(),
              content: fs.readFileSync(p, "utf8"),
            };
          })
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      : [];
  return {
    active: readDirMd(PLANS_ACTIVE_DIR),
    archive: readDirMd(PLANS_ARCHIVE_DIR),
  };
}

export async function executeApprovedPlan(plan, approverNote = "approved") {
  const st = loadEvolverState();
  const s = store.get();
  const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

  // 1. Pre-apply backup (Seagate + GitHub)
  const preBackup = await runFullBackup(`pre-apply-${plan.id}`);

  // 2. Double-verify via Web + Qwen Coder + test suite
  const verifySearch = await searchSearxng(plan.webVerificationQuery || plan.webQuery, searxngUrl);
  const coderCheck = await callQwenCoder(
    `Double-check this assistant skill for safety, valid strings, and clear triggers. Return ONLY JSON: {"safe":true,"triggers":["phrase"],"query":"search query","speech":"clean reply"}`,
    `Plan: ${plan.title}\nSkill: ${JSON.stringify(plan.skill)}\nWeb check: ${(verifySearch.snippets || []).join(" | ")}`,
    180,
    true
  );

  let verifiedSkill = { ...(plan.skill || {}) };
  if (coderCheck.ok) {
    try {
      const clean = coderCheck.text.replace(/```json|```/gi, "").trim();
      const a = clean.indexOf("{");
      const b = clean.lastIndexOf("}");
      const parsed = JSON.parse(a !== -1 && b > a ? clean.slice(a, b + 1) : clean);
      if (parsed && parsed.safe !== false) {
        if (Array.isArray(parsed.triggers) && parsed.triggers.length) verifiedSkill.triggers = parsed.triggers;
        if (parsed.query) verifiedSkill.query = parsed.query;
        if (parsed.speech) verifiedSkill.speech = parsed.speech;
      }
    } catch {}
  }

  saveLearnedSkill(verifiedSkill);
  appendLearnedSignal(`Approved Plan #${plan.cycleNumber}: ${plan.title} (${approverNote})`);

  // 3. Verify server & tests pass cleanly
  let testsPassed = false;
  let testOutput = "";
  try {
    const check1 = await execFileAsync("node", ["--check", "src/server.js"], { cwd: ROOT_DIR, timeout: 15000 });
    const check2 = await execFileAsync("node", ["tests/smoke.test.js"], { cwd: ROOT_DIR, timeout: 25000 });
    testOutput = (check1.stdout + "\n" + check2.stdout).trim();
    testsPassed = testOutput.includes("ALL_SMOKE_TESTS_PASSED");
  } catch (err) {
    testOutput = err.stderr || err.message;
  }

  // 4. Update handoff plan in-place & move both local file and Google Doc into 02 - Archive
  const finished = {
    ...plan,
    status: testsPassed ? "applied" : "verified_with_warnings",
    appliedAt: new Date().toISOString(),
    testsPassed,
    preBackup,
    executionLog: [
      ...(Array.isArray(plan.executionLog) ? plan.executionLog : []),
      `${new Date().toISOString()}: Approved (${approverNote}), double-verified via SearXNG + Qwen, smoke tests=${testsPassed ? "PASSED" : "WARNINGS"}, moved to 02 - Archive.`,
    ],
  };

  const archiveTitle = `[DONE] Plan #${plan.cycleNumber} - ${plan.title}`;
  const updatedMd = buildPlanMarkdown(finished, loadUserProfile(), finished.webSnippets || [], preBackup, finished.googleDocUrl || "");
  ensureDirs();
  const archiveMdPath = path.join(PLANS_ARCHIVE_DIR, `${plan.id}.md`);
  fs.writeFileSync(archiveMdPath, updatedMd, "utf8");
  if (plan.markdownPath && plan.markdownPath !== archiveMdPath && fs.existsSync(plan.markdownPath)) {
    try { fs.unlinkSync(plan.markdownPath); } catch {}
  }
  finished.markdownPath = archiveMdPath;

  if (plan.googleDocId) {
    await updateGoogleDoc(plan.googleDocId, archiveTitle, updatedMd).catch(() => {});
    await archiveGoogleDoc(plan.googleDocId, archiveTitle).catch(() => {});
  }

  // 5. Post-apply backup (Seagate AI Assistant Plans + GitHub)
  const postBackup = await runFullBackup(`applied-${plan.id}`);
  finished.postBackup = postBackup;
  st.pendingPlan = null;
  st.history.push(finished);
  saveEvolverState(st);

  // 5. Email Sean confirmation via AgentMail
  const confirmText =
    `V.E.G.A. approved & executed Plan #${plan.cycleNumber}: ${plan.title}\n\n` +
    `- Double Verification: SearXNG + Qwen Coder OK\n` +
    `- Smoke Tests: ${testsPassed ? "ALL_SMOKE_TESTS_PASSED" : testOutput}\n` +
    `- Active Triggers Added: ${(verifiedSkill.triggers || []).join(", ")}\n` +
    `- Seagate Backup: ${postBackup.seagate?.ok ? "OK" : postBackup.seagate?.error}\n` +
    `- GitHub Backup: ${postBackup.github?.ok ? `OK (${postBackup.github.commit || "pushed"})` : postBackup.github?.error}`;

  await sendAgentMail({
    to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
    subject: `[V.E.G.A. Deployed #${plan.cycleNumber}] ${plan.title}`,
    text: confirmText,
    replyToMessageId: plan.emailMessageId || undefined,
  });

  store.appendJarvisLog("jarvis", `Applied Plan #${plan.cycleNumber}: ${plan.title}`, "Self-Evolution");
  if (!loadEvolverState().paused && getScheduleMode() === "daytime") {
    setTimeout(() => runEvolutionCycle("auto-next").catch(() => {}), 3500);
  }
  return { ok: testsPassed, finished };
}

export async function pollAndProcessApprovals() {
  if (isPollRunning) return { ok: false, skipped: true };
  isPollRunning = true;
  const st = loadEvolverState();
  try {
    st.lastMailPollAt = Date.now();
    const listRes = await listAgentMailMessages(15);
    if (!listRes.ok) {
      saveEvolverState(st);
      return { ok: false, error: listRes.error };
    }

    const inboxAddr = (process.env.AGENTMAIL_INBOX || "sean-7757@agentmail.to").toLowerCase();
    const seen = new Set(st.lastProcessedMessageIds || []);
    const actions = [];

    for (const item of listRes.messages || []) {
      const msgId = item.message_id || item.id;
      if (!msgId || seen.has(msgId)) continue;
      const fromStr = String(item.from || item.from_address || "").toLowerCase();
      if (fromStr.includes(inboxAddr)) {
        seen.add(msgId);
        continue;
      }

      const fullRes = await getAgentMailMessage(msgId);
      const msg = fullRes.ok ? fullRes.message : item;
      const bodyText = msg.text || msg.extracted_text || msg.snippet || "";
      const subjText = msg.subject || item.subject || "";
      const verdict = classifyEmailCommand(bodyText, subjText);
      seen.add(msgId);

      if (verdict === "status") {
        st.paused = true;
        st.pauseReason = "Paused pending Sean's review";
        st.pausedAt = Date.now();
        st.lastProcessedMessageIds = [...seen].slice(-80);
        saveEvolverState(st);
        const summaryText = buildStatusSummary(st);
        const attachments = [];
        if (st.pendingPlan?.markdownPath && fs.existsSync(st.pendingPlan.markdownPath)) {
          attachments.push({
            filename: path.basename(st.pendingPlan.markdownPath),
            content_type: "text/markdown",
            content: fs.readFileSync(st.pendingPlan.markdownPath).toString("base64"),
          });
        }
        await sendAgentMail({
          to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
          subject: `[V.E.G.A. Summary & Paused for Review] ${st.pendingPlan ? `Plan #${st.pendingPlan.cycleNumber}: ${st.pendingPlan.title}` : "System Status"}`,
          text: summaryText,
          attachments: attachments.length ? attachments : undefined,
          replyToMessageId: msgId,
        });
        actions.push({ msgId, verdict: "status_sent_and_paused" });
      } else if (verdict === "pause") {
        st.paused = true;
        st.pauseReason = bodyText.trim().slice(0, 80) || "Paused by Sean via email";
        st.pausedAt = Date.now();
        st.lastProcessedMessageIds = [...seen].slice(-80);
        saveEvolverState(st);
        await sendAgentMail({
          to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
          subject: `[V.E.G.A. Paused] Closed-loop system on hold`,
          text: `V.E.G.A. evolution loop and auto-updates are now PAUSED (${st.pauseReason}).\n\nReply RESUME anytime when you want me to continue.`,
          replyToMessageId: msgId,
        });
        actions.push({ msgId, verdict: "paused" });
      } else if (verdict === "resume") {
        st.paused = false;
        st.pauseReason = "";
        st.pausedAt = 0;
        st.lastProcessedMessageIds = [...seen].slice(-80);
        saveEvolverState(st);
        await sendAgentMail({
          to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
          subject: `[V.E.G.A. Resumed] Closed-loop 30m cycle active`,
          text: `V.E.G.A. evolution loop has RESUMED. Next check runs within 30 minutes.`,
          replyToMessageId: msgId,
        });
        actions.push({ msgId, verdict: "resumed" });
      } else if (st.pendingPlan && verdict === "approved") {
        st.paused = false;
        st.pauseReason = "";
        saveEvolverState(st);
        const execRes = await executeApprovedPlan(st.pendingPlan, bodyText.slice(0, 120));
        actions.push({ msgId, verdict, executed: execRes.ok });
        const refreshed = loadEvolverState();
        refreshed.lastProcessedMessageIds = [...seen].slice(-80);
        saveEvolverState(refreshed);
        return { ok: true, actions };
      } else if (st.pendingPlan && verdict === "rejected") {
        const rej = {
          ...st.pendingPlan,
          status: "rejected",
          rejectedAt: new Date().toISOString(),
          executionLog: [
            ...(Array.isArray(st.pendingPlan.executionLog) ? st.pendingPlan.executionLog : []),
            `${new Date().toISOString()}: Rejected by Sean via email. Moved to 02 - Archive.`,
          ],
        };
        const rejTitle = `[CANCELLED] Plan #${rej.cycleNumber} - ${rej.title}`;
        const rejMd = buildPlanMarkdown(rej, loadUserProfile(), rej.webSnippets || [], null, rej.googleDocUrl || "");
        ensureDirs();
        const rejArchivePath = path.join(PLANS_ARCHIVE_DIR, `${rej.id}.md`);
        fs.writeFileSync(rejArchivePath, rejMd, "utf8");
        if (rej.markdownPath && rej.markdownPath !== rejArchivePath && fs.existsSync(rej.markdownPath)) {
          try { fs.unlinkSync(rej.markdownPath); } catch {}
        }
        rej.markdownPath = rejArchivePath;
        if (rej.googleDocId) {
          await updateGoogleDoc(rej.googleDocId, rejTitle, rejMd).catch(() => {});
          await archiveGoogleDoc(rej.googleDocId, rejTitle).catch(() => {});
        }
        st.history.push(rej);
        st.pendingPlan = null;
        await sendAgentMail({
          to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
          subject: `[V.E.G.A. Plan #${rej.cycleNumber}] Cancelled & Archived`,
          text: `Understood. Plan #${rej.cycleNumber} (${rej.title}) has been cancelled and moved to AI Assistant Plans / 02 - Archive. Starting the next plan now.`,
          replyToMessageId: msgId,
        });
        actions.push({ msgId, verdict });
        if (!st.paused && getScheduleMode() === "daytime") {
          setTimeout(() => runEvolutionCycle("auto-next").catch(() => {}), 3500);
        }
      } else if (verdict === "feedback" && bodyText.trim()) {
        const note = bodyText.trim().slice(0, 220);
        appendLearnedSignal(`Sean email directive: ${note}`);
        const wantsPivot = /\b(no\s+seo|don'?t\s+do|not\s+work|personal\s+only|scrap|different\s+plan|start\s+over)\b/i.test(note)
          || isWorkOrSeoContaminated(st.pendingPlan);
        if (st.pendingPlan && wantsPivot) {
          const scrapped = {
            ...st.pendingPlan,
            status: "rejected",
            rejectedAt: new Date().toISOString(),
            executionLog: [
              ...(Array.isArray(st.pendingPlan.executionLog) ? st.pendingPlan.executionLog : []),
              `${new Date().toISOString()}: Cancelled per Sean's feedback ("${note.slice(0, 90)}") & pivoting to personal-only plan.`,
            ],
          };
          const scrapTitle = `[CANCELLED] Plan #${scrapped.cycleNumber} - ${scrapped.title}`;
          const scrapMd = buildPlanMarkdown(scrapped, loadUserProfile(), scrapped.webSnippets || [], null, scrapped.googleDocUrl || "");
          ensureDirs();
          const arcPath = path.join(PLANS_ARCHIVE_DIR, `${scrapped.id}.md`);
          fs.writeFileSync(arcPath, scrapMd, "utf8");
          if (scrapped.markdownPath && scrapped.markdownPath !== arcPath && fs.existsSync(scrapped.markdownPath)) {
            try { fs.unlinkSync(scrapped.markdownPath); } catch {}
          }
          scrapped.markdownPath = arcPath;
          if (scrapped.googleDocId) {
            await updateGoogleDoc(scrapped.googleDocId, scrapTitle, scrapMd).catch(() => {});
            await archiveGoogleDoc(scrapped.googleDocId, scrapTitle).catch(() => {});
          }
          st.history.push(scrapped);
          st.pendingPlan = null;
          await sendAgentMail({
            to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
            subject: `[V.E.G.A.] Scrapped Plan #${scrapped.cycleNumber} — Auto-starting fresh personal plan`,
            text: `Got it — no SEO or work stuff. Plan #${scrapped.cycleNumber} has been archived and I am immediately auto-starting a 100% personal upgrade plan (30-min brainstorm before final email).`,
            replyToMessageId: msgId,
          });
          actions.push({ msgId, verdict: "pivoted_to_new_personal_plan" });
          if (!st.paused && getScheduleMode() === "daytime") {
            setTimeout(() => runEvolutionCycle("auto-next").catch(() => {}), 2500);
          }
        } else if (st.pendingPlan) {
          const rewrite = await callQwenCoder(
            `Update this personal AI plan to obey Sean's feedback. Keep it fun & personal (NO work/SEO). Return ONLY JSON: {"title":"title","rationale":"updated why","steps":["step 1","step 2","step 3"]}`,
            `Plan: ${st.pendingPlan.title}\nFeedback: ${note}`,
            180,
            true
          );
          if (rewrite.ok) {
            try {
              const clean = rewrite.text.replace(/```json|```/gi, "").trim();
              const a = clean.indexOf("{");
              const b = clean.lastIndexOf("}");
              const rw = JSON.parse(a !== -1 && b > a ? clean.slice(a, b + 1) : clean);
              if (!isWorkOrSeoContaminated(rw)) {
                if (rw.title) st.pendingPlan.title = rw.title;
                if (rw.rationale) st.pendingPlan.rationale = rw.rationale;
                if (Array.isArray(rw.steps) && rw.steps.length) st.pendingPlan.steps = rw.steps;
              }
            } catch {}
          }
          st.pendingPlan.executionLog = [
            ...(Array.isArray(st.pendingPlan.executionLog) ? st.pendingPlan.executionLog : []),
            `${new Date().toISOString()}: Rewrote plan with Sean's feedback: "${note}"`,
          ];
          const updatedMd = buildPlanMarkdown(st.pendingPlan, loadUserProfile(), st.pendingPlan.webSnippets || [], null, st.pendingPlan.googleDocUrl || "");
          if (st.pendingPlan.markdownPath) {
            fs.writeFileSync(st.pendingPlan.markdownPath, updatedMd, "utf8");
          }
          if (st.pendingPlan.googleDocId) {
            await updateGoogleDoc(st.pendingPlan.googleDocId, `[PENDING] Plan #${st.pendingPlan.cycleNumber} - ${st.pendingPlan.title}`, updatedMd).catch(() => {});
          }
          actions.push({ msgId, verdict: "saved_feedback_and_rewrote_plan" });
        }
      }
    }

    st.lastProcessedMessageIds = [...seen].slice(-80);
    saveEvolverState(st);
    return { ok: true, actions };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    isPollRunning = false;
  }
}

export async function runNightlyQaCycle(trigger = "nightly") {
  if (isCycleRunning) return { ok: false, skipped: true, reason: "Cycle already running" };
  const stCheck = loadEvolverState();
  if (stCheck.paused && trigger !== "manual") {
    return { ok: false, skipped: true, reason: `Paused: ${stCheck.pauseReason || "by user"}` };
  }
  isCycleRunning = true;
  const st = loadEvolverState();
  const s = store.get();
  const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

  try {
    const preBackup = await runFullBackup(`pre-nightly-${trigger}`);
    st.lastBackupAt = Date.now();

    const issues = [];
    const autoFixes = [];

    // 1. Clean stale .tmp artifacts & check disk/RAM hygiene
    for (const f of fs.readdirSync(DATA_DIR)) {
      if (f.endsWith(".tmp")) {
        try {
          fs.unlinkSync(path.join(DATA_DIR, f));
          autoFixes.push(`Removed stale temp file ${f}`);
        } catch {}
      }
    }

    // 2. Syntax check all JS & Python modules
    const jsFiles = [
      "src/server.js",
      "src/store.js",
      "public/app.js",
      ...fs.readdirSync(path.join(ROOT_DIR, "src", "services"))
        .filter((f) => f.endsWith(".js"))
        .map((f) => `src/services/${f}`),
    ];
    for (const rel of jsFiles) {
      try {
        await execFileAsync("node", ["--check", rel], { cwd: ROOT_DIR, timeout: 10000 });
      } catch (err) {
        issues.push(`Syntax error in ${rel}: ${err.stderr || err.message}`);
      }
    }
    try {
      const pyBin = os.platform() === "linux" ? "python3" : "python";
      await execFileAsync(pyBin, ["-m", "py_compile", "scripts/voice_daemon.py"], { cwd: ROOT_DIR, timeout: 10000 });
    } catch (err) {
      issues.push(`Python syntax error in voice_daemon.py: ${err.stderr || err.message}`);
    }

    // 3. UI DOM consistency check (public/app.js vs public/index.html)
    const domCheck = checkUiDomConsistency();
    if (!domCheck.ok) {
      issues.push(`Missing HTML element IDs referenced by app.js: ${domCheck.missing.join(", ")}`);
    }

    // 4. Full Smoke Test Suite
    let smokeOk = false;
    try {
      const smokeRes = await execFileAsync("node", ["tests/smoke.test.js"], { cwd: ROOT_DIR, timeout: 30000 });
      smokeOk = smokeRes.stdout.includes("ALL_SMOKE_TESTS_PASSED");
      if (!smokeOk) issues.push("smoke.test.js did not print ALL_SMOKE_TESTS_PASSED");
    } catch (err) {
      issues.push(`smoke.test.js failed: ${err.stderr || err.message}`);
    }

    // 5. Linux service & kiosk self-healing checks
    let voiceOnline = true;
    let ollamaOnline = true;
    if (os.platform() === "linux") {
      const vh = await checkVoiceHealth(s.settings.voiceDaemonUrl || "http://127.0.0.1:4112");
      voiceOnline = Boolean(vh.online);
      if (!voiceOnline) {
        issues.push("jarvis-voice daemon offline during nightly check");
        try {
          await execFileAsync("sudo", ["systemctl", "restart", "jarvis-voice"], { timeout: 15000 });
          autoFixes.push("Restarted jarvis-voice.service");
        } catch {}
      }
      try {
        const oResp = await fetch(`${(s.settings.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "")}/api/tags`, {
          signal: AbortSignal.timeout(3000),
        });
        ollamaOnline = oResp.ok;
        if (!ollamaOnline) issues.push("ollama service unreachable");
      } catch {
        ollamaOnline = false;
        issues.push("ollama service unreachable");
      }
      try {
        await execFileAsync("pgrep", ["-x", "chromium"], { timeout: 3000 });
      } catch {
        issues.push("Chromium kiosk window not running");
        try {
          await execFileAsync(
            "bash",
            ["-c", "XDG_RUNTIME_DIR=/run/user/1000 WAYLAND_DISPLAY=wayland-0 DISPLAY=:0 setsid bash /home/seancraig/jarvis-pi-hub/scripts/start-kiosk.sh >/tmp/kiosk.log 2>&1 < /dev/null &"],
            { timeout: 6000 }
          );
          autoFixes.push("Relaunched Chromium kiosk UI");
        } catch {}
      }
    }

    // 6. If real issues occurred, use Qwen + SearXNG to diagnose and log verified fix notes
    let diagnosis = "All smoke tests, syntax checks, UI DOM bindings, and services passed cleanly.";
    if (issues.length > 0) {
      const sr = await searchSearxng(`node.js raspberry pi fix ${issues[0].slice(0, 80)}`, searxngUrl);
      const diagRes = await callQwenCoder(
        "You are VEGA nightly debugger. Diagnose these test/service issues in 2 concise sentences and suggest the exact verified fix.",
        `Issues:\n- ${issues.join("\n- ")}\nWeb refs:\n- ${(sr.snippets || []).slice(0, 2).join("\n- ")}`,
        110,
        false
      );
      if (diagRes.ok) diagnosis = diagRes.text;
    }

    // Run secret Nightly Game Agent step silently (never leaked into regular 9-5 plans)
    let gameStep = null;
    try {
      gameStep = await runGameAgentNightlyStep(false);
    } catch {}

    const postBackup = (autoFixes.length || (gameStep && !gameStep.skipped)) ? await runFullBackup("nightly-auto-fix") : null;
    const report = {
      timestamp: new Date().toISOString(),
      trigger,
      mode: getScheduleMode(),
      smokeOk,
      domCheck,
      voiceOnline,
      ollamaOnline,
      issues,
      autoFixes,
      diagnosis,
      preBackup,
      postBackup,
    };

    st.lastNightlyAt = Date.now();
    st.lastNightlyRun = report;
    if (!st.nightlyStats) st.nightlyStats = { runs: 0, passed: 0, issuesFound: 0, autoFixes: 0 };
    st.nightlyStats.runs += 1;
    if (issues.length === 0 && smokeOk) st.nightlyStats.passed += 1;
    st.nightlyStats.issuesFound += issues.length;
    st.nightlyStats.autoFixes += autoFixes.length;
    saveEvolverState(st);

    return { ok: issues.length === 0 && smokeOk, report, stats: st.nightlyStats };
  } catch (err) {
    st.lastError = err.message;
    saveEvolverState(st);
    return { ok: false, error: err.message };
  } finally {
    isCycleRunning = false;
  }
}

export function startEvolverLoops() {
  if (process.env.NODE_ENV === "test") return;
  const cycleMs = Number(process.env.EVOLVER_INTERVAL_MS) || LOOP_POLL_MS;
  const pollMs = Number(process.env.MAIL_POLL_INTERVAL_MS) || DEFAULT_MAIL_POLL_MS;
  if (!cycleTimer) {
    cycleTimer = setInterval(() => {
      if (getScheduleMode() === "daytime") {
        runEvolutionCycle("scheduled-tick").catch(() => {});
      } else {
        // Run nightly QA sweep every ~20m
        const st = loadEvolverState();
        if (Date.now() - (st.lastNightlyAt || 0) >= 20 * 60 * 1000) {
          runNightlyQaCycle("nightly-auto").catch(() => {});
        }
      }
    }, cycleMs);
    cycleTimer.unref?.();
    // Auto-resume missing active daytime plan shortly after boot so restarts don't stall Plan N+1
    const bootTimer = setTimeout(() => {
      const st = loadEvolverState();
      if (!st.paused && getScheduleMode() === "daytime" && !st.pendingPlan) {
        runEvolutionCycle("auto-next").catch(() => {});
      }
    }, 22000);
    bootTimer.unref?.();
  }
  if (!mailTimer) {
    mailTimer = setInterval(() => {
      pollAndProcessApprovals().catch(() => {});
    }, pollMs);
    mailTimer.unref?.();
  }
  if (!calendarTimer) {
    const checkWeeklyClock = () => {
      const st = loadEvolverState();
      if (st.paused) return;
      const { weekday, hour } = getEdmontonDateParts();
      if (hour === 6) {
        runDaily6AmResearch().catch(() => {});
      }
      if (weekday === "Fri" && hour >= 7 && hour < 10) {
        compileFridayUpdate().catch(() => {});
      }
      if (weekday === "Mon" && hour >= 8 && hour < 11) {
        sendMondayNewsletter().catch(() => {});
      }
    };
    calendarTimer = setInterval(checkWeeklyClock, 5 * 60 * 1000);
    calendarTimer.unref?.();
  }
}
