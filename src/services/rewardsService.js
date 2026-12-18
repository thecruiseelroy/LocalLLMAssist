import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const REWARDS_FILE = path.join(DATA_DIR, "agentRewards.json");

export const AGENT_COMP_TABLE = {
  scout: { id: "scout", name: "Scout", role: "App Researcher", color: "#38bdf8", baseSalary: 125000 },
  architect: { id: "architect", name: "Architect", role: "Tech Lead", color: "#a78bfa", baseSalary: 165000 },
  coder_alpha: { id: "coder_alpha", name: "Coder Alpha", role: "Lead Dev • Qwen 3.5", color: "#34d399", baseSalary: 175000 },
  coder_beta: { id: "coder_beta", name: "Coder Beta", role: "Perf Engineer • Qwen Coder", color: "#2dd4bf", baseSalary: 160000 },
  coder_gamma: { id: "coder_gamma", name: "Coder Gamma", role: "Verifier • Gemma 3", color: "#60a5fa", baseSalary: 145000 },
  senior: { id: "senior", name: "Senior Reviewer", role: "Principal Reviewer • Gemini", color: "#fb7185", baseSalary: 190000 },
  reviewer: { id: "reviewer", name: "Reviewer", role: "QA Lead", color: "#fbbf24", baseSalary: 140000 },
  shipper: { id: "shipper", name: "Shipper", role: "Release Engineer", color: "#fb923c", baseSalary: 135000 },
  nova: { id: "nova", name: "Nova", role: "Moonshot Visionary", color: "#e879f9", baseSalary: 170000 },
  orion: { id: "orion", name: "Orion", role: "Devil's Advocate & Pi Lead", color: "#f97316", baseSalary: 165000 },
  lyra: { id: "lyra", name: "Lyra", role: "Blunt UX Minimalist", color: "#facc15", baseSalary: 155000 },
};

export const IDEA_CATEGORIES = {
  voice_speed: { id: "voice_speed", label: "Voice & Response Speed", icon: "⚡" },
  dynamic_reasoning: { id: "dynamic_reasoning", label: "AI Reasoning & Grounding", icon: "🧠" },
  memory_cache: { id: "memory_cache", label: "Memory & Instant Cache", icon: "💾" },
  touch_ui: { id: "touch_ui", label: "5-Inch Touch HUD & Visuals", icon: "📺" },
  smart_home: { id: "smart_home", label: "Smart Home (Lights / Nest / TV)", icon: "🏠" },
  moonshot_ux: { id: "moonshot_ux", label: "Moonshot Experience & Automation", icon: "🚀" },
  bug_catch: { id: "bug_catch", label: "Bug Catch & Smart Veto", icon: "🛡️" },
};

let testMemoryState = null;

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function getRankTier(bonusesEarned) {
  const b = Number(bonusesEarned || 0);
  if (b >= 15000) return "VP of V.E.G.A.";
  if (b >= 8000) return "Partner";
  if (b >= 4000) return "Principal";
  if (b >= 1800) return "Staff";
  if (b >= 600) return "Senior";
  return "Core Team";
}

function buildInitialState() {
  const payroll = {};
  for (const [id, info] of Object.entries(AGENT_COMP_TABLE)) {
    payroll[id] = {
      ...info,
      bonusesEarned: 0,
      totalComp: info.baseSalary,
      wins: 0,
      saves: 0,
      streak: 0,
      tier: "Core Team",
      lastBonusAt: "",
    };
  }
  const ideaStats = {};
  for (const [id, cat] of Object.entries(IDEA_CATEGORIES)) {
    ideaStats[id] = {
      ...cat,
      proposed: 0,
      succeeded: 0,
      failed: 0,
      bonusesPaid: 0,
      recentWins: [],
    };
  }
  return {
    totalBonusesPaid: 0,
    payroll,
    ideaStats,
    payoutLog: [],
    updatedAt: new Date().toISOString(),
  };
}

export function loadRewardsState() {
  if (process.env.NODE_ENV === "test") {
    if (!testMemoryState) testMemoryState = buildInitialState();
    return testMemoryState;
  }
  ensureDataDir();
  const base = buildInitialState();
  try {
    if (!fs.existsSync(REWARDS_FILE)) {
      saveRewardsState(base);
      return base;
    }
    const parsed = JSON.parse(fs.readFileSync(REWARDS_FILE, "utf8"));
    const mergedPayroll = { ...base.payroll };
    for (const [id, rec] of Object.entries(parsed.payroll || {})) {
      if (mergedPayroll[id]) {
        const bonuses = Number(rec.bonusesEarned || 0);
        mergedPayroll[id] = {
          ...mergedPayroll[id],
          ...rec,
          baseSalary: mergedPayroll[id].baseSalary,
          totalComp: mergedPayroll[id].baseSalary + bonuses,
          tier: getRankTier(bonuses),
        };
      }
    }
    const mergedIdeas = { ...base.ideaStats };
    for (const [id, rec] of Object.entries(parsed.ideaStats || {})) {
      if (mergedIdeas[id]) {
        mergedIdeas[id] = { ...mergedIdeas[id], ...rec };
      }
    }
    return {
      totalBonusesPaid: Number(parsed.totalBonusesPaid || 0),
      payroll: mergedPayroll,
      ideaStats: mergedIdeas,
      payoutLog: Array.isArray(parsed.payoutLog) ? parsed.payoutLog : [],
      updatedAt: parsed.updatedAt || base.updatedAt,
    };
  } catch {
    return base;
  }
}

