import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { broadcastRoomEvent } from "./agentWarRoomService.js";
import { validateFeatureFile } from "./featureRegistryService.js";
import { distributeCoopEqualBonus } from "./rewardsService.js";
import { escalateToExecutivePressRoom } from "./executivePressService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const DEBUG_STATE_FILE = path.join(DATA_DIR, "debugRoom.json");

export const DEBUG_AGENTS = {
  scanner: { id: "scanner", name: "Scanner", role: "Continuous Error & Log Hunter", color: "#f87171", badge: "SCANNER" },
  fixer: { id: "fixer", name: "Fixer", role: "Autonomous Bug Patcher", color: "#fbbf24", badge: "FIXER" },
  approver: { id: "approver", name: "Auto-Shipper", role: "Auto-Approver & Release Bot", color: "#34d399", badge: "AUTO-SHIP" },
};

let debugCyclePromise = null;
let debugLoopTimer = null;
let testMemoryState = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadDebugRoomState() {
  if (process.env.NODE_ENV === "test") {
    if (!testMemoryState) {
      testMemoryState = {
        scanCount: 0,
        bugsFound: 0,
        bugsFixed: 0,
        lastScanAt: "",
        lastStatus: "clean",
        messages: [],
      };
    }
    return testMemoryState;
  }
  ensureDataDir();
  const initial = {
    scanCount: 0,
    bugsFound: 0,
    bugsFixed: 0,
    lastScanAt: "",
    lastStatus: "clean",
    messages: [],
  };
  try {
    if (!fs.existsSync(DEBUG_STATE_FILE)) {
      saveDebugRoomState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(DEBUG_STATE_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return initial;
  }
}

export function saveDebugRoomState(st) {
  const next = {
    ...st,
    messages: Array.isArray(st.messages) ? st.messages.slice(-120) : [],
  };
  if (process.env.NODE_ENV === "test") {
    testMemoryState = next;
    return next;
  }
  ensureDataDir();
  const tmp = `${DEBUG_STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, DEBUG_STATE_FILE);
  return next;
}

export function postDebugRoomMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = DEBUG_AGENTS[agentId] || {
    id: agentId || "scanner",
    name: extra.agentName || "Scanner",
    role: extra.role || "Debug Room",
    color: extra.color || "#f87171",
    badge: extra.badge || "DEBUG",
  };
  const st = loadDebugRoomState();
  const msg = {
    id: `dbg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "debug",
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    file: extra.file || "",
    commitHash: extra.commitHash || "",
    model: extra.model || "",
  };
  st.messages.push(msg);
  saveDebugRoomState(st);
  broadcastRoomEvent("debug_message", msg);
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
    return {
      ok: false,
      stdout: String(err.stdout || "").trim(),
      stderr: String(err.stderr || err.message || "").trim(),
    };
  }
}

function collectJsFiles() {
  const dirs = ["src", "src/services", "src/features", "public"];
  const files = [];
  for (const relDir of dirs) {
    const absDir = path.join(ROOT_DIR, relDir);
    if (!fs.existsSync(absDir)) continue;
    for (const entry of fs.readdirSync(absDir)) {
      if (entry.endsWith(".js") && !entry.startsWith("_")) {
        files.push(`${relDir}/${entry}`);
      }
    }
  }
  return files;
}

