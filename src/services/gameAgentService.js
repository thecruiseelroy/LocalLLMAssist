import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { store } from "../store.js";
import { searchSearxng } from "./geminiService.js";

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const GAMES_DIR = path.join(DATA_DIR, "games");
const STATE_FILE = path.join(DATA_DIR, "gameAgentState.json");

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(GAMES_DIR)) fs.mkdirSync(GAMES_DIR, { recursive: true });
}

function getEdmontonWeekKey(now = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Edmonton",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateStr = fmt.format(now);
  const d = new Date(`${dateStr}T12:00:00Z`);
  const dayNum = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dayNum + 3);
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const weekNo = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function loadGameAgentState() {
  ensureDirs();
  const initial = {
    currentWeekKey: "",
    currentGame: null,
    lastStepAt: 0,
    archive: [],
  };
  try {
    if (!fs.existsSync(STATE_FILE)) return initial;
    return { ...initial, ...JSON.parse(fs.readFileSync(STATE_FILE, "utf8")) };
  } catch {
    return initial;
  }
}

function saveGameAgentState(st) {
  ensureDirs();
  const next = { ...st };
  if (Array.isArray(next.archive) && next.archive.length > 30) {
    next.archive = next.archive.slice(-30);
  }
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

const ARCHETYPES = [
  {
    archetype: "orbital_defense",
    genre: "Synthwave Arcade Shooter",
    defaultTitle: "Aegis Vector",
    defaultTagline: "Defend the core from incoming drone waves with overdrive dashes.",
    accent: "#00f0ff",
    accent2: "#ff3b8d",
  },
  {
    archetype: "dyno_ascent",
    genre: "Vertical Precision Climber",
    defaultTitle: "Crimp Pulse",
    defaultTagline: "Chain dynamic leaps up glowing cyber walls before footholds crumble.",
    accent: "#ff9f1c",
    accent2: "#00f5d4",
  },
  {
    archetype: "neon_dodger",
    genre: "Hyper-Speed Tunnel Runner",
    defaultTitle: "Velocity Rift",
    defaultTagline: "Thread high-speed data gates and snag phase shards cleanly.",
    accent: "#9b5de5",
    accent2: "#00bbf9",
  },
];

async function pickWeeklyGameConcept(weekKey) {
  const s = store.get();
  const searxngUrl = s.settings?.searxngUrl || "http://127.0.0.1:8888";
  const ollamaUrl = (s.settings?.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const model = s.settings?.ollamaModel || "qwen3.5:0.8b";

  const sr = await searchSearxng("fun retro html5 canvas arcade game mechanics twist ideas", searxngUrl);
  const idx = parseInt(weekKey.split("W")[1] || "1", 10) % ARCHETYPES.length;
  const base = ARCHETYPES[Number.isFinite(idx) ? idx : 0];

  let custom = {};
  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        format: "json",
        keep_alive: "20m",
        options: { temperature: 0.5, num_ctx: 768, num_predict: 95 },
        messages: [
          {
            role: "system",
            content:
              `Invent a fun weekly indie arcade game title & 1-sentence pitch. Return ONLY JSON: {"title":"2-3 words","tagline":"short punchy hook","accent":"#00f0ff"}`,
          },
          {
            role: "user",
            content: `Genre: ${base.genre}. Inspiration: ${(sr.snippets || []).slice(0, 2).join(" | ")}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (resp.ok) {
      const data = await resp.json();
      const raw = String(data?.message?.content || "").trim();
      const a = raw.indexOf("{");
      const b = raw.lastIndexOf("}");
      custom = JSON.parse(a !== -1 && b > a ? raw.slice(a, b + 1) : raw);
    }
  } catch {}

  const title = String(custom.title || base.defaultTitle).replace(/[^\w\s-]/g, "").trim() || base.defaultTitle;
  const slug = `${weekKey.toLowerCase()}-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
  return {
    weekKey,
    slug,
    title,
    tagline: String(custom.tagline || base.defaultTagline).slice(0, 140),
    archetype: base.archetype,
    genre: base.genre,
    accent: /^#[0-9a-fA-F]{6}$/.test(custom.accent || "") ? custom.accent : base.accent,
    accent2: base.accent2,
  };
}

function buildHtml5ArcadeGame(spec, polishLevel = 1) {
  const esc = (v) => String(v || "").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const difficultyBoost = polishLevel >= 2 ? 1.05 : 1.0;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <title>${esc(spec.title)} — V.E.G.A. Arcade</title>
  <style>
    * { box-sizing: border-box; user-select: none; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden;
      background: #050912; color: #eef7ff; font-family: "Segoe UI", system-ui, sans-serif;
      display: flex; flex-direction: column; align-items: center; justify-content: center;
    }
    .hud {
      width: min(96vw, 720px); display: flex; justify-content: space-between; align-items: center;
      padding: 8px 12px; font-weight: 700; font-size: 14px; letter-spacing: 0.6px;
    }
    .title { color: ${spec.accent}; font-size: 16px; }
    canvas {
      width: min(96vw, 720px); height: min(72vh, 460px);
      background: radial-gradient(circle at 50% 35%, #0e1d36 0%, #050a14 85%);
      border: 2px solid ${spec.accent}; border-radius: 12px;
      box-shadow: 0 0 28px ${spec.accent}33; touch-action: none;
    }
    .controls {
      margin-top: 8px; display: flex; gap: 10px; font-size: 12px; color: #9db8d4; align-items: center;
    }
    .btn {
      padding: 8px 16px; border-radius: 8px; border: 1px solid ${spec.accent};
      background: ${spec.accent}22; color: ${spec.accent}; font-weight: 800; cursor: pointer;
    }
  </style>
</head>
<body>
  <div class="hud">
    <span class="title">${esc(spec.title)}</span>
    <span>SCORE: <strong id="scoreEl">0</strong> &nbsp;|&nbsp; BEST: <strong id="bestEl">0</strong> &nbsp;|&nbsp; LVL <strong id="lvlEl">1</strong></span>
  </div>
  <canvas id="gameCanvas" width="720" height="460"></canvas>
  <div class="controls">
    <button class="btn" id="btnStart">START / RESTART</button>
    <button class="btn" id="btnBoost">BOOST / PULSE (SPACE)</button>
    <span>${esc(spec.tagline)}</span>
  </div>
  <script>
    const canvas = document.getElementById("gameCanvas");
    const ctx = canvas.getContext("2d");
    const scoreEl = document.getElementById("scoreEl");
    const bestEl = document.getElementById("bestEl");
    const lvlEl = document.getElementById("lvlEl");
    const ACCENT = ${JSON.stringify(spec.accent)};
    const ACCENT2 = ${JSON.stringify(spec.accent2)};
    const MODE = ${JSON.stringify(spec.archetype)};
    const STORE_KEY = "vega_game_best_" + ${JSON.stringify(spec.slug)};

    let best = Number(localStorage.getItem(STORE_KEY) || 0);
    bestEl.textContent = best;

    let running = false;
    let gameOver = false;
    let score = 0;
    let level = 1;
    let boostCooldown = 0;
    let keys = {};
    let pointer = { active: false, x: 360, y: 360 };
    let player = { x: 360, y: 390, vx: 0, vy: 0, r: 14, shield: 0 };
    let entities = [];
    let particles = [];
    let shots = [];
    let tick = 0;
    let audioCtx = null;

    function beep(freq, dur = 0.08, type = "triangle", gainVal = 0.08) {
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        g.gain.setValueAtTime(gainVal, audioCtx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
        osc.connect(g); g.connect(audioCtx.destination);
        osc.start(); osc.stop(audioCtx.currentTime + dur);
      } catch {}
    }

    function spawnBurst(x, y, color, count = 10) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1.5 + Math.random() * 4;
        particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 22 + Math.random() * 14, color });
      }
    }

    function resetGame() {
      running = true;
      gameOver = false;
      score = 0;
      level = 1;
      tick = 0;
      boostCooldown = 0;
      player = { x: 360, y: MODE === "dyno_ascent" ? 360 : 390, vx: 0, vy: 0, r: 14, shield: 40 };
      entities = [];
      particles = [];
      shots = [];
      scoreEl.textContent = "0";
      lvlEl.textContent = "1";
      beep(520, 0.12);
    }

    function triggerBoost() {
      if (!running) { resetGame(); return; }
      if (boostCooldown > 0) return;
      boostCooldown = 70;
      if (MODE === "dyno_ascent") {
        player.vy = -10.5;
        spawnBurst(player.x, player.y + 10, ACCENT, 14);
        beep(640, 0.1);
      } else {
        player.shield = 45;
        for (let a = -0.35; a <= 0.35; a += 0.35) {
          shots.push({ x: player.x, y: player.y - 16, vx: Math.sin(a) * 4, vy: -9 });
        }
        spawnBurst(player.x, player.y, ACCENT, 14);
        beep(780, 0.12, "sawtooth");
      }
    }

    function update() {
      if (!running || gameOver) return;
      tick++;
      level = 1 + Math.floor(score / 180);
      lvlEl.textContent = String(level);
      if (boostCooldown > 0) boostCooldown--;
      if (player.shield > 0) player.shield--;

      const speed = 5.4 * ${difficultyBoost};
      if (keys["ArrowLeft"] || keys["KeyA"]) player.vx = -speed;
      else if (keys["ArrowRight"] || keys["KeyD"]) player.vx = speed;
      else if (pointer.active) player.vx = Math.max(-speed, Math.min(speed, (pointer.x - player.x) * 0.18));
      else player.vx *= 0.78;

      if (MODE === "dyno_ascent") {
        player.vy += 0.34;
        if (keys["ArrowUp"] || keys["KeyW"] || keys["Space"]) {
          if (Math.abs(player.vy) < 1.2 || player.y > 410) player.vy = -9.4;
        }
        player.x += player.vx;
        player.y += player.vy;
        if (player.y > 425) { player.y = 425; player.vy = -9.2; beep(320, 0.05); }
        if (player.y < 180) {
          const shift = 180 - player.y;
          player.y = 180;
          score += Math.round(shift * 0.6);
          for (const e of entities) e.y += shift;
        }
      } else {
        if (keys["ArrowUp"] || keys["KeyW"]) player.y -= speed * 0.75;
        if (keys["ArrowDown"] || keys["KeyS"]) player.y += speed * 0.75;
        player.x += player.vx;
        player.y = Math.max(40, Math.min(432, player.y));
        if (MODE === "orbital_defense" && tick % Math.max(8, 16 - level) === 0) {
          shots.push({ x: player.x, y: player.y - 14, vx: 0, vy: -9.5 });
        }
      }
      if (player.x < 18) player.x = 18;
      if (player.x > 702) player.x = 702;

      const spawnRate = Math.max(11, 34 - level * 2);
      if (tick % spawnRate === 0) {
        const isOrb = Math.random() < (MODE === "dyno_ascent" ? 0.65 : 0.3);
        entities.push({
          x: 28 + Math.random() * 664,
          y: -18,
          r: isOrb ? 11 : 14 + Math.random() * 10,
          vy: (1.9 + Math.random() * 1.6 + level * 0.28) * ${difficultyBoost},
          orb: isOrb,
          hp: isOrb ? 1 : (level > 3 ? 2 : 1),
        });
      }

      for (let i = shots.length - 1; i >= 0; i--) {
        shots[i].x += shots[i].vx;
        shots[i].y += shots[i].vy;
        if (shots[i].y < -20) shots.splice(i, 1);
      }

      for (let i = entities.length - 1; i >= 0; i--) {
        const e = entities[i];
        e.y += e.vy;
        let hitByShot = false;
        if (!e.orb) {
          for (let j = shots.length - 1; j >= 0; j--) {
            if (Math.hypot(shots[j].x - e.x, shots[j].y - e.y) < e.r + 6) {
              shots.splice(j, 1);
              e.hp--;
              if (e.hp <= 0) {
                score += 25;
                spawnBurst(e.x, e.y, ACCENT2, 12);
                beep(440, 0.06, "square");
                entities.splice(i, 1);
                hitByShot = true;
              }
              break;
            }
          }
        }
        if (hitByShot) continue;

        const dist = Math.hypot(player.x - e.x, player.y - e.y);
        if (dist < player.r + e.r) {
          if (e.orb) {
            score += 35;
            if (MODE === "dyno_ascent") player.vy = -10.2;
            spawnBurst(e.x, e.y, "#00ff88", 12);
            beep(880, 0.09);
            entities.splice(i, 1);
            continue;
          } else if (player.shield <= 0) {
            gameOver = true;
            running = false;
            spawnBurst(player.x, player.y, "#ff3b5c", 28);
            beep(140, 0.25, "sawtooth", 0.14);
            if (score > best) {
              best = score;
              localStorage.setItem(STORE_KEY, String(best));
              bestEl.textContent = String(best);
            }
          }
        }
        if (e.y > 490) {
          if (!e.orb) score += 4;
          entities.splice(i, 1);
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx; p.y += p.vy; p.life--;
        if (p.life <= 0) particles.splice(i, 1);
      }
      scoreEl.textContent = String(score);
    }

    function draw() {
      ctx.clearRect(0, 0, 720, 460);
      ctx.strokeStyle = "rgba(0, 240, 255, 0.08)";
      for (let x = 0; x < 720; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 460); ctx.stroke(); }

      for (const s of shots) {
        ctx.fillStyle = ACCENT;
        ctx.fillRect(s.x - 2, s.y - 8, 4, 14);
      }
      for (const e of entities) {
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fillStyle = e.orb ? "#00ff88" : ACCENT2;
        ctx.fill();
      }
      for (const p of particles) {
        ctx.globalAlpha = Math.max(0, p.life / 32);
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
      }
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(player.x, player.y, player.r, 0, Math.PI * 2);
      ctx.fillStyle = ACCENT;
      ctx.fill();
      if (player.shield > 0) {
        ctx.beginPath();
        ctx.arc(player.x, player.y, player.r + 7, 0, Math.PI * 2);
        ctx.strokeStyle = "#00ff88";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      if (!running) {
        ctx.fillStyle = "rgba(5, 9, 18, 0.72)";
        ctx.fillRect(0, 0, 720, 460);
        ctx.textAlign = "center";
        ctx.fillStyle = ACCENT;
        ctx.font = "bold 30px Segoe UI";
        ctx.fillText(gameOver ? "RUN COMPLETE — " + score + " PTS" : ${JSON.stringify(spec.title)}, 360, 200);
        ctx.fillStyle = "#d9ecff";
        ctx.font = "15px Segoe UI";
        ctx.fillText(${JSON.stringify(spec.tagline)}, 360, 236);
        ctx.fillText("Drag, tap BOOST, or press Arrows / WASD + SPACE to play", 360, 270);
      }
    }

    function loop() { update(); draw(); requestAnimationFrame(loop); }
    requestAnimationFrame(loop);

    window.addEventListener("keydown", (e) => {
      keys[e.code] = true;
      if (e.code === "Space") { e.preventDefault(); triggerBoost(); }
    });
    window.addEventListener("keyup", (e) => { keys[e.code] = false; });
    canvas.addEventListener("pointerdown", (e) => {
      if (!running) resetGame();
      const rect = canvas.getBoundingClientRect();
      pointer.active = true;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 720;
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pointer.active) return;
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 720;
    });
    window.addEventListener("pointerup", () => { pointer.active = false; });
    document.getElementById("btnStart").onclick = resetGame;
    document.getElementById("btnBoost").onclick = triggerBoost;
  </script>
</body>
</html>`;
}

async function validateGameHtmlScript(htmlContent, slug) {
  const m = String(htmlContent || "").match(/<script>([\s\S]*?)<\/script>/i);
  if (!m) return { ok: false, error: "No script tag found" };
  const tmpJs = path.join(GAMES_DIR, `.__check_${slug}.mjs`);
  try {
    fs.writeFileSync(tmpJs, m[1], "utf8");
    await execFileAsync("node", ["--check", tmpJs], { timeout: 10000 });
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.stderr || err.message };
  } finally {
    try { fs.unlinkSync(tmpJs); } catch {}
  }
}

function saveGameToSeagate(slug, gameDir) {
  if (os.platform() !== "linux") return { ok: false, skipped: true };
  const mounts = ["/mnt/seagate", "/media/seancraig/Seagate Backup Plus Drive"];
  const rootMount = mounts.find((m) => fs.existsSync(m));
  if (!rootMount) return { ok: false, error: "Seagate not mounted" };
  const seagateGames = path.join(rootMount, "Games", slug);
  try {
    fs.mkdirSync(seagateGames, { recursive: true });
    fs.copyFileSync(path.join(gameDir, "index.html"), path.join(seagateGames, "index.html"));
    if (fs.existsSync(path.join(gameDir, "meta.json"))) {
      fs.copyFileSync(path.join(gameDir, "meta.json"), path.join(seagateGames, "meta.json"));
    }
    return { ok: true, path: seagateGames };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function runGameAgentNightlyStep(force = false) {
  const st = loadGameAgentState();
  const weekKey = getEdmontonWeekKey();
  // Rate-limit nightly game steps to once per 35 minutes unless forced
  if (!force && st.currentWeekKey === weekKey && st.currentGame?.stage === "ready" && Date.now() - st.lastStepAt < 12 * 60 * 60 * 1000) {
    return { ok: true, skipped: true, reason: `Week ${weekKey} game already finished & archived` };
  }
  if (!force && Date.now() - st.lastStepAt < 35 * 60 * 1000) {
    return { ok: true, skipped: true, reason: "Game agent cooldown active" };
  }

  let game = st.currentWeekKey === weekKey && st.currentGame ? st.currentGame : null;
  if (!game) {
    const concept = await pickWeeklyGameConcept(weekKey);
    game = { ...concept, stage: "concept", polishLevel: 0, updatedAt: new Date().toISOString() };
  }

  const nextPolish = game.stage === "concept" ? 1 : 2;
  const html = buildHtml5ArcadeGame(game, nextPolish);
  const check = await validateGameHtmlScript(html, game.slug);
  if (!check.ok) {
    return { ok: false, error: `Game validation failed: ${check.error}` };
  }

  const gameDir = path.join(GAMES_DIR, game.slug);
  fs.mkdirSync(gameDir, { recursive: true });
  const htmlPath = path.join(gameDir, "index.html");
  fs.writeFileSync(htmlPath, html, "utf8");

  game.stage = nextPolish >= 2 ? "ready" : "built";
  game.polishLevel = nextPolish;
  game.htmlPath = htmlPath;
  game.localPath = gameDir;
  game.updatedAt = new Date().toISOString();

  const metaPath = path.join(gameDir, "meta.json");
  fs.writeFileSync(metaPath, JSON.stringify(game, null, 2), "utf8");

  const sg = saveGameToSeagate(game.slug, gameDir);
  if (sg.ok) game.seagatePath = sg.path;

  st.currentWeekKey = weekKey;
  st.currentGame = game;
  st.lastStepAt = Date.now();
  if (game.stage === "ready") {
    st.archive = [...(st.archive || []).filter((g) => g.slug !== game.slug), game];
  }
  saveGameAgentState(st);
  return { ok: true, stage: game.stage, weekKey, slug: game.slug, seagate: sg };
}

export async function getWeeklyGameForNewsletter(weekKeyOverride = "") {
  const weekKey = weekKeyOverride || getEdmontonDateKeyFallback();
  let st = loadGameAgentState();
  if (!st.currentGame || st.currentWeekKey !== weekKey || st.currentGame.stage !== "ready") {
    await runGameAgentNightlyStep(true);
    st = loadGameAgentState();
    if (st.currentGame && st.currentGame.stage !== "ready") {
      await runGameAgentNightlyStep(true);
      st = loadGameAgentState();
    }
  }
  return st.currentGame;
}

function getEdmontonDateKeyFallback() {
  return getEdmontonWeekKey(new Date());
}
