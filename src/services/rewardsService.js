import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const REWARDS_FILE = path.join(DATA_DIR, "agentRewards.json");

// Worker Co-Op Equal Pay: Every team member earns the exact same fair, equitable base wage!
export const COOP_EQUAL_BASE_SALARY = 150000;

export const AGENT_COMP_TABLE = {
  ceo: { id: "ceo", name: "Steve (CEO)", role: "Chief Executive Officer • Visionary", color: "#f8fafc", baseSalary: COOP_EQUAL_BASE_SALARY },
  manager: { id: "manager", name: "Manager (Jordan)", role: "VP of Delivery • Manages PMs", color: "#06b6d4", baseSalary: COOP_EQUAL_BASE_SALARY },
  pm_dev: { id: "pm_dev", name: "PM Dev (Elena)", role: "Engineering PM • Leads Coder Squad", color: "#38bdf8", baseSalary: COOP_EQUAL_BASE_SALARY },
  pm_moonshot: { id: "pm_moonshot", name: "PM Moonshot (Marcus)", role: "Moonshot R&D PM • Leads R&D Lab", color: "#c084fc", baseSalary: COOP_EQUAL_BASE_SALARY },
  pm_qa: { id: "pm_qa", name: "PM QA & Ops (Priya)", role: "QA & Release PM • Leads QA & Shipper", color: "#22d3ee", baseSalary: COOP_EQUAL_BASE_SALARY },
  scout: { id: "scout", name: "Scout", role: "App Researcher", color: "#38bdf8", baseSalary: COOP_EQUAL_BASE_SALARY },
  architect: { id: "architect", name: "Architect", role: "Tech Lead", color: "#a78bfa", baseSalary: COOP_EQUAL_BASE_SALARY },
  coder_alpha: { id: "coder_alpha", name: "Coder Alpha", role: "Lead Dev • Qwen 3.5", color: "#34d399", baseSalary: COOP_EQUAL_BASE_SALARY },
  coder_beta: { id: "coder_beta", name: "Coder Beta", role: "Perf Engineer • Qwen Coder", color: "#2dd4bf", baseSalary: COOP_EQUAL_BASE_SALARY },
  coder_gamma: { id: "coder_gamma", name: "Coder Gamma", role: "Verifier • Gemma 3", color: "#60a5fa", baseSalary: COOP_EQUAL_BASE_SALARY },
  senior: { id: "senior", name: "Senior Reviewer", role: "Principal Reviewer • Gemini", color: "#fb7185", baseSalary: COOP_EQUAL_BASE_SALARY },
  reviewer: { id: "reviewer", name: "Reviewer", role: "QA Lead", color: "#fbbf24", baseSalary: COOP_EQUAL_BASE_SALARY },
  shipper: { id: "shipper", name: "Shipper", role: "Release Engineer", color: "#fb923c", baseSalary: COOP_EQUAL_BASE_SALARY },
  nova: { id: "nova", name: "Nova", role: "Moonshot Visionary", color: "#e879f9", baseSalary: COOP_EQUAL_BASE_SALARY },
  orion: { id: "orion", name: "Orion", role: "Devil's Advocate & Pi Lead", color: "#f97316", baseSalary: COOP_EQUAL_BASE_SALARY },
  lyra: { id: "lyra", name: "Lyra", role: "Blunt UX Minimalist", color: "#facc15", baseSalary: COOP_EQUAL_BASE_SALARY },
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

function getCoopBadge(bonusesEarned) {
  const b = Number(bonusesEarned || 0);
  if (b >= 15000) return "Co-Op Legend";
  if (b >= 8000) return "Founding Comrade";
  if (b >= 4000) return "Guild Steward";
  if (b >= 1800) return "Senior Member";
  if (b >= 600) return "Active Member";
  return "Co-Op Member";
}

function buildInitialState() {
  const payroll = {};
  for (const [id, info] of Object.entries(AGENT_COMP_TABLE)) {
    payroll[id] = {
      ...info,
      baseSalary: COOP_EQUAL_BASE_SALARY,
      bonusesEarned: 0,
      totalComp: COOP_EQUAL_BASE_SALARY,
      wins: 0,
      saves: 0,
      streak: 0,
      happiness: 90,
      tier: "Co-Op Member",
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
    model: "Equal Co-Op Profit Sharing",
    totalBonusesPaid: 0,
    totalShips: 0,
    nextMilestoneAt: 5,
    teamHappiness: 90,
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
          baseSalary: COOP_EQUAL_BASE_SALARY,
          totalComp: COOP_EQUAL_BASE_SALARY + bonuses,
          happiness: Math.min(100, Math.max(50, Number(rec.happiness ?? 90))),
          tier: getCoopBadge(bonuses),
        };
      }
    }
    const mergedIdeas = { ...base.ideaStats };
    for (const [id, rec] of Object.entries(parsed.ideaStats || {})) {
      if (mergedIdeas[id]) {
        mergedIdeas[id] = { ...mergedIdeas[id], ...rec };
      }
    }
    const totalShips = Number(parsed.totalShips || 0);
    return {
      model: "Equal Co-Op Profit Sharing",
      totalBonusesPaid: Number(parsed.totalBonusesPaid || 0),
      totalShips,
      nextMilestoneAt: Math.floor(totalShips / 5) * 5 + 5,
      teamHappiness: Math.min(100, Math.max(50, Number(parsed.teamHappiness ?? 90))),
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
    payoutLog: Array.isArray(st.payoutLog) ? st.payoutLog.slice(0, 80) : [],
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
  emp.tier = getCoopBadge(emp.bonusesEarned);
  emp.happiness = Math.min(100, (emp.happiness || 90) + 1);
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
    reason: String(reason || "Co-Op bonus").slice(0, 140),
    ideaType: cat.id,
    ideaLabel: `${cat.icon} ${cat.label}`,
    title: String(title || "").slice(0, 80),
  };
  st.payoutLog.unshift(entry);
  saveRewardsState(st);
  return entry;
}