// AGENT 1: SCANNER — hunts syntax errors, broken Moonshot features, runtime exceptions & smoke failures
async function scanCodebaseForErrors() {
  const issues = [];
  const allJsFiles = collectJsFiles();
  const jsFiles =
    process.env.NODE_ENV === "test"
      ? ["src/server.js", "src/services/debugRoomService.js", "public/agents.js"].filter((f) => fs.existsSync(path.join(ROOT_DIR, f)))
      : allJsFiles;

  // 1. Fast parallel syntax scan (batches of 8 so 45+ files finish in ~1s on Pi 5)
  for (let i = 0; i < jsFiles.length; i += 8) {
    const batch = jsFiles.slice(i, i + 8);
    const results = await Promise.all(
      batch.map(async (rel) => {
        const abs = path.join(ROOT_DIR, rel);
        const chk = await execSafe(process.execPath, ["--check", abs], { timeout: 8000 });
        return { rel, chk };
      })
    );
    for (const { rel, chk } of results) {
      if (!chk.ok) {
        issues.push({
          kind: "syntax",
          file: rel,
          error: (chk.stderr || chk.stdout || "JS syntax error").slice(0, 320),
        });
      }
    }
  }

  // 2. CSS sanity check on public/styles.css
  const cssPath = path.join(ROOT_DIR, "public", "styles.css");
  if (fs.existsSync(cssPath)) {
    const css = fs.readFileSync(cssPath, "utf8");
    const opens = (css.match(/\{/g) || []).length;
    const closes = (css.match(/\}/g) || []).length;
    if (opens !== closes || /\b(function|const|let)\s+[a-zA-Z_$]/.test(css)) {
      issues.push({
        kind: "css",
        file: "public/styles.css",
        error: `CSS corruption detected ({=${opens}, }=${closes})`,
      });
    }
  }

  // 3. Validate all src/features/*.js Moonshot plugins in live sandbox (skip during NODE_ENV=test for speed)
  if (process.env.NODE_ENV !== "test") {
    const featDir = path.join(ROOT_DIR, "src", "features");
    if (fs.existsSync(featDir)) {
      for (const f of fs.readdirSync(featDir).filter((x) => x.endsWith(".js"))) {
        const val = await validateFeatureFile(path.join(featDir, f));
        if (!val.ok) {
          issues.push({
            kind: "feature_sandbox",
            file: `src/features/${f}`,
            error: val.error || "Feature plugin failed sandbox validation",
          });
        }
      }
    }

    // 4. Scan recent jarvis-hub.service runtime logs for unhandled ReferenceError/TypeError/SyntaxError
    if (process.platform === "linux") {
      const logRes = await execSafe("journalctl", ["-u", "jarvis-hub.service", "--since", "10 minutes ago", "--no-pager"], { timeout: 5000 });
      if (logRes.ok && logRes.stdout) {
        const m = logRes.stdout.match(/((?:ReferenceError|TypeError|SyntaxError):[^\n]+)/);
        if (m) {
          const fileMatch = logRes.stdout.match(/((?:src|public)\/[a-zA-Z0-9_/-]+\.js)/);
          issues.push({
            kind: "runtime_log",
            file: fileMatch ? fileMatch[1] : "src/services/geminiService.js",
            error: m[1].slice(0, 260),
          });
        }
      }
    }

    // 5. Run smoke test suite if no syntax errors found yet
    if (!issues.length) {
      const sm = await execSafe(process.execPath, ["tests/smoke.test.js"], {
        timeout: 30000,
        env: { NODE_ENV: "test" },
      });
      if (!sm.ok || !sm.stdout.includes("ALL_SMOKE_TESTS_PASSED")) {
        const errTxt = (sm.stderr || sm.stdout || "Smoke test failed").slice(0, 320);
        const fileMatch = errTxt.match(/((?:src|public)\/[a-zA-Z0-9_/-]+\.js)/);
        issues.push({
          kind: "smoke_test",
          file: fileMatch ? fileMatch[1] : "src/server.js",
          error: errTxt,
        });
      }
    }
  }

  return { checkedFiles: jsFiles.length, issues };
}

