import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "..", "data");
const PROFILE_FILE = path.join(DATA_DIR, "userProfile.json");
const SKILLS_FILE = path.join(DATA_DIR, "learnedSkills.json");

export function loadLearnedSkills() {
  try {
    if (!fs.existsSync(SKILLS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(SKILLS_FILE, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLearnedSkill(skill) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const current = loadLearnedSkills().filter((s) => s.id !== skill.id);
  current.push({ ...skill, updatedAt: new Date().toISOString() });
  const trimmed = current.slice(-30);
  const tmp = `${SKILLS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2), "utf8");
  fs.renameSync(tmp, SKILLS_FILE);
  return trimmed;
}

export function loadUserProfile() {
  try {
    if (!fs.existsSync(PROFILE_FILE)) return null;
    return JSON.parse(fs.readFileSync(PROFILE_FILE, "utf8"));
  } catch {
    return null;
  }
}

export function saveUserProfile(profile) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const next = {
    ...(profile || {}),
    updatedAt: new Date().toISOString(),
  };
  const tmp = `${PROFILE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, PROFILE_FILE);
  return next;
}

export function appendLearnedSignal(signalText) {
  const clean = String(signalText || "").trim();
  if (!clean) return null;
  const prof = loadUserProfile() || { learnedSignals: [] };
  if (!Array.isArray(prof.learnedSignals)) prof.learnedSignals = [];
  if (!prof.learnedSignals.includes(clean)) {
    prof.learnedSignals.push(clean);
    if (prof.learnedSignals.length > 40) {
      prof.learnedSignals = prof.learnedSignals.slice(-40);
    }
    return saveUserProfile(prof);
  }
  return prof;
}

export function buildCompactProfileContext() {
  const p = loadUserProfile();
  if (!p) return "";
  const name = p.user?.preferredName || "Sean";
  const loc = p.user?.location || "Edmonton, AB";
  const interests = [
    ...(p.interests?.sportsAndFitness || []).slice(0, 2),
    ...(p.interests?.financeAndMarkets || []).slice(0, 2),
    ...(p.interests?.techAndHome || []).slice(0, 2),
    ...(p.interests?.lifestyle || []).slice(0, 2),
  ].join("; ");
  return `User: ${name} (${loc}). Personal interests ONLY: ${interests}. Strictly NO SEO, NO marketing, NO work or agency topics — build fun personal home-AI/smart-home/hobby upgrades only.`;
}
