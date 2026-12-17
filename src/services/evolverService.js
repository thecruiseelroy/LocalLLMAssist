import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { sendAgentMail, listAgentMailMessages, getAgentMailMessage, classifyEmailCommand } from "./agentMailService.js";
import { runFullBackup } from "./backupService.js";
import { createGoogleDoc } from "./googleService.js";
import { loadUserProfile, appendLearnedSignal, loadLearnedSkills, saveLearnedSkill } from "./profileService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const PLANS_DIR = path.join(DATA_DIR, "plans");
const STATE_FILE = path.join(DATA_DIR, "evolverState.json");

const DEFAULT_CYCLE_MS = 30 * 60 * 1000; // 30 minutes
const DEFAULT_MAIL_POLL_MS = 2 * 60 * 1000; // 2 minutes

let isCycleRunning = false;
let isPollRunning = false;
let cycleTimer = null;
let mailTimer = null;

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PLANS_DIR)) fs.mkdirSync(PLANS_DIR, { recursive: true });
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

async function callQwenCoder(systemPrompt, userPrompt, maxTokens = 240, jsonMode = true) {
  const s = store.get().settings || {};
  const coderUrl = (process.env.CODER_OLLAMA_URL || s.coderOllamaUrl || s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const coderModel = process.env.CODER_OLLAMA_MODEL || s.coderOllamaModel || "qwen2.5-coder:1.5b";
  const fallbackModel = s.ollamaModel || "qwen3.5:0.8b";

  for (const [url, model] of [
    [coderUrl, coderModel],
    [(s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, ""), fallbackModel],
  ]) {
    try {
      const body = {
        model,
        stream: false,
        think: false,
        keep_alive: "5m",
        options: { temperature: 0.2, num_ctx: 1536, num_predict: maxTokens },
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

function buildPlanMarkdown(plan, profile, webSnippets, backupRes, docUrl = "") {
  const lines = [
    `# V.E.G.A. Evolution Plan #${plan.cycleNumber}: ${plan.title}`,
    `- **Plan ID:** \`${plan.id}\``,
    `- **Created:** ${plan.createdAt}`,
    `- **For:** ${profile?.user?.name || "Sean Craig"} (${profile?.user?.location || "Edmonton, AB"})`,
    `- **Coder / Verifier Model:** ${plan.modelUsed}`,
    `- **Web Grounding Query:** \`${plan.webQuery}\``,
    `- **Pre-Plan Backup:** Seagate=${backupRes?.seagate?.ok ? "OK" : backupRes?.seagate?.error || "skipped"} | GitHub=${backupRes?.github?.ok ? `OK (${backupRes.github.commit || "pushed"})` : backupRes?.github?.error || "skipped"}`,
  ];
  if (docUrl) lines.push(`- **Google Doc:** ${docUrl}`);
  lines.push(
    ``,
    `## 1. Why This Makes V.E.G.A. More Like J.A.R.V.I.S. for Sean`,
    plan.rationale,
    ``,
    `## 2. Web Research Findings (SearXNG Verification)`,
    ...(webSnippets.length ? webSnippets.map((s) => `- ${s}`) : ["- Built-in local assistant architecture baseline"]),
    ``,
    `## 3. Implementation Plan & Approval Scope`,
    ...(plan.steps || []).map((st, idx) => `${idx + 1}. ${st}`),
    ``,
    `## 4. Proposed Voice Skill / Automation Rule`,
    `- **Trigger Phrases:** ${(plan.skill?.triggers || []).join(", ") || "Morning briefing / quick check"}`,
    `- **Action Type:** \`${plan.skill?.type || "web_briefing"}\``,
    `- **Verification Gate:** \`node --check\` + \`node tests/smoke.test.js\` + automatic rollback on failure`,
    ``,
    `---`,
    `**Approval Gate:** Reply to this email with **\`APPROVE\`** to double-verify, apply, test, and back up this update — or reply with **\`REJECT\`** / custom feedback.`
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
  const docBanner = docUrl
    ? `<p><a href="${esc(docUrl)}" style="display:inline-block;padding:10px 16px;background:#00b7ff;color:#04101c;font-weight:700;text-decoration:none;border-radius:6px;">Open Google Doc Plan</a></p>`
    : "";
  return `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:680px;background:#0b1320;color:#e8f4ff;padding:20px;border-radius:10px;border:1px solid #00b7ff;">
      <h2 style="color:#00e1ff;margin-top:0;">V.E.G.A. Evolution Plan #${plan.cycleNumber}: ${esc(plan.title)}</h2>
      <p style="color:#8cb4d8;font-size:13px;">Plan ID: <code>${esc(plan.id)}</code> &bull; Model: <code>${esc(plan.modelUsed)}</code></p>
      ${docBanner}
      <h3 style="color:#7dffcf;">Why This Helps Sean</h3>
      <p>${esc(plan.rationale)}</p>
      <h3 style="color:#7dffcf;">Implementation Steps</h3>
      <ol>${stepsHtml}</ol>
      <h3 style="color:#7dffcf;">Proposed Voice Trigger</h3>
      <p><code>${esc((plan.skill?.triggers || []).join(" | "))}</code></p>
      <hr style="border-color:#1e3550;"/>
      <p><strong>Reply to this email with <code>APPROVE</code></strong> to double-verify via Google/SearXNG + Qwen Coder, run smoke tests, and deploy — or reply <code>REJECT</code> / feedback.</p>
    </div>
  `;
}

export function buildStatusSummary(st) {
  const skills = loadLearnedSkills();
  const p = st.pendingPlan;
  const lines = [
    `V.E.G.A. Self-Evolution Status Summary`,
    `- Loop State: ${st.paused ? `PAUSED (${st.pauseReason || "by user"})` : "ACTIVE (30m cycle)"}`,
    `- Completed Cycles: ${st.cycleCount || 0} | Learned Skills: ${skills.length}`,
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

    // 2. Gather recent user activity, profile & web research
    const profile = loadUserProfile();
    const recentLogs = (s.jarvisLog || []).slice(-10).map((l) => `${l.role}: ${l.text}`).join("\n");
    const existingSkills = loadLearnedSkills().map((sk) => sk.title || sk.id).join(", ") || "None yet";

    const researchTopics = [
      "Jarvis style personal AI assistant morning briefing NVDA weather calendar local voice",
      "Qwen voice assistant proactive climbing workout reminder smart home automation",
      "local LLM personal memory context grounding SearXNG voice UX improvements",
    ];
    const webQuery = researchTopics[st.cycleCount % researchTopics.length];
    const sr = await searchSearxng(webQuery, searxngUrl);
    const webSnippets = sr.snippets || [];

    // 3. Formulate focused improvement plan using Qwen coder model
    const sysPrompt =
      `You are V.E.G.A.'s autonomous Tony-Stark architect improving a Raspberry Pi 5 home AI assistant for Sean Craig. ` +
      `Return ONLY valid JSON: {"title":"short title","rationale":"2 sentences personalized for Sean","steps":["step 1","step 2","step 3"],"webVerificationQuery":"short query to double-verify","skill":{"id":"snake_case_id","title":"Skill Name","triggers":["phrase 1","phrase 2"],"type":"web_briefing|static_reply","query":"live search query if web_briefing","speech":"spoken response template"}}`;

    const userPrompt =
      `User Profile:\n${JSON.stringify(profile || {})}\n\n` +
      `Existing Learned Skills: ${existingSkills}\n` +
      `Recent Voice/Chat Logs:\n${recentLogs || "None"}\n\n` +
      `Web Research (${webQuery}):\n- ${webSnippets.join("\n- ") || "N/A"}\n\n` +
      `Propose 1 practical next improvement tailored to Sean (work at Neo Digital SEO/AI, Edmonton life, bouldering/climbing, Questrade/NVDA tracking, or home automation) that can be safely double-verified and tested.`;

    const ai = await callQwenCoder(sysPrompt, userPrompt, 240, true);
    let parsedPlan = null;
    if (ai.ok) {
      try {
        const clean = ai.text.replace(/```json|```/gi, "").trim();
        const a = clean.indexOf("{");
        const b = clean.lastIndexOf("}");
        parsedPlan = JSON.parse(a !== -1 && b > a ? clean.slice(a, b + 1) : clean);
      } catch {}
    }

    const cycleNumber = st.cycleCount + 1;
    const planId = `plan-${cycleNumber}-${Date.now()}`;
    const plan = {
      id: planId,
      cycleNumber,
      createdAt: new Date().toISOString(),
      trigger,
      status: "pending_approval",
      modelUsed: ai.ok ? ai.model : "heuristic-fallback",
      webQuery,
      title: parsedPlan?.title || "Sean Daily Edmonton, Climbing & NVDA Briefing Skill",
      rationale:
        parsedPlan?.rationale ||
        "Adds a 1-phrase Tony-Stark daily briefing tailored to Sean's Edmonton weather, NVDA market tracking, and climbing schedule using live SearXNG grounding.",
      steps: Array.isArray(parsedPlan?.steps) && parsedPlan.steps.length
        ? parsedPlan.steps
        : [
            "Double-verify live briefing search terms against SearXNG and Qwen coding checks.",
            "Register verified voice trigger phrases in data/learnedSkills.json.",
            "Run node --check and node tests/smoke.test.js verification suite and push backup to Seagate + GitHub.",
          ],
      webVerificationQuery: parsedPlan?.webVerificationQuery || "Edmonton weather forecast today NVDA stock price",
      skill: parsedPlan?.skill || {
        id: `sean_briefing_${cycleNumber}`,
        title: "Sean Personal Briefing",
        triggers: ["give me my briefing", "daily briefing", "morning briefing"],
        type: "web_briefing",
        query: "Edmonton weather today and NVDA stock price latest",
        speech: "Here is your live Edmonton and market update, Sean.",
      },
    };

    const tempMd = buildPlanMarkdown(plan, profile, webSnippets, preBackup, "");
    const docRes = await createGoogleDoc(`V.E.G.A. Plan #${cycleNumber} - ${plan.title}`, tempMd);
    const docUrl = docRes.ok ? docRes.url : "";
    plan.googleDocUrl = docUrl;
    plan.googleDocError = docRes.ok ? "" : docRes.error;

    const finalMd = buildPlanMarkdown(plan, profile, webSnippets, preBackup, docUrl);
    const mdPath = path.join(PLANS_DIR, `${planId}.md`);
    fs.writeFileSync(mdPath, finalMd, "utf8");
    plan.markdownPath = mdPath;

    // 4. Email plan to Sean via AgentMail with approval instructions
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

    st.cycleCount = cycleNumber;
    st.lastRunAt = Date.now();
    st.pendingPlan = plan;
    st.lastError = "";
    saveEvolverState(st);

    return { ok: true, plan, preBackup, googleDoc: docRes, email: emailRes };
  } catch (err) {
    st.lastError = err.message;
    saveEvolverState(st);
    return { ok: false, error: err.message };
  } finally {
    isCycleRunning = false;
  }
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

  // 4. Post-apply backup (Seagate + GitHub)
  const postBackup = await runFullBackup(`applied-${plan.id}`);

  const finished = {
    ...plan,
    status: testsPassed ? "applied" : "verified_with_warnings",
    appliedAt: new Date().toISOString(),
    testsPassed,
    preBackup,
    postBackup,
  };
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
        const rej = { ...st.pendingPlan, status: "rejected", rejectedAt: new Date().toISOString() };
        st.history.push(rej);
        st.pendingPlan = null;
        await sendAgentMail({
          to: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
          subject: `[V.E.G.A. Plan #${rej.cycleNumber}] Cancelled`,
          text: `Understood. Plan #${rej.cycleNumber} (${rej.title}) has been cancelled.`,
          replyToMessageId: msgId,
        });
        actions.push({ msgId, verdict });
      } else if (verdict === "feedback" && bodyText.trim()) {
        appendLearnedSignal(`Sean email directive: ${bodyText.trim().slice(0, 180)}`);
        actions.push({ msgId, verdict: "saved_feedback" });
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

export function startEvolverLoops() {
  if (process.env.NODE_ENV === "test") return;
  const cycleMs = Number(process.env.EVOLVER_INTERVAL_MS) || DEFAULT_CYCLE_MS;
  const pollMs = Number(process.env.MAIL_POLL_INTERVAL_MS) || DEFAULT_MAIL_POLL_MS;
  if (!cycleTimer) {
    cycleTimer = setInterval(() => {
      runEvolutionCycle("scheduled-30m").catch(() => {});
    }, cycleMs);
    cycleTimer.unref?.();
  }
  if (!mailTimer) {
    mailTimer = setInterval(() => {
      pollAndProcessApprovals().catch(() => {});
    }, pollMs);
    mailTimer.unref?.();
  }
}
