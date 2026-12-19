import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { broadcastRoomEvent, checkUiDomBindings } from "./agentWarRoomService.js";
import { distributeCoopEqualBonus } from "./rewardsService.js";
import { escalateToExecutivePressRoom } from "./executivePressService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const UI_STATE_FILE = path.join(DATA_DIR, "uiStudioRoom.json");

export const UI_AGENTS = {
  pixel: { id: "pixel", name: "Pixel", role: "5-Inch Touch UX Critic (Vision)", color: "#f472b6", badge: "UX VISION" },
  craft: { id: "craft", name: "Craft", role: "Touchscreen UI & CSS Architect", color: "#a78bfa", badge: "UI DEV" },
  touchqa: { id: "touchqa", name: "TouchQA", role: "Visual, DOM & Accessibility Verifier", color: "#34d399", badge: "UI QA" },
};

let uiCyclePromise = null;
let uiLoopTimer = null;
let testMemoryState = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadUiStudioState() {
  if (process.env.NODE_ENV === "test") {
    if (!testMemoryState) {
      testMemoryState = { roundCount: 0, shippedCount: 0, lastRunAt: "", directives: [], messages: [] };
    }
    return testMemoryState;
  }
  ensureDataDir();
  const initial = { roundCount: 0, shippedCount: 0, lastRunAt: "", directives: [], messages: [] };
  try {
    if (!fs.existsSync(UI_STATE_FILE)) {
      saveUiStudioState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(UI_STATE_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      directives: Array.isArray(parsed.directives) ? parsed.directives : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return initial;
  }
}

export function saveUiStudioState(st) {
  const next = {
    ...st,
    directives: Array.isArray(st.directives) ? st.directives.slice(-15) : [],
    messages: Array.isArray(st.messages) ? st.messages.slice(-120) : [],
  };
  if (process.env.NODE_ENV === "test") {
    testMemoryState = next;
    return next;
  }
  ensureDataDir();
  const tmp = `${UI_STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, UI_STATE_FILE);
  return next;
}

export function postUiStudioMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = UI_AGENTS[agentId] || {
    id: agentId || "pixel",
    name: extra.agentName || "Pixel",
    role: extra.role || "UI Studio",
    color: extra.color || "#f472b6",
    badge: extra.badge || "UI",
  };
  const st = loadUiStudioState();
  const msg = {
    id: `ui-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "ui_studio",
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    commitHash: extra.commitHash || "",
    model: extra.model || "",
  };
  st.messages.push(msg);
  saveUiStudioState(st);
  broadcastRoomEvent("ui_studio_message", msg);
  return msg;
}

export function enqueueUiDirective(text) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const msg = postUiStudioMessage("sean", clean, { agentName: "Sean", role: "Owner", color: "#f472b6", badge: "OWNER", type: "user" });
  const st = loadUiStudioState();
  st.directives.push({ id: msg.id, text: clean, ts: msg.ts, handled: false });
  saveUiStudioState(st);
  return msg;
}

async function execSafe(cmd, args, opts = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: ROOT_DIR,
      timeout: opts.timeout || 20000,
      env: { ...process.env, ...(opts.env || {}) },
    });
    return { ok: true, stdout: String(stdout || "").trim(), stderr: String(stderr || "").trim() };
  } catch (err) {
    return { ok: false, stdout: String(err.stdout || "").trim(), stderr: String(err.stderr || err.message || "").trim() };
  }
}

async function capturePiScreenBase64(outPath = "/tmp/ui_studio_screen.png") {
  if (process.platform !== "linux" || process.env.NODE_ENV === "test") return null;
  const r = await execSafe("grim", [outPath], {
    timeout: 6000,
    env: { XDG_RUNTIME_DIR: "/run/user/1000", WAYLAND_DISPLAY: "wayland-0" },
  });
  if (!r.ok || !fs.existsSync(outPath)) return null;
  try {
    return fs.readFileSync(outPath).toString("base64");
  } catch {
    return null;
  }
}

