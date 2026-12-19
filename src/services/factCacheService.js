import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, "..", "..", "data");
const CACHE_FILE = path.join(DATA_DIR, "factsCache.json");

const MAX_ENTRIES = 150;

const STOP_WORDS = new Set([
  "hey", "vega", "jarvis", "bmo", "please", "can", "you", "could", "would", "tell", "me",
  "what", "whats", "who", "whos", "where", "when", "is", "are", "the", "a", "an", "of",
  "in", "on", "at", "for", "to", "currently", "current", "right", "now", "today", "todays",
  "search", "google", "look", "up", "find", "check", "online", "web", "about", "latest",
]);

const ALIASES = [
  [/\bu\.?\s*s\.?\s*a\.?\b/g, "united states"],
  [/\bu\.?\s*s\.?\b/g, "united states"],
  [/\bunited states of america\b/g, "united states"],
  [/\bamerica\b/g, "united states"],
  [/\bpm\b/g, "prime minister"],
  [/\bpres\b/g, "president"],
  [/\bbtc\b/g, "bitcoin"],
  [/\beth\b/g, "ethereum"],
  [/\bnvda\b/g, "nvidia"],
];

export function normalizeFactKey(query) {
  if (typeof query !== "string" || !query.length) return "";

  const cleaned = query
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .trim();

  if (!cleaned) return "";

  let s = cleaned;
  if (typeof ALIASES !== "undefined" && Array.isArray(ALIASES)) {
    for (let i = 0; i < ALIASES.length; i++) {
      const [pat, rep] = ALIASES[i];
      s = s.replace(pat, rep);
    }
  }

  const rawTokens = s.split(/\s+/);
  const stopWordsSet = typeof STOP_WORDS !== "undefined" ? STOP_WORDS : null;
  const seen = new Set();

  for (let i = 0; i < rawTokens.length; i++) {
    const w = rawTokens[i];
    if (w && (!stopWordsSet || !stopWordsSet.has(w))) {
      seen.add(w);
    }
  }

  if (seen.size === 0) return "";
  return Array.from(seen).sort().join(" ");
}

export function classifyFactTtlMs(query) {
  const lower = String(query || "").toLowerCase();
  const fastKeywords = [
    "bitcoin", "btc", "stock", "share", "price", "ethereum", "crypto", "exchange rate",
    "weather", "forecast", "temperature", "right now", "live score", "score",
  ];
  const newsKeywords = [
    "news", "headlines", "latest", "happening", "events", "today", "yesterday", "won", "winner", "recent", "recently",
  ];
  if (fastKeywords.some((kw) => lower.includes(kw))) {
    return 10 * 60 * 1000; // 10 minutes
  }
  if (newsKeywords.some((kw) => lower.includes(kw))) {
    return 90 * 60 * 1000; // 90 minutes
  }
  if (lower.includes("live") || lower.includes("recent")) {
    return 90 * 60 * 1000; // 90 minutes for live/recent news
  }
  return 7 * 24 * 60 * 60 * 1000; // 7 days for officeholders / current factual roles
}

function loadCacheFile() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return {};

    const raw = fs.readFileSync(CACHE_FILE, "utf8").trim();
    if (!raw) return {};

    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function saveCacheFile(obj) {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const now = Date.now();
    const inputEntries = obj && typeof obj === "object" ? Object.entries(obj) : [];
    const freshEntries = inputEntries
      .filter(([, v]) => v && typeof v === "object" && (typeof v.expiresAt !== "number" || v.expiresAt > now))
      .sort((a, b) => (b[1].fetchedAt || 0) - (a[1].fetchedAt || 0))
      .slice(0, MAX_ENTRIES);
    const trimmed = Object.fromEntries(freshEntries);
    const tmp = `${CACHE_FILE}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(trimmed, null, 2), "utf8");
    fs.renameSync(tmp, CACHE_FILE);
  } catch {}
}

export function lookupFactCache(query) {
  if (typeof query !== "string") return null;
  const key = normalizeFactKey(query);
  if (!key || key.indexOf(" ") === -1) return null;

  const cache = loadCacheFile();
  const entry = cache[key];
  if (!entry || typeof entry.speech !== "string") return null;

  if (typeof entry.expiresAt === "number" && entry.expiresAt <= Date.now()) {
    delete cache[key];
    queueMicrotask(() => saveCacheFile(cache));
    return null;
  }

  return { key, ...entry };
}

export function saveFactCache(query, speech, searchQuery = "") {
  const rawKey = normalizeFactKey(query);
  const key = typeof rawKey === "string" ? rawKey.trim() : String(rawKey || "").trim();
  if (!key || key.split(/\s+/).length < 2 || !speech) return null;

  const now = Date.now();
  const ttlMs = classifyFactTtlMs(query);
  const cache = loadCacheFile() || {};

  // Clean expired entries to avoid unchecked storage growth
  for (const k in cache) {
    if (Object.prototype.hasOwnProperty.call(cache, k)) {
      if (cache[k] && cache[k].expiresAt && cache[k].expiresAt <= now) {
        delete cache[k];
      }
    }
  }

  // Cap total cached entries to protect device memory/disk bounds
  const MAX_CACHE_ENTRIES = 200;
  const keys = Object.keys(cache);
  if (keys.length >= MAX_CACHE_ENTRIES) {
    keys.sort((a, b) => (cache[a].fetchedAt || 0) - (cache[b].fetchedAt || 0));
    const toRemove = keys.slice(0, (keys.length - MAX_CACHE_ENTRIES) + 1);
    toRemove.forEach((k) => delete cache[k]);
  }

  const entry = {
    query: String(query || "").trim(),
    searchQuery: String(searchQuery || "").trim(),
    speech: String(speech).trim(),
    fetchedAt: now,
    expiresAt: now + ttlMs,
    ttlMs,
  };

  cache[key] = entry;
  saveCacheFile(cache);
  return entry;
}

export function clearFactCache() {
  saveCacheFile({});
}