// Equitable Co-Op Distribution: EVERY team member receives the EXACT SAME bonus when a task completes!
export function distributeCoopEqualBonus({
  perAgentAmount = 350,
  reason = "Task completed — equal Co-Op profit share!",
  ideaType = "voice_speed",
  title = "",
  isShipEvent = false,
  happinessBoost = 2,
}) {
  const st = loadRewardsState();
  const members = Object.values(st.payroll);
  const perMember = Math.max(50, Math.round(Number(perAgentAmount) || 350));
  const now = new Date().toISOString();
  const cat = IDEA_CATEGORIES[ideaType] || IDEA_CATEGORIES.voice_speed;

  let totalPaid = 0;
  for (const emp of members) {
    emp.bonusesEarned += perMember;
    emp.totalComp = emp.baseSalary + emp.bonusesEarned;
    emp.tier = getCoopBadge(emp.bonusesEarned);
    emp.wins += 1;
    emp.streak += 1;
    emp.happiness = Math.min(100, (emp.happiness || 90) + happinessBoost);
    emp.lastBonusAt = now;
    totalPaid += perMember;
  }
  st.totalBonusesPaid += totalPaid;
  st.teamHappiness = Math.min(100, Math.round(members.reduce((a, m) => a + m.happiness, 0) / members.length));

  st.payoutLog.unshift({
    id: `coop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: now,
    agentId: "all",
    agentName: `All ${members.length} Co-Op Members`,
    color: "#34d399",
    amount: totalPaid,
    perAgentAmount: perMember,
    reason: `${reason} ($${perMember.toLocaleString()} each)`,
    ideaType: cat.id,
    ideaLabel: `${cat.icon} ${cat.label}`,
    title: String(title || "").slice(0, 80),
  });

  // Track every-5-ships milestone!
  let milestoneHit = false;
  let milestoneTotal = 0;
  let shipNumber = st.totalShips;
  if (isShipEvent) {
    st.totalShips = (st.totalShips || 0) + 1;
    shipNumber = st.totalShips;
    st.nextMilestoneAt = Math.floor(st.totalShips / 5) * 5 + 5;
    if (st.totalShips > 0 && st.totalShips % 5 === 0) {
      milestoneHit = true;
      const milestonePerMember = 1000;
      for (const emp of members) {
        emp.bonusesEarned += milestonePerMember;
        emp.totalComp = emp.baseSalary + emp.bonusesEarned;
        emp.tier = getCoopBadge(emp.bonusesEarned);
        emp.happiness = 100;
        emp.lastBonusAt = now;
        milestoneTotal += milestonePerMember;
      }
      st.totalBonusesPaid += milestoneTotal;
      st.teamHappiness = 100;
      st.payoutLog.unshift({
        id: `mile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ts: now,
        agentId: "all",
        agentName: `🎉 5-SHIP MILESTONE (#${st.totalShips} Ships!)`,
        color: "#fcd34d",
        amount: milestoneTotal,
        perAgentAmount: milestonePerMember,
        reason: `Every-5-Ships Co-Op Dividend! +$${milestonePerMember.toLocaleString()} equal bonus to every single member!`,
        ideaType: cat.id,
        ideaLabel: "🚢 5-Ship Milestone Dividend",
        title: `Ship Milestone #${st.totalShips}`,
      });
    }
  }

  saveRewardsState(st);
  return {
    memberCount: members.length,
    perMember,
    totalPaid,
    shipNumber,
    milestoneHit,
    milestoneTotal,
    teamHappiness: st.teamHappiness,
  };
}

