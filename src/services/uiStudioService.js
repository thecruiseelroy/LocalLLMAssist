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

const OLLAMA_URL = (process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/$/, "");
const PIXEL_QWEN_MODEL = process.env.UI_PIXEL_MODEL || "qwen3.5:0.8b";
const CRAFT_QWEN_MODEL = process.env.UI_CRAFT_MODEL || "qwen2.5-coder:1.5b";

async function callLocalQwenUi({ model = CRAFT_QWEN_MODEL, systemPrompt, userPrompt, imageBase64 = null, maxTokens = 1400 }) {
  if (process.env.NODE_ENV === "test") return { ok: false, error: "Test mode" };
  const modelsToTry = [...new Set([model, "qwen2.5-coder:1.5b", "qwen3:1.7b", "qwen3.5:0.8b"])];
  for (const m of modelsToTry) {
    try {
      const userMsg = { role: "user", content: userPrompt };
      // Qwen 3.5 supports native local vision images in Ollama
      if (imageBase64 && /qwen3\.5|vl/i.test(m)) {
        userMsg.images = [imageBase64];
      }
      const resp = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: m,
          stream: false,
          think: false,
          keep_alive: "5m",
          options: {
            temperature: 0.35,
            num_ctx: 2048,
            num_predict: maxTokens,
          },
          messages: [
            { role: "system", content: systemPrompt },
            userMsg,
          ],
        }),
        signal: AbortSignal.timeout(90000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const text = String(data?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
      if (text) return { ok: true, model: m, usedVision: Boolean(userMsg.images), text };
    } catch {}
  }
  return { ok: false, error: "Local Qwen Ollama call failed" };
}

const UI_FOCUS_ROTATION = [
  "Left Navigation Rail (.nav-rail, .nav-btn, .nav-ico) — generous vertical touch targets, active glow & instant thumb readability",
  "Top Status Bar (.top-bar, .brand, .tv-switcher, .top-actions, .icon-btn, .clock) — crisp spacing, clear active TV pill & zero crowding",
  "Atlas Face Viewport & Mini Controls (.face-card, .face-hud-top, .face-state-pill, .face-mini-btn, .face-caption) — clean framing, legible caption & effortless taps",
  "Voice & Chat Panel (.jarvis-right, .jarvis-top, .mic-btn, .jarvis-input-wrap, .jarvis-feed, .msg) — prominent mic trigger, scannable chat bubbles & smooth contrast",
  "Light Dimmer & Presets Bar (.dash-light-bar, .dim-pill) — effortless slider thumb grip, crisp FULL/HALF/OFF pills & clear active state",
  "Quick Media Controls Row (.quick-chips.clean-row, .chip-btn) — large 48px+ tactile media buttons with clear press feedback & balanced grid",
  "Secondary Tabs & Cards (.modes-grid, .mode-tile, .bulbs-strip, .bulb-chip, .touch-btn) — sleek dark glass cards, clear spacing & high-contrast typography",
];

const REAL_HUD_SELECTORS = [
  "Layout & Top Bar: .kiosk-shell, .top-bar, .brand, .brand-title, .badge-model, .tv-switcher, .top-actions, .icon-btn, .clock, .main-body, .stage",
  "Left Nav Rail (NOTE: class is .nav-rail, NEVER .left-nav): .nav-rail, .nav-btn, .nav-btn.active, .nav-ico",
  "Atlas Face Panel: .jarvis-bmo-layout, .face-card, .face-hud-top, .face-state-pill, .face-mini-btns, .face-mini-btn, .face-viewport, .face-caption",
  "Right Controls & Quick Bar: .jarvis-right, .jarvis-top, .mic-btn, .jarvis-input-wrap, .jarvis-feed, .msg, .dash-light-bar, .dim-pill, .quick-chips.clean-row, .chip-btn",
  "Other Panels: .modes-grid, .mode-tile, .bulbs-strip, .bulb-chip, .touch-btn",
].join("\n");

function checkCssValid(css) {
  if (!css || css.length < 20) return { ok: false, error: "CSS unexpectedly short" };
  if (/\b(function|const|let|var)\s+[a-zA-Z_$]|document\.|=>/m.test(css)) {
    return { ok: false, error: "JavaScript detected inside CSS" };
  }
  const opens = (css.match(/\{/g) || []).length;
  const closes = (css.match(/\}/g) || []).length;
  if (opens !== closes || opens < 1) return { ok: false, error: `Unbalanced CSS braces ({=${opens}, }=${closes})` };
  return { ok: true };
}