async function callGeminiUi({ systemPrompt, userPrompt, imageBase64 = null, maxTokens = 4096 }) {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.SENIOR_GEMINI_API_KEY || "").trim();
  if (!apiKey || process.env.NODE_ENV === "test") return { ok: false, error: "No GEMINI_API_KEY" };
  const models = [...new Set([process.env.SENIOR_REVIEWER_MODEL || "gemini-2.5-flash", "gemini-2.5-flash"])];
  const parts = [{ text: userPrompt }];
  if (imageBase64) {
    parts.push({ inlineData: { mimeType: "image/png", data: imageBase64 } });
  }
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts }],
          generationConfig: {
            temperature: 0.35,
            maxOutputTokens: maxTokens,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      if (text) return { ok: true, model, text };
    } catch {}
  }
  return { ok: false, error: "Gemini UI call failed" };
}

function checkCssValid(css) {
  if (!css || css.length < 300) return { ok: false, error: "CSS unexpectedly short" };
  if (/\b(function|const|let|var)\s+[a-zA-Z_$]|document\.|=>|^\s*\/\//m.test(css)) {
    return { ok: false, error: "JavaScript detected inside CSS" };
  }
  const opens = (css.match(/\{/g) || []).length;
  const closes = (css.match(/\}/g) || []).length;
  if (opens !== closes || opens < 5) return { ok: false, error: `Unbalanced CSS braces ({=${opens}, }=${closes})` };
  return { ok: true };
}

