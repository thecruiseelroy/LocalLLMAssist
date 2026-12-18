import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { postRoomMessage, broadcastRoomEvent } from "./agentWarRoomService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const PRESS_FILE = path.join(DATA_DIR, "pressRoom.json");

export const EXEC_AGENTS = {
  pm_dev: {
    id: "pm_dev",
    name: "PM Dev (Elena)",
    role: "Engineering PM • Knows Alpha, Beta & Gamma intimately",
    color: "#38bdf8",
    badge: "PM • DEV",
    directReports: ["Coder Alpha (fast Qwen 3 drafter)", "Coder Beta (perf-obsessed skeptic)", "Coder Gamma (calm Gemma 3 verifier)"],
  },
  pm_moonshot: {
    id: "pm_moonshot",
    name: "PM Moonshot (Marcus)",
    role: "Moonshot R&D PM • Knows Nova, Orion & Lyra intimately",
    color: "#c084fc",
    badge: "PM • R&D",
    directReports: ["Nova (bold dreamer)", "Orion (blunt Pi 5 realist)", "Lyra (5-inch UX perfectionist)"],
  },
  pm_qa: {
    id: "pm_qa",
    name: "PM QA & Ops (Priya)",
    role: "QA & Release PM • Knows QA Ops, Git Sync & Shipper intimately",
    color: "#22d3ee",
    badge: "PM • QA",
    directReports: ["QA Ops (Pi 5 & voice watchdog)", "Git Sync (repo hawk)", "Reviewer (smoke-test guardian)", "Shipper (release closer)"],
  },
  ceo: { id: "ceo", name: "Steve (CEO)", role: "Chief Executive Officer • Visionary", color: "#f8fafc", badge: "CEO" },
};

export const FORTUNE_500_ORG = [
  { tier: "Executive", role: "CEO", lead: "Steve (CEO)", reportsTo: "Sean (Board Chair)", scope: "Press Room Keynotes & Company Vision" },
  { tier: "Management", role: "VP Manager", lead: "Manager (Jordan)", reportsTo: "Steve (CEO)", scope: "Manages Elena, Marcus & Priya (PMs only)" },
  { tier: "Project Managers", role: "Engineering PM", lead: "PM Dev (Elena)", reportsTo: "Manager (Jordan)", scope: "Coder Alpha, Coder Beta, Coder Gamma, Architect, Senior" },
  { tier: "Project Managers", role: "Moonshot R&D PM", lead: "PM Moonshot (Marcus)", reportsTo: "Manager (Jordan)", scope: "Nova, Orion, Lyra" },
  { tier: "Project Managers", role: "QA & Release PM", lead: "PM QA & Ops (Priya)", reportsTo: "Manager (Jordan)", scope: "QA Ops, Git Sync, Reviewer, Shipper" },
];

let pressGenPromise = null;
let testMemoryState = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadPressRoomState() {
  if (process.env.NODE_ENV === "test") {
    if (!testMemoryState) {
      testMemoryState = { briefCount: 0, lastBriefAt: "", messages: [], briefs: [] };
    }
    return testMemoryState;
  }
  ensureDataDir();
  const initial = { briefCount: 0, lastBriefAt: "", messages: [], briefs: [] };
  try {
    if (!fs.existsSync(PRESS_FILE)) {
      savePressRoomState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(PRESS_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      briefs: Array.isArray(parsed.briefs) ? parsed.briefs : [],
    };
  } catch {
    return initial;
  }
}

export function savePressRoomState(st) {
  const next = {
    ...st,
    messages: Array.isArray(st.messages) ? st.messages.slice(-100) : [],
    briefs: Array.isArray(st.briefs) ? st.briefs.slice(0, 40) : [],
  };
  if (process.env.NODE_ENV === "test") {
    testMemoryState = next;
    return next;
  }
  ensureDataDir();
  const tmp = `${PRESS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, PRESS_FILE);
  return next;
}

export function postPressRoomMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = EXEC_AGENTS[agentId] || {
    id: agentId || "ceo",
    name: extra.agentName || "Steve (CEO)",
    role: extra.role || "Press Room",
    color: extra.color || "#f8fafc",
    badge: extra.badge || "CEO",
  };
  const st = loadPressRoomState();
  const msg = {
    id: `press-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "press",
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
  savePressRoomState(st);
  broadcastRoomEvent("press_message", msg);
  return msg;
}

async function generateSteveJobsKeynote({ title, commitHash, file, summary, teamLabel, pmName }) {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.SENIOR_GEMINI_API_KEY || "").trim();
  if (apiKey && process.env.NODE_ENV !== "test") {
    const models = [...new Set([process.env.SENIOR_REVIEWER_MODEL || "gemini-2.5-flash", "gemini-2.5-flash"])];
    for (const m of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const resp = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: {
              parts: [
                {
                  text: "You are Steve, the iconic Steve Jobs-style CEO of V.E.G.A. Labs (a Fortune 500-caliber personal AI company running on Sean's Raspberry Pi 5). Write a crisp, electrifying keynote Press Brief for the Press Room announcing this new GitHub release. Format in super-scannable ChatGPT Markdown: start with `## 🍎 Press Release: <Bold Headline>`, then 1 punchy opening line, then 3 crisp 1-sentence bullets (`- **What Just Shipped:** ...`, `- **Why It Changes Everything:** ...`, `- **One More Thing:** ...`). Never use walls of text.",
                },
              ],
            },
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: `Release Title: ${title}\nGitHub Commit: ${commitHash || "main"}\nFile / Area: ${file || "V.E.G.A. Core"}\nReported by: ${teamLabel} -> ${pmName} -> Manager -> CEO\nSummary: ${summary}`,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0.78,
              maxOutputTokens: 420,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
          signal: AbortSignal.timeout(18000),
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
        if (text) return { text, model: m };
      } catch {}
    }
  }

  return {
    model: "ceo-keynote",
    text: [
      `## 🍎 Press Release: ${title}`,
      `Today, V.E.G.A. Labs just pushed **\`${commitHash || "latest"}\`** to GitHub — and it's insanely great.`,
      `- **What Just Shipped:** ${summary || `Surgical upgrade to \`${file || "V.E.G.A. Core"}\` verified green by our QA & Release squads.`}`,
      `- **Why It Changes Everything:** Faster, cleaner, and engineered with obsessive focus on Sean's Raspberry Pi 5 experience.`,
      `- **One More Thing:** Reported cleanly up our chain (${teamLabel} → ${pmName} → Manager → CEO) with equal Co-Op rewards for everyone!`,
    ].join("\n"),
  };
}