export function boostTeamHappiness(delta = 4) {
  const st = loadRewardsState();
  const members = Object.values(st.payroll);
  for (const emp of members) {
    emp.happiness = Math.min(100, Math.max(50, (emp.happiness || 90) + delta));
  }
  st.teamHappiness = Math.min(100, Math.round(members.reduce((a, m) => a + m.happiness, 0) / members.length));
  saveRewardsState(st);
  return st.teamHappiness;
}

export function grantSeanBonus(agentId, amount = 500, reason = "Sean Co-Op Spot Bonus") {
  const cleanAmount = Math.min(25000, Math.max(50, Math.round(Number(amount) || 500)));
  if (agentId === "all") {
    const res = distributeCoopEqualBonus({
      perAgentAmount: cleanAmount,
      reason: reason || "Sean Equal Co-Op Bonus for Everyone!",
      ideaType: "moonshot_ux",
      title: "Owner Equal Co-Op Bonus",
    });
    return {
      ok: true,
      entry: {
        agentId: "all",
        agentName: `All ${res.memberCount} Co-Op Members`,
        amount: res.totalPaid,
        perAgentAmount: res.perMember,
        reason: reason || "Sean Equal Co-Op Bonus for Everyone!",
      },
      snapshot: getRewardsSnapshot(),
    };
  }
  const entry = recordAgentReward({
    agentId,
    amount: cleanAmount,
    reason: reason || "Sean Spot Bonus — Great teamwork!",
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
    return `Equal Co-Op Team (Morale: ${snap.teamHappiness}%, Ships: ${snap.totalShips}, next 5-ship dividend at #${snap.nextMilestoneAt}). Focus on fast local voice, memory/cache wins, crisp 5-inch HUD polish, and smart home hooks.`;
  }
  const summary = proven
    .map((c) => `${c.label} (${c.winRate}% ship rate, $${c.bonusesPaid.toLocaleString()} shared)`)
    .join("; ");
  return `Equal Co-Op Morale: ${snap.teamHappiness}% (${snap.totalShips} ships; next $1,000/member dividend at ship #${snap.nextMilestoneAt}). Top winning idea types: ${summary}.`;
}

export function getRewardsSnapshot() {
  const st = loadRewardsState();
  const leaderboard = Object.values(st.payroll).sort(
    (a, b) => b.bonusesEarned - a.bonusesEarned || a.name.localeCompare(b.name)
  );
  const ideaLeaderboard = Object.values(st.ideaStats)
    .map((c) => ({
      ...c,
      winRate: c.proposed > 0 ? Math.round((c.succeeded / c.proposed) * 100) : 0,
    }))
    .sort((a, b) => b.succeeded - a.succeeded || b.bonusesPaid - a.bonusesPaid);

  const totalBasePayroll = leaderboard.reduce((acc, e) => acc + e.baseSalary, 0);
  return {
    model: st.model || "Equal Co-Op Profit Sharing",
    equalBaseSalary: COOP_EQUAL_BASE_SALARY,
    totalBasePayroll,
    totalBonusesPaid: st.totalBonusesPaid,
    totalCompBudget: totalBasePayroll + st.totalBonusesPaid,
    totalShips: st.totalShips || 0,
    nextMilestoneAt: st.nextMilestoneAt || 5,
    shipsUntilMilestone: Math.max(1, (st.nextMilestoneAt || 5) - (st.totalShips || 0)),
    teamHappiness: st.teamHappiness || 90,
    leaderboard,
    ideaLeaderboard,
    payoutLog: st.payoutLog.slice(0, 25),
    updatedAt: st.updatedAt,
  };
}