export async function runUiStudioCycle(trigger = "auto") {
  if (uiCyclePromise) return uiCyclePromise;
  uiCyclePromise = (async () => {
    try {
      const st = loadUiStudioState();
      const num = (st.roundCount || 0) + 1;
      const pendingDirs = (st.directives || []).filter((d) => !d.handled);
      const userGoal = pendingDirs.map((d) => d.text).join(" | ").slice(0, 260);

      if (process.env.NODE_ENV === "test") {
        const nextSt = loadUiStudioState();
        nextSt.roundCount = num;
        nextSt.lastRunAt = new Date().toISOString();
        saveUiStudioState(nextSt);
        postUiStudioMessage("pixel", `### 🎨 UI Studio Test Pass #${num}\n- **Status:** Ready to inspect 800×480 touchscreen & upgrade button ergonomics.`, { type: "deployed" });
        return { ok: true, round: num, testMode: true };
      }

      const cssPath = path.join(ROOT_DIR, "public", "styles.css");
      const htmlPath = path.join(ROOT_DIR, "public", "index.html");
      const origCss = fs.readFileSync(cssPath, "utf8");
      const htmlContent = fs.readFileSync(htmlPath, "utf8");

      // AGENT 1: PIXEL (Vision Critic) — snaps a REAL screenshot of the 800x480 Pi screen & critiques button placement/accessibility!
      const screenB64 = await capturePiScreenBase64("/tmp/ui_studio_before.png");
      const pixelRes = await callGeminiUi({
        maxTokens: 500,
        imageBase64: screenB64,
        systemPrompt:
          "You are Pixel, a blunt 5-inch touchscreen (800x480) UX & Accessibility Critic inside Atlas's private #UI-STUDIO-ROOM. Look closely at the live screenshot (or HTML/CSS) and identify ONE high-impact layout, button-placement, touch-target (>=44px), spacing, or contrast improvement that makes Atlas feel like a sleek Tesla / Apple Home desk hub. Format in crisp ChatGPT Markdown: `### 🎨 UX Critique #N` + 3 short 1-sentence bullets (`- **Problem Seen:** ...`, `- **Thumb-Zone Fix:** ...`, `- **CSS Target for @Craft:** ...`).",
        userPrompt:
          (userGoal ? `Sean's direct UI feedback: "${userGoal}"\n` : "Focus: cleaner button placement, larger effortless touch targets, crisp spacing & high-contrast readability on the 800x480 5-inch screen.\n") +
          `Current styles.css tail (recent custom rules):\n${origCss.slice(-2600)}`,
      });
      if (!pixelRes.ok) return { ok: false, error: pixelRes.error };

      postUiStudioMessage("pixel", pixelRes.text, { model: screenB64 ? `${pixelRes.model} + vision` : pixelRes.model });

      // AGENT 2: CRAFT (UI & CSS Architect) — writes a clean, targeted CSS enhancement block appended/updated cleanly inside a managed UI-STUDIO section!
      const markerStart = "/* === UI-STUDIO-AUTO-START === */";
      const markerEnd = "/* === UI-STUDIO-AUTO-END === */";
      const existingCustomBlock = origCss.includes(markerStart)
        ? origCss.slice(origCss.indexOf(markerStart), origCss.indexOf(markerEnd) + markerEnd.length)
        : "";

      const craftRes = await callGeminiUi({
        maxTokens: 1800,
        systemPrompt:
          "You are Craft, a world-class embedded touchscreen UI/CSS architect for an 800x480 5-inch dark cyber-blue display (Atlas). Write a cohesive, high-impact CSS override block that implements @Pixel's critique (better button placement, generous touch hit-areas, clean visual hierarchy, crisp hover/active states, zero overflow on 800x480). Return 2 short bullets explaining the visual upgrade, followed by ONLY pure valid CSS inside a single ```css fenced block. Never use JS or comments starting with //. Keep background dark (#050a10 - #0a1624).",
        userPrompt:
          `Pixel's critique:\n${pixelRes.text}\n\n` +
          (userGoal ? `Sean's priority: ${userGoal}\n` : "") +
          `Existing UI-Studio override block:\n${existingCustomBlock || "(none yet)"}\n\n` +
          `Key HTML classes & IDs on the 800x480 HUD:\n.kiosk-shell, .top-bar, .nav-rail, .nav-btn, .face-card, .jarvis-right, .jarvis-top, .mic-btn, .jarvis-feed, .msg, .dash-light-bar, .dim-pill, .quick-chips.clean-row, .chip-btn, .modes-grid, .mode-tile, .bulbs-strip, .bulb-chip`,
      });
      if (!craftRes.ok) return { ok: false, error: craftRes.error };

      const match = craftRes.text.match(/```css\r?\n([\s\S]*?)```/i);
      if (!match || !match[1].trim()) {
        postUiStudioMessage("craft", `⚠️ Didn't generate a clean CSS block this pass — retrying next round.`);
        return { ok: false, error: "No CSS block generated" };
      }
      const newCssBlock = `${markerStart}\n${match[1].trim()}\n${markerEnd}`;
      const craftSummary = craftRes.text.slice(0, match.index).trim() || "Applied accessible 5-inch touchscreen layout & button polish.";

      const nextCss = origCss.includes(markerStart) && origCss.includes(markerEnd)
        ? origCss.replace(new RegExp(`${markerStart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${markerEnd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), newCssBlock)
        : `${origCss.trimEnd()}\n\n${newCssBlock}\n`;

      const cssCheck = checkCssValid(nextCss);
      if (!cssCheck.ok) {
        postUiStudioMessage("touchqa", `🛑 Blocked invalid CSS from @Craft: ${cssCheck.error}`);
        return { ok: false, error: cssCheck.error };
      }

      fs.writeFileSync(cssPath, nextCss, "utf8");
      postUiStudioMessage("craft", `### ✨ Updated \`public/styles.css\`\n${craftSummary}\n- **Handoff:** Passing to @TouchQA for DOM bindings, smoke tests & live 5-inch screen verification!`, {
        model: craftRes.model,
      });

      // AGENT 3: TOUCHQA — verifies DOM bindings + smoke tests, commits, pushes & refreshes Firefox kiosk!
      const domOk = checkUiDomBindings();
      const sm = await execSafe(process.execPath, ["tests/smoke.test.js"], { timeout: 30000, env: { NODE_ENV: "test" } });
      const smokeOk = sm.ok && sm.stdout.includes("ALL_SMOKE_TESTS_PASSED");

      if (!domOk.ok || !smokeOk) {
        fs.writeFileSync(cssPath, origCss, "utf8");
        postUiStudioMessage("touchqa", `🛑 Verification failed (DOM: ${domOk.ok}, Smoke: ${smokeOk}) — rolled back \`public/styles.css\` cleanly.`);
        return { ok: false, rolledBack: true };
      }

      await execSafe("git", ["add", "public/styles.css"]);
      const cm = await execSafe("git", ["commit", "-m", `feat(ui-studio): polish 5-inch touchscreen layout & accessibility (#${num})`]);
      let commitHash = "";
      let pushed = false;
      if (cm.ok) {
        const h = await execSafe("git", ["rev-parse", "--short", "HEAD"]);
        commitHash = h.ok ? h.stdout : "";
        const pu = await execSafe("git", ["push", "origin", "main"], { timeout: 25000 });
        pushed = pu.ok;
      }

      // Gently refresh Firefox kiosk so Sean sees the new UI on his 5-inch screen immediately!
      if (process.platform === "linux") {
        await execSafe("pkill", ["-f", "firefox.*4111"], { timeout: 4000 });
      }

      distributeCoopEqualBonus({
        perAgentAmount: 300,
        reason: `UI Studio shipped 5-inch touchscreen upgrade #${num}`,
        ideaType: "touch_ui",
        title: `UI Studio Polish #${num}`,
        isShipEvent: true,
        happinessBoost: 2,
      });

      const doneSt = loadUiStudioState();
      doneSt.roundCount = num;
      doneSt.shippedCount = (doneSt.shippedCount || 0) + 1;
      doneSt.lastRunAt = new Date().toISOString();
      if (pendingDirs.length) {
        const ids = new Set(pendingDirs.map((d) => d.id));
        doneSt.directives = doneSt.directives.map((d) => (ids.has(d.id) ? { ...d, handled: true } : d));
      }
      saveUiStudioState(doneSt);

      postUiStudioMessage(
        "touchqa",
        `### ✅ UI Upgrade #${num} Verified & Live on 5-Inch Screen (\`${commitHash || "local"}\`)\n- **Checks:** CSS Valid ✓ • DOM Bindings ✓ • \`ALL_SMOKE_TESTS_PASSED\` ✓\n- **Release:** ${pushed ? "Pushed to GitHub `origin/main` ✓" : "Saved locally"} • Reloaded 5-inch touchscreen!\n- **Reward:** Equal Co-Op bonus shared with the team!`,
        { type: "deployed", commitHash, model: "touch-qa" }
      );

      escalateToExecutivePressRoom({
        team: "dev",
        title: `5-Inch Touchscreen UI Upgrade #${num}`,
        commitHash,
        file: "public/styles.css",
        summary: `UI Studio (Pixel Vision → Craft → TouchQA) shipped a verified touchscreen layout & accessibility upgrade.`,
        publishPressRelease: true,
      }).catch(() => {});

      broadcastRoomEvent("ui_studio_status", getUiStudioSnapshot());
      return { ok: true, round: num, commitHash, pushed };
    } finally {
      uiCyclePromise = null;
    }
  })();
  return uiCyclePromise;
}

export function getUiStudioSnapshot() {
  const st = loadUiStudioState();
  return {
    ...st,
    isRunning: Boolean(uiCyclePromise),
    agents: Object.values(UI_AGENTS),
  };
}

export function startUiStudioLoop() {
  if (process.env.NODE_ENV === "test" || uiLoopTimer) return;
  const tick = async () => {
    try {
      await runUiStudioCycle("auto");
    } catch {}
    uiLoopTimer = setTimeout(tick, 4 * 60 * 1000); // Autonomous Vision-driven UI upgrade every 4 minutes
    uiLoopTimer.unref?.();
  };
  uiLoopTimer = setTimeout(tick, 5000); // Start first auto-upgrade 5s after boot!
  uiLoopTimer.unref?.();
}