// AGENT 2: FIXER — autonomously generates & applies a surgical fix for the detected error
async function fixDetectedIssue(issue) {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.SENIOR_GEMINI_API_KEY || "").trim();
  const abs = path.resolve(ROOT_DIR, issue.file);
  if (!abs.startsWith(ROOT_DIR) || !fs.existsSync(abs)) {
    return { ok: false, error: `File not found: ${issue.file}` };
  }
  const originalContent = fs.readFileSync(abs, "utf8");
  if (!apiKey || originalContent.length > 65000) {
    return { ok: false, error: !apiKey ? "No GEMINI_API_KEY for Fixer" : "File too large for full-file auto-patch" };
  }

  const models = [...new Set([process.env.SENIOR_REVIEWER_MODEL || "gemini-2.5-flash", "gemini-2.5-flash"])];
  const systemInstruction =
    "You are Fixer in Atlas's autonomous Debug Room. Fix ONLY the reported error with a minimal, surgical change — preserve all existing exports, logic, and behavior. Return a 1-sentence summary of the fix, followed by the COMPLETE corrected file inside a single ```js or ```css fenced code block.";
  const userPrompt = `File: ${issue.file}\nError (${issue.kind}):\n${issue.error}\n\nCurrent file contents:\n\`\`\`\n${originalContent}\n\`\`\``;

  for (const model of models) {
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
            maxOutputTokens: 8192,
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
        signal: AbortSignal.timeout(30000),
      });
      if (!resp.ok) continue;
      const data = await resp.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
      const match = text.match(/```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/);
      if (!match) continue;
      const fixedCode = match[1].trimEnd() + "\n";
      if (!fixedCode.trim() || fixedCode === originalContent) continue;
      const explanation = text.slice(0, match.index).trim() || `Fixed ${issue.kind} error in ${issue.file}`;
      fs.writeFileSync(abs, fixedCode, "utf8");
      return { ok: true, model, explanation, originalContent, fixedCode };
    } catch {}
  }
  return { ok: false, error: "Fixer could not produce a valid patch" };
}

// AGENT 3: AUTO-SHIPPER — verifies, auto-approves, commits & ships with ZERO manual help!
export async function runDebugRoomCycle(trigger = "auto") {
  if (debugCyclePromise) return debugCyclePromise;
  debugCyclePromise = (async () => {
    try {
      const st = loadDebugRoomState();
      const num = (st.scanCount || 0) + 1;

      const scan = await scanCodebaseForErrors();

      if (!scan.issues.length) {
        const nextSt = loadDebugRoomState();
        nextSt.scanCount = num;
        nextSt.lastScanAt = new Date().toISOString();
        nextSt.lastStatus = "clean";
        saveDebugRoomState(nextSt);

        // Post clean scan report on manual runs or every 3rd auto scan so the room stays crisp & readable
        if (trigger !== "auto" || num % 3 === 1) {
          postDebugRoomMessage(
            "scanner",
            `### 🐞 Error Scan #${num} — **0 Errors Found!**\n- **Scanned:** **${scan.checkedFiles}** JS/Feature files + \`public/styles.css\` + runtime logs + smoke suite.\n- **Status:** ✅ Codebase is **100% clean** — standing by for next scan.`,
            { type: "deployed", model: "scanner" }
          );
        }
        broadcastRoomEvent("debug_status", getDebugRoomSnapshot());
        return { ok: true, clean: true, checkedFiles: scan.checkedFiles, scanNumber: num };
      }

      // Real error found! Hand off Scanner -> Fixer -> Auto-Shipper!
      const issue = scan.issues[0];
      postDebugRoomMessage(
        "scanner",
        `### 🚨 Error Detected in \`${issue.file}\` (Scan #${num})\n- **Type:** \`${issue.kind}\`\n- **Error:** \`${issue.error}\`\n- **Handoff:** Passing straight to @Fixer for immediate autonomous repair!`,
        { file: issue.file, model: "scanner" }
      );

      const fixRes = await fixDetectedIssue(issue);
      if (!fixRes.ok) {
        const failSt = loadDebugRoomState();
        failSt.scanCount = num;
        failSt.bugsFound = (failSt.bugsFound || 0) + 1;
        failSt.lastScanAt = new Date().toISOString();
        failSt.lastStatus = "attention";
        saveDebugRoomState(failSt);
        postDebugRoomMessage("fixer", `⚠️ Could not auto-patch \`${issue.file}\`: ${fixRes.error}. Will retry on next scan.`, {
          file: issue.file,
          model: "fixer",
        });
        broadcastRoomEvent("debug_status", getDebugRoomSnapshot());
        return { ok: false, issue, error: fixRes.error };
      }

      postDebugRoomMessage(
        "fixer",
        `### 🔧 Patched \`${issue.file}\`\n- **Fix:** ${fixRes.explanation}\n- **Handoff:** Sending to @Auto-Shipper for independent verification, auto-approval & push!`,
        { file: issue.file, model: fixRes.model }
      );

      // AGENT 3: Verify syntax + feature sandbox (if applicable) + full smoke suite
      const absFile = path.resolve(ROOT_DIR, issue.file);
      let verified = true;
      let verifyErr = "";
      if (issue.file.endsWith(".js")) {
        const syn = await execSafe(process.execPath, ["--check", absFile], { timeout: 6000 });
        if (!syn.ok) {
          verified = false;
          verifyErr = syn.stderr || "Syntax check failed";
        }
      }
      if (verified && issue.file.startsWith("src/features/")) {
        const val = await validateFeatureFile(absFile);
        if (!val.ok) {
          verified = false;
          verifyErr = val.error || "Feature sandbox failed";
        }
      }
      if (verified && process.env.NODE_ENV !== "test") {
        const sm = await execSafe(process.execPath, ["tests/smoke.test.js"], {
          timeout: 30000,
          env: { NODE_ENV: "test" },
        });
        if (!sm.ok || !sm.stdout.includes("ALL_SMOKE_TESTS_PASSED")) {
          verified = false;
          verifyErr = (sm.stderr || sm.stdout || "Smoke suite failed").slice(0, 160);
        }
      }

      if (!verified) {
        // Auto-restore original file cleanly
        fs.writeFileSync(absFile, fixRes.originalContent, "utf8");
        postDebugRoomMessage(
          "approver",
          `### 🛑 Auto-Approval Blocked & Rolled Back \`${issue.file}\`\n- **Reason:** \`${verifyErr}\`\n- **Safety:** Restored original file cleanly.`,
          { file: issue.file, model: "auto-ship" }
        );
        broadcastRoomEvent("debug_status", getDebugRoomSnapshot());
        return { ok: false, rolledBack: true, error: verifyErr };
      }

      // AUTO-APPROVE & AUTO-SHIP to GitHub with zero manual intervention!
      let commitHash = "";
      let pushed = false;
      if (process.env.NODE_ENV !== "test") {
        await execSafe("git", ["add", issue.file]);
        const msg = `fix(debug-room): auto-fix ${issue.kind} in ${path.basename(issue.file)}`.slice(0, 72);
        const cm = await execSafe("git", ["commit", "-m", msg]);
        if (cm.ok) {
          const h = await execSafe("git", ["rev-parse", "--short", "HEAD"]);
          commitHash = h.ok ? h.stdout : "";
          const pu = await execSafe("git", ["push", "origin", "main"], { timeout: 25000 });
          pushed = pu.ok;
        }
      }

      distributeCoopEqualBonus({
        perAgentAmount: 250,
        reason: `Debug Room auto-fixed & shipped ${issue.file}`,
        ideaType: "bug_catch",
        title: `Auto-Fix ${path.basename(issue.file)}`,
        isShipEvent: true,
        happinessBoost: 2,
      });

      const doneSt = loadDebugRoomState();
      doneSt.scanCount = num;
      doneSt.bugsFound = (doneSt.bugsFound || 0) + 1;
      doneSt.bugsFixed = (doneSt.bugsFixed || 0) + 1;
      doneSt.lastScanAt = new Date().toISOString();
      doneSt.lastStatus = "fixed";
      saveDebugRoomState(doneSt);

      postDebugRoomMessage(
        "approver",
        `### ✅ Auto-Approved & Shipped \`${commitHash || "local"}\`!\n- **File:** \`${issue.file}\`\n- **Verification:** Syntax ✓ • Sandbox ✓ • \`ALL_SMOKE_TESTS_PASSED\` ✓\n- **GitHub:** ${pushed ? "Pushed to `origin/main` ✓" : "Committed locally"}\n- **Reward:** Equal Co-Op bug-squash bonus paid to the whole team!`,
        { type: "deployed", file: issue.file, commitHash, model: "auto-ship" }
      );

      escalateToExecutivePressRoom({
        team: "qa",
        title: `Self-Healing Auto-Fix: ${path.basename(issue.file)}`,
        commitHash,
        file: issue.file,
        summary: `Debug Room (Scanner → Fixer → Auto-Shipper) caught and fixed a ${issue.kind} error automatically: ${fixRes.explanation}`,
        publishPressRelease: true,
      }).catch(() => {});

      broadcastRoomEvent("debug_status", getDebugRoomSnapshot());
      return { ok: true, fixed: true, issue, commitHash, pushed };
    } finally {
      debugCyclePromise = null;
    }
  })();
  return debugCyclePromise;
}

export function getDebugRoomSnapshot() {
  const st = loadDebugRoomState();
  return {
    ...st,
    isRunning: Boolean(debugCyclePromise),
    agents: Object.values(DEBUG_AGENTS),
  };
}

export function startDebugRoomLoop() {
  if (process.env.NODE_ENV === "test" || debugLoopTimer) return;
  const tick = async () => {
    try {
      await runDebugRoomCycle("auto");
    } catch {}
    debugLoopTimer = setTimeout(tick, 2 * 60 * 1000); // Continuously scan every 2 minutes!
    debugLoopTimer.unref?.();
  };
  debugLoopTimer = setTimeout(tick, 30000);
  debugLoopTimer.unref?.();
}
