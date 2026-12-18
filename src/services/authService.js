import crypto from "node:crypto";
import fs from "node:fs";

const SESSION_COOKIE = "vega_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString("hex");
const loginAttempts = new Map();

function getAuthSecret() {
  return process.env.AGENT_AUTH_SECRET || process.env.STEAM_HELPER_TOKEN || EPHEMERAL_SECRET;
}

export function getClientIp(req) {
  const cf = req?.headers?.["cf-connecting-ip"];
  if (cf) return String(cf).split(",")[0].trim();
  const xff = req?.headers?.["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return String(req?.socket?.remoteAddress || req?.connection?.remoteAddress || "");
}

export function isLocalLanRequest(req) {
  if (!req) return true;
  if (req.headers?.["cf-connecting-ip"] || req.headers?.["cf-ray"] || req.headers?.["x-forwarded-for"]) {
    return false;
  }
  let ip = String(req.socket?.remoteAddress || "");
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (ip === "127.0.0.1" || ip === "::1" || ip === "localhost") return true;
  if (ip.startsWith("192.168.") || ip.startsWith("10.")) return true;
  const m172 = ip.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  return false;
}

export function hashPassword(password, saltHex = crypto.randomBytes(16).toString("hex")) {
  const derived = crypto.pbkdf2Sync(String(password || ""), saltHex, 100000, 32, "sha256").toString("hex");
  return `${saltHex}:${derived}`;
}

export function isAuthConfigured() {
  return Boolean(process.env.AGENT_PORTAL_PASS_HASH || process.env.AGENT_PORTAL_PASS);
}

export function verifyCredentials(username, password) {
  const expectedUser = (process.env.AGENT_PORTAL_USER || "sean").trim().toLowerCase();
  const gotUser = String(username || "").trim().toLowerCase();
  const gotPass = String(password || "");
  if (!gotUser || !gotPass || gotUser !== expectedUser) return false;

  const hashSpec = (process.env.AGENT_PORTAL_PASS_HASH || "").trim();
  if (hashSpec && hashSpec.includes(":")) {
    const [saltHex, expectedHex] = hashSpec.split(":");
    const actualBuf = crypto.pbkdf2Sync(gotPass, saltHex, 100000, 32, "sha256");
    const expectedBuf = Buffer.from(expectedHex, "hex");
    return actualBuf.length === expectedBuf.length && crypto.timingSafeEqual(actualBuf, expectedBuf);
  }

  const plainPass = process.env.AGENT_PORTAL_PASS || "";
  if (!plainPass) return false;
  const a = Buffer.from(gotPass, "utf8");
  const b = Buffer.from(plainPass, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function checkLoginRateLimit(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return { allowed: true };
  if (now - entry.firstAt > 5 * 60 * 1000) {
    loginAttempts.delete(ip);
    return { allowed: true };
  }
  if (entry.count >= 5) {
    return { allowed: false, retryAfterSec: Math.ceil((5 * 60 * 1000 - (now - entry.firstAt)) / 1000) };
  }
  return { allowed: true };
}

export function recordLoginFailure(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.firstAt > 5 * 60 * 1000) {
    loginAttempts.set(ip, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(ip) {
  loginAttempts.delete(ip);
}

export function createSessionToken(username) {
  const payload = Buffer.from(
    JSON.stringify({ u: username, exp: Date.now() + SESSION_TTL_MS }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac("sha256", getAuthSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data?.u || !data?.exp || Date.now() > Number(data.exp)) return null;
    return data;
  } catch {
    return null;
  }
}

export function getAuthenticatedUser(req) {
  const cookies = parseCookies(req?.headers?.cookie || "");
  const session = verifySessionToken(cookies[SESSION_COOKIE]);
  if (session) return { authenticated: true, user: session.u, via: "cookie" };
  if (isLocalLanRequest(req)) return { authenticated: true, user: "local-lan", via: "lan" };
  return { authenticated: false, user: null, via: null };
}

export function buildSessionCookieHeader(token, isHttps = false) {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) parts.push("Secure");
  return parts.join("; ");
}

export function buildLogoutCookieHeader() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function getPublicTunnelUrl() {
  if (process.env.PI_PUBLIC_URL && process.env.PI_PUBLIC_URL.startsWith("https://")) {
    return process.env.PI_PUBLIC_URL.trim().replace(/\/+$/, "");
  }
  const logPaths = ["/tmp/vega-tunnel.log", "/tmp/cloudflared-vega.log", "/tmp/cloudflared.log"];
  for (const p of logPaths) {
    try {
      if (!fs.existsSync(p)) continue;
      const txt = fs.readFileSync(p, "utf8");
      const matches = [
        ...txt.matchAll(/https:\/\/[a-z0-9.-]+\.(?:lhr\.life|serveousercontent\.com|trycloudflare\.com)/gi),
      ];
      if (matches.length) return matches[matches.length - 1][0];
    } catch {}
  }
  return "";
}
