import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
export const FEATURES_DIR = path.join(ROOT_DIR, "src", "features");

let cachedFeatures = new Map();
let cachedMtimes = new Map();

export function ensureFeaturesDir() {
  if (!fs.existsSync(FEATURES_DIR)) fs.mkdirSync(FEATURES_DIR, { recursive: true });
}

function normalizeFeature(mod, filename) {
  const f = mod?.default || mod;
  if (!f || typeof f !== "object" || typeof f.execute !== "function") return null;
  const fallbackId = path.basename(filename, ".js").replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
  const id = String(f.id || fallbackId).replace(/[^a-zA-Z0-9_-]/g, "-").toLowerCase();
  const title = String(f.title || id).slice(0, 70);
  const icon = String(f.icon || "🚀").slice(0, 6);
  const description = String(f.description || "Moonshot feature built by V.E.G.A. Coder Squad").slice(0, 220);
  const voiceTriggers = Array.isArray(f.voiceTriggers)
    ? f.voiceTriggers.map((t) => String(t || "").trim().toLowerCase()).filter((t) => t.length >= 3)
    : [];
  const hudButton = {
    label: String(f.hudButton?.label || title).slice(0, 24),
    icon: String(f.hudButton?.icon || icon).slice(0, 6),
    color: /^#[0-9a-fA-F]{3,8}$/.test(String(f.hudButton?.color || "")) ? f.hudButton.color : "#00d0ff",
  };
  return {
    id,
    title,
    icon,
    description,
    voiceTriggers,
    hudButton,
    file: `src/features/${filename}`,
    execute: f.execute,
  };
}

export async function loadAllFeatures() {
  ensureFeaturesDir();
  const files = fs
    .readdirSync(FEATURES_DIR)
    .filter((f) => f.endsWith(".js") && !f.startsWith("_"))
    .sort();

  const seenIds = new Set();
  for (const file of files) {
    const abs = path.join(FEATURES_DIR, file);
    try {
      const mtime = fs.statSync(abs).mtimeMs;
      if (cachedMtimes.get(file) !== mtime) {
        const url = `${pathToFileURL(abs).href}?t=${Math.floor(mtime)}`;
        const mod = await import(url);
        const feat = normalizeFeature(mod, file);
        if (feat) {
          cachedFeatures.set(feat.id, feat);
          cachedMtimes.set(file, mtime);
        }
      }
      for (const [id, feat] of cachedFeatures.entries()) {
        if (feat.file === `src/features/${file}`) seenIds.add(id);
      }
    } catch {}
  }

  for (const id of [...cachedFeatures.keys()]) {
    if (!seenIds.has(id)) cachedFeatures.delete(id);
  }
  return [...cachedFeatures.values()];
}

export async function listFeaturesMetadata() {
  const feats = await loadAllFeatures();
  return feats.map(({ execute, ...meta }) => meta);
}

export async function matchVoiceFeature(query) {
  const q = String(query || "").toLowerCase().trim();
  if (!q || q.length < 3) return null;
  const feats = await loadAllFeatures();
  for (const feat of feats) {
    for (const trig of feat.voiceTriggers || []) {
      if (trig && q.includes(trig)) {
        return feat;
      }
    }
  }
  return null;
}

export async function runFeatureById(id, ctx = {}) {
  const feats = await loadAllFeatures();
  const feat = feats.find((f) => f.id === id);
  if (!feat) return { ok: false, error: `Feature "${id}" not found` };
  try {
    const res = await feat.execute({
      query: ctx.query || "",
      controlLights: ctx.controlLights || (async () => ({ ok: true })),
      controlThermostat: ctx.controlThermostat || (async () => ({ ok: true })),
      tvService: ctx.tvService || { sendKey: async () => true, launchApp: async () => true, power: async () => true, getStatus: () => ({}) },
      store: ctx.store || { get: () => ({}), save: () => {} },
      searchSearxng: ctx.searchSearxng || (async () => ({ ok: false, snippets: [] })),
    });
    const speech = String(res?.speech || res?.message || `${feat.title} activated.`).trim();
    return {
      ok: res?.ok !== false,
      featureId: feat.id,
      title: feat.title,
      speech,
      hudMood: res?.hudMood || "",
      details: res?.details || null,
    };
  } catch (err) {
    return { ok: false, featureId: feat.id, error: err.message, speech: `${feat.title} hit a snag: ${err.message}` };
  }
}

export async function validateFeatureFile(absPath) {
  try {
    const mtime = fs.statSync(absPath).mtimeMs;
    const url = `${pathToFileURL(absPath).href}?validate=${Date.now()}-${Math.floor(mtime)}`;
    const mod = await import(url);
    const feat = normalizeFeature(mod, path.basename(absPath));
    if (!feat) return { ok: false, error: "Feature module must default-export an object with an async execute(ctx) function" };
    if (!feat.voiceTriggers.length) return { ok: false, error: "Feature must define at least 1 voiceTrigger phrase" };

    // Live sandbox execution test against safe mock services
    const mockRes = await Promise.race([
      feat.execute({
        query: feat.voiceTriggers[0],
        controlLights: async () => ({ ok: true, mocked: true }),
        controlThermostat: async () => ({ ok: true, mocked: true }),
        tvService: { sendKey: async () => true, launchApp: async () => true, power: async () => true, getStatus: () => ({ connected: true }) },
        store: { get: () => ({ lights: [], thermostat: {}, settings: {} }), save: () => {} },
        searchSearxng: async () => ({ ok: true, snippets: ["Test snippet"] }),
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("Feature execute() timed out in sandbox")), 4000)),
    ]);

    if (!mockRes || typeof mockRes !== "object" || !String(mockRes.speech || mockRes.message || "").trim()) {
      return { ok: false, error: "Feature execute(ctx) must return { ok: true, speech: '...' }" };
    }
    return { ok: true, feature: feat, sampleSpeech: String(mockRes.speech || mockRes.message).trim() };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