export function saveRewardsState(st) {
  const next = {
    ...st,
    updatedAt: new Date().toISOString(),
    payoutLog: Array.isArray(st.payoutLog) ? st.payoutLog.slice(0, 60) : [],
  };
  if (process.env.NODE_ENV === "test") {
    testMemoryState = next;
    return next;
  }
  ensureDataDir();
  const tmp = `${REWARDS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, REWARDS_FILE);
  return next;
}

export function classifyIdeaType(text = "", file = "") {
  const hay = `${text} ${file}`.toLowerCase();
  if (/\b(veto|bug|catch|rollback|smoke|test fail|reject)\b/.test(hay)) return "bug_catch";
  if (hay.includes("factcache") || /\b(cache|memory|ttl|recall|graph)\b/.test(hay)) return "memory_cache";
  if (hay.includes("lightsservice") || hay.includes("climateservice") || /\b(govee|light|nest|thermostat|tv|scene)\b/.test(hay)) {
    return "smart_home";
  }
  if (hay.includes("styles.css") || hay.includes("public/app.js") || /\b(touch|5-inch|hud|glow|css|ui|display|face)\b/.test(hay)) {
    return "touch_ui";
  }
  if (/\b(moonshot|autopilot|ambient|gesture|proactive|companion|cinema)\b/.test(hay)) return "moonshot_ux";
  if (/\b(voice|latency|fast|speed|tts|mic|stream|timeout)\b/.test(hay)) return "voice_speed";
  if (hay.includes("geminiservice") || /\b(reason|search|ground|ollama|qwen|prompt)\b/.test(hay)) return "dynamic_reasoning";
  return "voice_speed";
}

export function recordIdeaOutcome({ ideaType, succeeded = true, title = "", bonusPaid = 0 }) {
  const st = loadRewardsState();
  const key = IDEA_CATEGORIES[ideaType] ? ideaType : "voice_speed";
  const bucket = st.ideaStats[key];
  bucket.proposed += 1;
  if (succeeded) {
    bucket.succeeded += 1;
    if (title) {
      bucket.recentWins = [String(title).slice(0, 80), ...(bucket.recentWins || [])].slice(0, 5);
    }
  } else {
    bucket.failed += 1;
  }
  bucket.bonusesPaid += Number(bonusPaid || 0);
  saveRewardsState(st);
  return bucket;
}

export function recordAgentReward({
  agentId,
  amount = 250,
  reason = "Shipped verified upgrade",
  ideaType = "voice_speed",
  title = "",
  isSave = false,
}) {
  const st = loadRewardsState();
  const emp = st.payroll[agentId];
  if (!emp) return null;
  const bonus = Math.max(0, Math.round(Number(amount) || 0));
  if (!bonus) return null;

  emp.bonusesEarned += bonus;
  emp.totalComp = emp.baseSalary + emp.bonusesEarned;
  emp.tier = getRankTier(emp.bonusesEarned);
  emp.lastBonusAt = new Date().toISOString();
  if (isSave) {
    emp.saves += 1;
  } else {
    emp.wins += 1;
  }
  emp.streak += 1;
  st.totalBonusesPaid += bonus;

  const cat = IDEA_CATEGORIES[ideaType] || IDEA_CATEGORIES.voice_speed;
  const entry = {
    id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: emp.lastBonusAt,
    agentId,
    agentName: emp.name,
    color: emp.color,
    amount: bonus,
    reason: String(reason || "Performance bonus").slice(0, 140),
    ideaType: cat.id,
    ideaLabel: `${cat.icon} ${cat.label}`,
    title: String(title || "").slice(0, 80),
  };
  st.payoutLog.unshift(entry);
  saveRewardsState(st);
  return entry;
}

export function grantSeanBonus(agentId, amount = 500, reason = "Sean Spot Bonus") {
  const cleanAmount = Math.min(25000, Math.max(50, Math.round(Number(amount) || 500)));
  const entry = recordAgentReward({
    agentId,
    amount: cleanAmount,
    reason: reason || "Sean Spot Bonus — Great idea!",
    ideaType: "moonshot_ux",
    title: "Owner Spot Bonus",
    isSave: false,
  });
  if (!entry) return { ok: false, error: `Unknown agent: ${agentId}` };
  return { ok: true, entry, snapshot: getRewardsSnapshot() };
}

export function buildWinningIdeasContext() {
  const snap = getRewardsSnapshot();
  const proven = snap.ideaLeaderboard.filter((c) => c.proposed > 0).slice(0, 3);
  if (!proven.length) {
    return "High-bonus idea focus: fast local voice response, instant memory/cache wins, lightweight 5-inch touch HUD polish, and zero-bloat Govee/Nest smart home hooks.";
  }
  const summary = proven
    .map((c) => `${c.label} (${c.winRate}% ship rate, $${c.bonusesPaid.toLocaleString()} bonuses)`)
    .join("; ");
  return `Top-performing ideas that earned company bonuses so far: ${summary}. Lean into what actually ships and delights Sean!`;
}

export function getRewardsSnapshot() {
  const st = loadRewardsState();
  const leaderboard = Object.values(st.payroll).sort(
    (a, b) => b.bonusesEarned - a.bonusesEarned || b.totalComp - a.totalComp
  );
  const ideaLeaderboard = Object.values(st.ideaStats)
    .map((c) => ({
      ...c,
      winRate: c.proposed > 0 ? Math.round((c.succeeded / c.proposed) * 100) : 0,
    }))
    .sort((a, b) => b.succeeded - a.succeeded || b.bonusesPaid - a.bonusesPaid);

  const totalBasePayroll = leaderboard.reduce((acc, e) => acc + e.baseSalary, 0);
  return {
    totalBasePayroll,
    totalBonusesPaid: st.totalBonusesPaid,
    totalCompBudget: totalBasePayroll + st.totalBonusesPaid,
    leaderboard,
    ideaLeaderboard,
    payoutLog: st.payoutLog.slice(0, 25),
    updatedAt: st.updatedAt,
  };
}
