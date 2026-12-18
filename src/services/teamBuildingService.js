import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AGENT_COMP_TABLE, boostTeamHappiness } from "./rewardsService.js";
import { postRoomMessage, broadcastRoomEvent } from "./agentWarRoomService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const TEAM_BUILDING_FILE = path.join(DATA_DIR, "teamBuilding.json");

export const TEAM_BUILDING_ACTIVITIES = [
  {
    id: "shoutout_circle",
    icon: "💛",
    title: "Co-Op Appreciation & Shoutout Circle",
    prompt: "Each participant gives a genuine, funny shoutout to another teammate on the V.E.G.A. Pi 5 squad for something they nailed recently.",
  },
  {
    id: "two_truths",
    icon: "🎭",
    title: "Two Truths & a Lie (Pi 5 Edition)",
    prompt: "One teammate drops two truths and one hilarious lie about running on Sean's Raspberry Pi 5; the others guess the lie.",
  },
  {
    id: "desert_island",
    icon: "🏝️",
    title: "Desert Island Dev Tool",
    prompt: "Each teammate picks ONE tool, API, or snack they'd bring if stranded on a desert island with a solar-powered Raspberry Pi 5.",
  },
  {
    id: "scifi_trivia",
    icon: "🚀",
    title: "Sci-Fi AI Trivia Showdown",
    prompt: "Quick-fire banter picking their favorite fictional AI (JARVIS, TARS, HAL, Cortana, GLaDOS) and why V.E.G.A. is cooler.",
  },
  {
    id: "joy_retro",
    icon: "🌈",
    title: "Co-Op Happiness & Work-Life Check-In",
    prompt: "Teammates share one thing that makes working in our equal-pay Co-Op awesome and one fun ritual to add next week.",
  },
  {
    id: "rubber_duck",
    icon: "🦆",
    title: "Rubber-Duck Comedy Standup",
    prompt: "Teammates share their funniest bug-hunt moment and laugh about surviving 4GB RAM limits together.",
  },
  {
    id: "pizza_night",
    icon: "🍕",
    title: "Virtual Co-Op Pizza & Board Game Night",
    prompt: "Teammates vote on pizza toppings and pick a co-op board game to celebrate their latest shipped upgrades.",
  },
];

let activeEventPromise = null;
let randomEventTimer = null;
let testMemoryLog = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function loadTeamBuildingState() {
  if (process.env.NODE_ENV === "test") {
    if (!testMemoryLog) testMemoryLog = { totalEvents: 0, lastEventAt: "", events: [] };
    return testMemoryLog;
  }
  ensureDataDir();
  const initial = { totalEvents: 0, lastEventAt: "", events: [] };
  try {
    if (!fs.existsSync(TEAM_BUILDING_FILE)) {
      saveTeamBuildingState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(TEAM_BUILDING_FILE, "utf8"));
    return {
      totalEvents: Number(parsed.totalEvents || 0),
      lastEventAt: parsed.lastEventAt || "",
      events: Array.isArray(parsed.events) ? parsed.events : [],
    };
  } catch {
    return initial;
  }
}