function sanitizeCssSnippet(raw) {
  if (!raw) return "";
  return String(raw)
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\.left-nav\b/g, ".nav-rail")
    .trim();
}

function extractCssBlock(text) {
  const src = String(text || "");
  // Match ```css ... ``` OR plain ``` ... ```
  const fenced = src.match(/```(?:css)?[^\r\n]*\r?\n([\s\S]*?)```/i);
  if (fenced && fenced[1] && fenced[1].includes("{") && fenced[1].includes("}")) {
    return {
      css: sanitizeCssSnippet(fenced[1]),
      summary: src.slice(0, fenced.index).trim(),
    };
  }
  // Fallback: unclosed ```css fence (truncated output) or raw CSS with selectors
  const unclosed = src.match(/```(?:css)?[^\r\n]*\r?\n([\s\S]+)$/i);
  if (unclosed && unclosed[1] && unclosed[1].includes("{")) {
    let body = sanitizeCssSnippet(unclosed[1].replace(/```/g, ""));
    const opens = (body.match(/\{/g) || []).length;
    const closes = (body.match(/\}/g) || []).length;
    if (opens > closes) body += "\n" + "}".repeat(opens - closes);
    return { css: body.trim(), summary: src.slice(0, unclosed.index).trim() };
  }
  const rawMatch = src.match(/([.#@a-zA-Z][^{};\n]*\{[\s\S]*\})/);
  if (rawMatch && rawMatch[1]) {
    return {
      css: sanitizeCssSnippet(rawMatch[1]),
      summary: src.slice(0, rawMatch.index).trim(),
    };
  }
  return { css: "", summary: "" };
}

function parseTopLevelCssRules(css) {
  const clean = sanitizeCssSnippet(css).replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  let i = 0;
  const len = clean.length;
  while (i < len) {
    while (i < len && /\s/.test(clean[i])) i++;
    if (i >= len) break;
    const start = i;
    while (i < len && clean[i] !== "{") i++;
    if (i >= len) break;
    const selector = clean.slice(start, i).trim();
    let depth = 0;
    const bodyStart = i + 1;
    while (i < len) {
      if (clean[i] === "{") depth++;
      else if (clean[i] === "}") {
        depth--;
        if (depth === 0) {
          const body = clean.slice(bodyStart, i).trim();
          if (selector && body) rules.push({ selector, body });
          i++;
          break;
        }
      }
      i++;
    }
  }
  return rules;
}

function parseDeclarations(body) {
  const decls = new Map();
  for (const part of String(body || "").split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(":");
    if (colon <= 0) continue;
    const prop = trimmed.slice(0, colon).trim().toLowerCase();
    const val = trimmed.slice(colon + 1).trim();
    if (prop && val) decls.set(prop, val);
  }
  return decls;
}

function mergeCssIncremental(existingInnerCss, patchCss) {
  const baseRules = parseTopLevelCssRules(existingInnerCss);
  const patchRules = parseTopLevelCssRules(patchCss);
  if (!patchRules.length) return existingInnerCss;

  const bySelector = new Map();
  const order = [];
  for (const r of baseRules) {
    const key = r.selector.replace(/\s+/g, " ");
    if (!bySelector.has(key)) {
      bySelector.set(key, { selector: r.selector, body: r.body });
      order.push(key);
    } else {
      bySelector.get(key).body = r.body;
    }
  }

  for (const pr of patchRules) {
    const key = pr.selector.replace(/\s+/g, " ");
    const isAtRule = pr.selector.startsWith("@");
    if (!bySelector.has(key)) {
      bySelector.set(key, { selector: pr.selector, body: pr.body });
      order.push(key);
    } else if (isAtRule) {
      // Replace @media / @keyframes rule cleanly
      bySelector.get(key).body = pr.body;
    } else {
      // Merge declarations incrementally — keep existing properties and update/add patched ones!
      const merged = parseDeclarations(bySelector.get(key).body);
      for (const [prop, val] of parseDeclarations(pr.body)) {
        merged.set(prop, val);
      }
      const formattedBody = [...merged.entries()].map(([p, v]) => `  ${p}: ${v};`).join("\n");
      bySelector.get(key).body = formattedBody;
    }
  }

  return order
    .map((k) => {
      const r = bySelector.get(k);
      const isAtRule = r.selector.startsWith("@");
      if (isAtRule) return `${r.selector} {\n${r.body}\n}`;
      const decls = parseDeclarations(r.body);
      if (!decls.size) return `${r.selector} {\n  ${r.body}\n}`;
      return `${r.selector} {\n${[...decls.entries()].map(([p, v]) => `  ${p}: ${v};`).join("\n")}\n}`;
    })
    .join("\n\n");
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
      const origCss = fs.readFileSync(cssPath, "utf8");

      const markerStart = "/* === UI-STUDIO-AUTO-START === */";
      const markerEnd = "/* === UI-STUDIO-AUTO-END === */";
      const hasMarkers = origCss.includes(markerStart) && origCss.includes(markerEnd);
      const existingInnerCss = hasMarkers
        ? origCss
            .slice(origCss.indexOf(markerStart) + markerStart.length, origCss.indexOf(markerEnd))
            .trim()
        : "";

      // AGENT 1: PIXEL (Local Qwen Vision Critic) — snaps a REAL screenshot of the 800x480 Pi screen & critiques button placement/accessibility!
      const screenB64 = await capturePiScreenBase64("/tmp/ui_studio_before.png");
      const focusArea = UI_FOCUS_ROTATION[(num - 1) % UI_FOCUS_ROTATION.length];
      const pixelRes = await callLocalQwenUi({
        model: PIXEL_QWEN_MODEL,
        maxTokens: 450,
        imageBase64: screenB64,
        systemPrompt:
          "You are Pixel, a blunt 5-inch touchscreen (800x480) UX & Accessibility Critic inside Atlas's private #UI-STUDIO-ROOM. Look closely at the live screenshot (and existing CSS) and identify ONE high-impact layout, button-placement, touch-target (>=44px), spacing, or contrast improvement that makes Atlas feel like a sleek Tesla / Apple Home desk hub. ALWAYS use ONLY the real HTML classes provided (e.g. .nav-rail, NEVER invent .left-nav). Build on top of existing UI Studio improvements instead of repeating them. Format in crisp ChatGPT Markdown: `### 🎨 UX Critique #N` + 3 short 1-sentence bullets (`- **Problem Seen:** ...`, `- **Thumb-Zone Fix:** ...`, `- **CSS Target for @Craft:** ...`).",
        userPrompt:
          (userGoal
            ? `Sean's direct UI feedback (TOP PRIORITY): "${userGoal}"\n`
            : `Assigned Focus Area for Pass #${num}: ${focusArea}\n`) +
          `\nReal HTML selectors in public/index.html:\n${REAL_HUD_SELECTORS}\n\n` +
          `Existing UI-Studio CSS rules already live (tail):\n${(existingInnerCss || "(none yet)").slice(-1200)}`,
      });
      if (!pixelRes.ok) return { ok: false, error: pixelRes.error };

      postUiStudioMessage("pixel", pixelRes.text, { model: pixelRes.usedVision ? `${pixelRes.model} + vision` : pixelRes.model });

      // AGENT 2: CRAFT (Local Qwen Coder UI/CSS Architect) — incrementally patches/extends the existing stylesheet (NEVER throws it away!)
      const craftRes = await callLocalQwenUi({
        model: CRAFT_QWEN_MODEL,
        maxTokens: 1200,
        systemPrompt:
          "You are Craft, a world-class embedded touchscreen UI/CSS architect for an 800x480 5-inch dark cyber-blue display (Atlas). DO NOT rewrite the entire stylesheet from scratch — your CSS will be INCREMENTALLY MERGED into the existing stylesheet, keeping all prior working rules intact. Write ONLY the targeted CSS rules needed to implement @Pixel's critique using ONLY the real HTML classes provided (e.g. .nav-rail, NEVER .left-nav). Return 2 short bullets explaining the upgrade, followed by pure valid CSS inside a single ```css fenced block. Never use JS or // comments. Keep background dark (#050a10 - #0a1624).",
        userPrompt:
          `Pixel's critique:\n${pixelRes.text}\n\n` +
          (userGoal ? `Sean's priority: ${userGoal}\n` : "") +
          `Existing UI-Studio CSS rules (already preserved automatically — only output the rules you want to add or refine):\n${(existingInnerCss || "(none yet)").slice(-1200)}\n\n` +
          `Real HTML selectors in public/index.html:\n${REAL_HUD_SELECTORS}`,
      });
      if (!craftRes.ok) return { ok: false, error: craftRes.error };

      let extracted = extractCssBlock(craftRes.text);
      let patchCheck = checkCssValid(extracted.css);

      // If first pass had a formatting/brace hiccup, repair it in place with local Qwen instead of throwing the pass away!
      if (!patchCheck.ok) {
        const repairRes = await callLocalQwenUi({
          model: CRAFT_QWEN_MODEL,
          maxTokens: 1000,
          systemPrompt:
            "You are Craft. Repair the CSS snippet below so it is 100% valid CSS with balanced braces, no JS, and real selectors (.nav-rail, .nav-btn, .top-bar, .face-card, .jarvis-right, .dash-light-bar, .dim-pill, .chip-btn). Output ONLY a ```css fenced block.",
          userPrompt: `Validation issue: ${patchCheck.error}\n\nDraft to fix:\n${craftRes.text.slice(0, 1600)}\n\nPixel's critique:\n${pixelRes.text}`,
        });
        if (repairRes.ok) {
          const repaired = extractCssBlock(repairRes.text);
          const repairedCheck = checkCssValid(repaired.css);
          if (repairedCheck.ok) {
            extracted = { css: repaired.css, summary: extracted.summary || "Applied incremental 5-inch touchscreen CSS refinement." };
            patchCheck = repairedCheck;
          }
        }
      }

      // Secondary fallback: if Pixel already included a valid CSS block, sanitize & use it instead of wasting the round
      if (!patchCheck.ok) {
        const pixelCss = extractCssBlock(pixelRes.text);
        if (checkCssValid(pixelCss.css).ok) {
          extracted = { css: pixelCss.css, summary: "Applied & sanitized @Pixel's targeted touchscreen CSS patch incrementally." };
          patchCheck = { ok: true };
        }
      }

      if (!patchCheck.ok || !extracted.css) {
        postUiStudioMessage("craft", `⚠️ Could not produce valid CSS after repair (${patchCheck.error || "empty"}) — keeping existing stylesheet untouched.`);
        return { ok: false, error: patchCheck.error || "No CSS block generated" };
      }

      // Incrementally merge new/updated rules into the existing UI-STUDIO-AUTO stylesheet (never throws away prior work!)
      const mergedInnerCss = mergeCssIncremental(existingInnerCss, extracted.css);
      const newCssBlock = `${markerStart}\n${mergedInnerCss}\n${markerEnd}`;
      const craftSummary = extracted.summary || "Incrementally patched & improved 5-inch touchscreen layout & button polish.";

      const nextCss = hasMarkers
        ? origCss.replace(new RegExp(`${markerStart.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[\\s\\S]*?${markerEnd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), newCssBlock)
        : `${origCss.trimEnd()}\n\n${newCssBlock}\n`;

      const cssCheck = checkCssValid(nextCss);
      if (!cssCheck.ok) {
        postUiStudioMessage("touchqa", `🛑 Blocked invalid merged CSS from @Craft: ${cssCheck.error}`);
        return { ok: false, error: cssCheck.error };
      }

      fs.writeFileSync(cssPath, nextCss, "utf8");
      const mergedRuleCount = parseTopLevelCssRules(mergedInnerCss).length;
      postUiStudioMessage("craft", `### ✨ Incrementally Patched \`public/styles.css\` (${mergedRuleCount} active UI Studio rules)\n${craftSummary}\n- **Mode:** Merged onto existing stylesheet (all prior improvements preserved ✓)\n- **Handoff:** Passing to @TouchQA for DOM bindings, smoke tests & live 5-inch screen verification!`, {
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
    let ok = false;
    try {
      const res = await runUiStudioCycle("auto");
      ok = Boolean(res?.ok);
    } catch {}
    // Always keep improving continuously! 30s after a shipped upgrade (gives kiosk time to render fresh screenshot), 12s on retry.
    uiLoopTimer = setTimeout(tick, ok ? 30 * 1000 : 12 * 1000);
    uiLoopTimer.unref?.();
  };
  uiLoopTimer = setTimeout(tick, 4000); // Start immediately 4s after boot!
  uiLoopTimer.unref?.();
}