// Full Fortune 500 Escalation Chain:
// Team -> Project Manager (pm_dev / pm_moonshot / pm_qa) -> Manager -> Steve (CEO) -> Press Room Brief!
export async function escalateToExecutivePressRoom({
  team = "dev", // "dev" | "moonshot" | "qa"
  title = "New V.E.G.A. Release",
  commitHash = "",
  file = "",
  summary = "",
  publishPressRelease = true,
}) {
  if (pressGenPromise && publishPressRelease) return pressGenPromise;

  const run = (async () => {
    try {
      const pmId = team === "moonshot" ? "pm_moonshot" : team === "qa" ? "pm_qa" : "pm_dev";
      const pm = EXEC_AGENTS[pmId];
      const teamLabel =
        team === "moonshot"
          ? "Moonshot R&D (Nova, Orion, Lyra)"
          : team === "qa"
            ? "QA & Cloud Ops (QA Ops, Git Sync, Reviewer, Shipper)"
            : "Core Engineering (Coder Alpha, Beta, Gamma, Architect)";

      const pmCheckInNote =
        team === "moonshot"
          ? "Nova brought the spark, Orion kept Pi 5 RAM honest, and Lyra nailed the 5-inch touch simplicity."
          : team === "qa"
            ? "QA Ops verified Pi 5 vitals & voice latency, Git Sync confirmed clean repo parity, and Shipper kept releases tight."
            : "Coder Alpha drafted cleanly, Coder Beta caught edge cases early, and Coder Gamma locked down final verification.";

      // Step 1: Project Manager (who knows each IC intimately) reports squad result upward to Manager (Jordan)
      postRoomMessage(
        pmId,
        `### 📊 ${pm.name} → @Manager Status Report\n- **Team Pulse:** ${pmCheckInNote}\n- **Completed:** **${title}**${commitHash ? ` (\`${commitHash}\`)` : ""}${file ? ` in \`${file}\`` : ""}\n- **Summary:** ${summary || "Squad is energized, balanced, and ready for executive briefing."}`,
        { file }
      );

      // Step 2: Manager (Jordan — who knows Elena, Marcus & Priya personally) consolidates & briefs Steve (CEO)
      postRoomMessage(
        "manager",
        `### 🏢 Manager (Jordan) → @Steve (CEO) Executive Brief\n- **PM Sign-Off:** Reviewed directly with **${pm.name}** — their squad is humming at full morale.\n- **Deliverable:** **${title}**${commitHash ? ` pushed to GitHub \`${commitHash}\`` : ""}\n- **Executive Ready:** All PM gates green — handing up to @Steve (CEO) for the Press Room!`,
        { file }
      );

      if (!publishPressRelease) {
        return { ok: true, escalated: true };
      }

      // Step 3: Steve (CEO) publishes the Keynote News Brief in #PRESS-ROOM!
      const keynote = await generateSteveJobsKeynote({
        title,
        commitHash,
        file,
        summary,
        teamLabel,
        pmName: pm.name,
      });

      const st = loadPressRoomState();
      const num = (st.briefCount || 0) + 1;
      const briefRecord = {
        id: `brief-${num}-${Date.now()}`,
        number: num,
        ts: new Date().toISOString(),
        title,
        commitHash: commitHash || "",
        file: file || "",
        team,
        pmName: pm.name,
        body: keynote.text,
      };
      st.briefCount = num;
      st.lastBriefAt = briefRecord.ts;
      st.briefs.unshift(briefRecord);
      savePressRoomState(st);

      postPressRoomMessage(
        "ceo",
        `${keynote.text}\n> **Chain of Command:** ${teamLabel} → **${pm.name}** → **Manager** → **Steve (CEO)** • Release #${num}${commitHash ? ` (\`${commitHash}\`)` : ""}`,
        { type: "deployed", commitHash, model: keynote.model }
      );

      broadcastRoomEvent("press_status", getPressRoomSnapshot());
      return { ok: true, brief: briefRecord };
    } finally {
      if (publishPressRelease) pressGenPromise = null;
    }
  })();

  if (publishPressRelease) pressGenPromise = run;
  return run;
}

export function getPressRoomSnapshot() {
  const st = loadPressRoomState();
  return {
    ...st,
    orgChart: FORTUNE_500_ORG,
    agents: Object.values(EXEC_AGENTS),
    isRunning: Boolean(pressGenPromise),
  };
}