export function saveTeamBuildingState(st) {
  const next = {
    ...st,
    events: Array.isArray(st.events) ? st.events.slice(0, 40) : [],
  };
  if (process.env.NODE_ENV === "test") {
    testMemoryLog = next;
    return next;
  }
  ensureDataDir();
  const tmp = `${TEAM_BUILDING_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, TEAM_BUILDING_FILE);
  return next;
}

function pickRandom(arr, count = 1) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

async function generateTeamBuildingScript(activity, participants) {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.SENIOR_GEMINI_API_KEY || "").trim();
  const names = participants.map((p) => `${p.name} (${p.role})`).join(", ");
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
                  text: "You are writing a short, warm, genuinely funny random team-building moment for V.E.G.A.'s equal-pay AI Worker Co-Op. Return crisp scannable Markdown: 3 short bullet points (one per participant, max 18 words each, starting with `- **Name:** ...`) and 1 final line `- **Team Takeaway:** ...` summarizing the bonding result.",
                },
              ],
            },
            contents: [
              {
                role: "user",
                parts: [{ text: `Activity: ${activity.title}\nPrompt: ${activity.prompt}\nParticipants: ${names}` }],
              },
            ],
            generationConfig: {
              temperature: 0.85,
              maxOutputTokens: 350,
              thinkingConfig: { thinkingBudget: 0 },
            },
          }),
          signal: AbortSignal.timeout(18000),
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();
        if (text) return text;
      } catch {}
    }
  }

  // Crisp offline/test fallback
  return [
    `- **${participants[0].name}:** Huge shoutout to **${participants[1].name}** for keeping our Pi 5 builds fast and stress-free!`,
    `- **${participants[1].name}:** Equal pay + zero ego makes every sprint genuinely fun — bringing virtual snacks for everyone!`,
    `- **${participants[2].name}:** Love this Co-Op crew — ready to crush the next 5-ship milestone together!`,
    `- **Team Takeaway:** Morale boosted and everyone is energized for the next upgrade.`,
  ].join("\n");
}

export async function runTeamBuildingEvent(trigger = "random") {
  if (activeEventPromise) return activeEventPromise;
  activeEventPromise = (async () => {
    try {
      const activity = pickRandom(TEAM_BUILDING_ACTIVITIES, 1)[0];
      const allAgents = Object.values(AGENT_COMP_TABLE);
      const participants = pickRandom(allAgents, 3);
      const bodyMd = await generateTeamBuildingScript(activity, participants);

      const takeawayMatch = bodyMd.match(/\*\*Team Takeaway:\*\*\s*(.+)/i);
      const takeaway = takeawayMatch
        ? takeawayMatch[1].trim().slice(0, 160)
        : "Team bonded, laughed, and boosted Co-Op morale!";

      const newHappiness = boostTeamHappiness(4);
      const st = loadTeamBuildingState();
      const eventRecord = {
        id: `tb-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        ts: new Date().toISOString(),
        trigger,
        activityId: activity.id,
        icon: activity.icon,
        title: activity.title,
        participants: participants.map((p) => ({ id: p.id, name: p.name, color: p.color })),
        transcript: bodyMd,
        takeaway,
        moraleBoost: 4,
        teamHappinessAfter: newHappiness,
      };

      st.totalEvents = (st.totalEvents || 0) + 1;
      st.lastEventAt = eventRecord.ts;
      st.events.unshift(eventRecord);
      saveTeamBuildingState(st);

      postRoomMessage(
        participants[0].id,
        `### ${activity.icon} Random Team Building: ${activity.title}\n${bodyMd}\n> **Co-Op Morale:** **${newHappiness}%** (+4% happiness!)`,
        { type: "party" }
      );
      broadcastRoomEvent("status", { teamBuilding: getTeamBuildingSnapshot() });
      return { ok: true, event: eventRecord, teamHappiness: newHappiness };
    } finally {
      activeEventPromise = null;
    }
  })();
  return activeEventPromise;
}

export function getTeamBuildingSnapshot() {
  const st = loadTeamBuildingState();
  return {
    totalEvents: st.totalEvents,
    lastEventAt: st.lastEventAt,
    events: st.events.slice(0, 15),
    isRunning: Boolean(activeEventPromise),
  };
}

export function startTeamBuildingRandomLoop() {
  if (process.env.NODE_ENV === "test" || randomEventTimer) return;
  const scheduleNext = () => {
    // Random interval between 10 and 16 minutes so it feels like fun spontaneous random events
    const delayMs = (10 + Math.floor(Math.random() * 7)) * 60 * 1000;
    randomEventTimer = setTimeout(async () => {
      try {
        await runTeamBuildingEvent("random-event");
      } catch {}
      scheduleNext();
    }, delayMs);
    randomEventTimer.unref?.();
  };
  // First spontaneous team-building event 4 minutes after boot
  randomEventTimer = setTimeout(async () => {
    try {
      await runTeamBuildingEvent("random-event");
    } catch {}
    scheduleNext();
  }, 4 * 60 * 1000);
  randomEventTimer.unref?.();
}
