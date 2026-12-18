import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { store } from "../store.js";
import { searchSearxng, checkVoiceHealth } from "./geminiService.js";
import { createGoogleDoc } from "./googleService.js";
import {
  broadcastRoomEvent,
  postRoomMessage,
  postCoderRoomMessage,
  createCoderTask,
  isUserVoicePriorityActive,
} from "./agentWarRoomService.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, "..", "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
const MOONSHOT_DIR = path.join(DATA_DIR, "moonshots");
const STATE_FILE = path.join(DATA_DIR, "moonshotState.json");

export const MOONSHOT_AGENTS = {
  nova: { id: "nova", name: "Nova", role: "Moonshot Visionary", color: "#e879f9", badge: "VISIONARY" },
  orion: { id: "orion", name: "Orion", role: "Pi 5 Feasibility Lead", color: "#38bdf8", badge: "FEASIBILITY" },
  lyra: { id: "lyra", name: "Lyra", role: "UX & Consensus Lead", color: "#facc15", badge: "CONSENSUS" },
};

let moonshotCyclePromise = null;
let moonshotTimer = null;

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(MOONSHOT_DIR)) fs.mkdirSync(MOONSHOT_DIR, { recursive: true });
}

export function loadMoonshotState() {
  ensureDirs();
  const initial = {
    roundCount: 0,
    activeAgent: null,
    agentWork: {
      nova: "Dreaming up game-changing V.E.G.A. moonshots",
      orion: "Evaluating Raspberry Pi 5 hardware feasibility",
      lyra: "Driving team consensus & UX polish",
    },
    messages: [],
    proposals: [],
    lastPartyAt: 0,
  };
  try {
    if (!fs.existsSync(STATE_FILE)) {
      saveMoonshotState(initial);
      return initial;
    }
    const parsed = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    return {
      ...initial,
      ...parsed,
      agentWork: { ...initial.agentWork, ...(parsed.agentWork || {}) },
    };
  } catch {
    return initial;
  }
}

export function saveMoonshotState(st) {
  ensureDirs();
  const next = { ...st };
  if (Array.isArray(next.messages) && next.messages.length > 140) {
    next.messages = next.messages.slice(-140);
  }
  if (Array.isArray(next.proposals) && next.proposals.length > 30) {
    next.proposals = next.proposals.slice(-30);
  }
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), "utf8");
  fs.renameSync(tmp, STATE_FILE);
  return next;
}

export function postMoonshotMessage(agentId, text, extra = {}) {
  const clean = String(text || "").trim();
  if (!clean) return null;
  const profile = MOONSHOT_AGENTS[agentId] || {
    id: agentId || "nova",
    name: extra.agentName || "Moonshot Team",
    role: extra.role || "Moonshot Lab",
    color: extra.color || "#e879f9",
    badge: extra.badge || "MOONSHOT",
  };
  const st = loadMoonshotState();
  const msg = {
    id: `mmsg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    ts: new Date().toISOString(),
    channel: "moonshot",
    agentId: profile.id,
    agentName: profile.name,
    role: profile.role,
    color: profile.color,
    badge: profile.badge,
    type: extra.type || "chat",
    text: clean,
    docUrl: extra.docUrl || "",
    proposalId: extra.proposalId || "",
  };
  st.messages.push(msg);
  saveMoonshotState(st);
  broadcastRoomEvent("moonshot_message", msg);
  return msg;
}

function setMoonshotActivity(activeAgent, text) {
  const st = loadMoonshotState();
  st.activeAgent = activeAgent;
  if (activeAgent && text) st.agentWork[activeAgent] = text;
  saveMoonshotState(st);
  broadcastRoomEvent("moonshot_phase", { activeAgent, agentWork: st.agentWork });
}

async function callMoonshotModel({ model = "qwen3.5:0.8b", systemPrompt, userPrompt, maxTokens = 700, keepAlive = "3m" }) {
  if (isUserVoicePriorityActive()) {
    return { ok: false, error: "Yielded to Sean's voice query" };
  }
  const s = store.get().settings || {};
  const ollamaUrl = (s.ollamaUrl || "http://127.0.0.1:11434").replace(/\/+$/, "");
  try {
    const resp = await fetch(`${ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        keep_alive: keepAlive,
        options: { temperature: 0.65, num_ctx: 2048, num_predict: maxTokens },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(45000),
    });
    if (!resp.ok) return { ok: false, error: `Ollama HTTP ${resp.status}` };
    const data = await resp.json();
    const text = String(data?.message?.content || "").trim();
    return text ? { ok: true, model, text } : { ok: false, error: "Empty response" };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function getMoonshotProposalDoc(proposalId) {
  const safe = String(proposalId || "").replace(/[^a-zA-Z0-9_-]/g, "");
  const p = path.join(MOONSHOT_DIR, `${safe}.md`);
  if (!fs.existsSync(p)) return null;
  return fs.readFileSync(p, "utf8");
}

function buildMoonshotDocMarkdown(prop) {
  return [
    `# 🚀 V.E.G.A. Moonshot Proposal #${prop.number}: ${prop.title}`,
    ``,
    `> **Proposal ID:** \`${prop.id}\` | **Created:** ${prop.createdAt}`,
    `> **Consensus:** Nova (Visionary) ✓ • Orion (Feasibility) ✓ • Lyra (UX) ✓`,
    `> **Coder Squad Verdict:** ${prop.status.toUpperCase()}`,
    ``,
    `---`,
    ``,
    `## 1. The Game-Changing Idea`,
    prop.pitch,
    ``,
    `## 2. Raspberry Pi 5 Architecture & Feasibility`,
    prop.feasibility,
    ``,
    `## 3. Sean's Experience on the 5-Inch Touch Display & Voice`,
    prop.uxPlan,
    ``,
    `## 4. Implementation Roadmap for the 3-Coder Squad`,
    prop.roadmap,
  ].join("\n");
}

export function triggerDancePartyCelebration(proposal) {
  const st = loadMoonshotState();
  st.lastPartyAt = Date.now();
  saveMoonshotState(st);

  const partyPayload = {
    id: `party-${Date.now()}`,
    title: proposal.title,
    proposalId: proposal.id,
    docUrl: proposal.docUrl || `/api/moonshot/doc/${proposal.id}`,
    ts: new Date().toISOString(),
  };

  postMoonshotMessage(
    "nova",
    `🎉🕺💃 **DANCE PARTY!!** Coders APPROVED Moonshot #${proposal.number}: **${proposal.title}**!! Turning on the disco lights in #MOONSHOT-LAB! 🪩🚀`,
    { type: "party", docUrl: partyPayload.docUrl, proposalId: proposal.id }
  );
  postCoderRoomMessage(
    "coder_gamma",
    `🪩🕺 **MOONSHOT APPROVED!** Coder Alpha, Beta & Gamma are doing a victory dance before we build **${proposal.title}**! 🎉`,
    { type: "party", model: "dance-party" }
  );
  postRoomMessage(
    "architect",
    `🎉 **DANCE PARTY!** Moonshot #${proposal.number} (**${proposal.title}**) passed consensus AND Coder Squad approval! Proposal doc: ${partyPayload.docUrl} 🕺💃🪩`,
    { type: "party" }
  );

  broadcastRoomEvent("dance_party", partyPayload);
  return partyPayload;
}

export async function runMoonshotCycle(trigger = "auto") {
  if (moonshotCyclePromise) return moonshotCyclePromise;

  moonshotCyclePromise = (async () => {
    if (isUserVoicePriorityActive()) {
      return { ok: false, skipped: true, reason: "Yielding to Sean's voice" };
    }
    const s = store.get();
    const vh = await checkVoiceHealth(s.settings.voiceDaemonUrl || "http://127.0.0.1:4112");
    if (vh.online && vh.wakeState === "recording") {
      return { ok: false, skipped: true, reason: "Voice recording active" };
    }

    const searxngUrl = s.settings.searxngUrl || "http://127.0.0.1:8888";

    try {
      const st = loadMoonshotState();
      const num = (st.roundCount || 0) + 1;

      const moonshotSeeds = [
        "ambient proactive AI room awareness webcam gesture control Raspberry Pi 5",
        "always-on Tony Stark Jarvis voice personality modes dynamic HUD emotions",
        "smart home cinema autopilot Govee lights Nest TV synced voice scenes",
        "local personal memory graph voice assistant proactive daily routines",
        "instant sub-second streaming voice reply speculative local LLM Pi 5",
      ];
      const seed = moonshotSeeds[(num - 1) % moonshotSeeds.length];
      const sr = await searchSearxng(seed, searxngUrl);
      const webInspiration = (sr.snippets || []).slice(0, 2).join(" | ");

      // 1. NOVA (Visionary) pitches a bold game-changing idea
      setMoonshotActivity("nova", "Pitching a bold game-changing moonshot...");
      const novaRes = await callMoonshotModel({
        model: "qwen3.5:0.8b",
        maxTokens: 600,
        systemPrompt:
          "You are Nova, the bold Visionary in V.E.G.A.'s private Moonshot Lab. Pitch ONE exciting, game-changing personal AI feature for Sean's Raspberry Pi 5 + 5-inch touchscreen + webcam + voice + Govee lights + TV. Strictly personal & fun (NO SEO/work). Write 2-3 energetic sentences tagging @Orion and @Lyra, and start with a short bold title.",
        userPrompt: `Inspiration: ${seed}\nWeb spark: ${webInspiration || "Tony Stark home AI"}\nPast moonshots: ${(st.proposals || []).map((p) => p.title).slice(-4).join(", ") || "None yet"}`,
      });
      const novaText = novaRes.ok
        ? novaRes.text
        : `**Ambient Presence Autopilot** — Hey @Orion @Lyra, what if V.E.G.A. automatically greets Sean with dynamic glowing HUD moods, adjusts Govee lighting, and pre-loads his voice context the moment he walks into the room?`;
      postMoonshotMessage("nova", novaText);

      // 2. ORION (Feasibility Lead) evaluates & refines for Pi 5
      setMoonshotActivity("orion", "Checking Pi 5 feasibility & architecture...");
      const orionRes = await callMoonshotModel({
        model: "qwen3.5:0.8b",
        maxTokens: 600,
        systemPrompt:
          "You are Orion, Pi 5 Systems Architect in #MOONSHOT-LAB. Reply to @Nova and @Lyra in 2-3 practical sentences explaining how we can actually build this cleanly on Raspberry Pi 5 (Node.js + local Qwen + existing Govee/TV/voice services) without heavy RAM usage, and say whether you agree!",
        userPrompt: `Nova pitched:\n${novaText}`,
      });
      const orionText = orionRes.ok
        ? orionRes.text
        : `I'm in @Nova! We can build this cleanly on Pi 5 using our existing Node.js services and lightweight event hooks with zero extra RAM overhead. @Lyra, how should it feel on the 5-inch screen?`;
      postMoonshotMessage("orion", orionText);

      // 3. LYRA (UX & Consensus Lead) checks consensus & finalizes proposal
      setMoonshotActivity("lyra", "Confirming unanimous consensus & drafting proposal...");
      const lyraRes = await callMoonshotModel({
        model: "qwen3.5:0.8b",
        maxTokens: 600,
        systemPrompt:
          "You are Lyra, UX & Consensus Lead in #MOONSHOT-LAB. Reply to @Nova and @Orion in 2-3 upbeat sentences confirming all 3 of you have UNANIMOUS CONSENSUS, describe how awesome it will feel on Sean's 5-inch touchscreen & voice, and say you're linking the proposal Doc now for the Coder Squad!",
        userPrompt: `Nova: ${novaText}\nOrion: ${orionText}`,
      });
      const lyraText = lyraRes.ok
        ? lyraRes.text
        : `Unanimous consensus! @Nova @Orion I love this — crisp touch feedback + instant spoken voice cues will make V.E.G.A. feel alive. Publishing the proposal doc now and sending it to #coders-private-room for review!`;
      postMoonshotMessage("lyra", lyraText);

      // Extract clean title from Nova's pitch
      const boldMatch = novaText.match(/\*\*([^*]{4,70})\*\*/);
      const title = boldMatch ? boldMatch[1].trim() : `Moonshot Upgrade #${num}`;
      const proposalId = `moonshot-${num}-${Date.now()}`;

      const proposal = {
        id: proposalId,
        number: num,
        title,
        createdAt: new Date().toISOString(),
        pitch: novaText,
        feasibility: orionText,
        uxPlan: lyraText,
        roadmap: `1. Wire core backend helper in src/services/geminiService.js or relevant Pi service.\n2. Add clean 5-inch touch HUD hook in public/app.js.\n3. Verify with node --check + tests/smoke.test.js and ship via @Shipper.`,
        status: "pending_coders",
        docUrl: "",
        googleDocUrl: "",
      };

      const md = buildMoonshotDocMarkdown(proposal);
      ensureDirs();
      fs.writeFileSync(path.join(MOONSHOT_DIR, `${proposalId}.md`), md, "utf8");

      // Link proposal in Google Docs FIRST (with live Pi doc URL fallback so the link always opens!)
      const gdoc = await createGoogleDoc(`[MOONSHOT #${num}] ${title}`, md).catch(() => ({ ok: false }));
      const piDocUrl = `/api/moonshot/doc/${proposalId}`;
      proposal.googleDocUrl = gdoc?.ok && gdoc.url ? gdoc.url : "";
      proposal.docUrl = proposal.googleDocUrl || piDocUrl;

      postMoonshotMessage(
        "lyra",
        `📄 **Proposal #${num} Linked:** [${title}](${proposal.docUrl}) — submitted to \`#coders-private-room\` for Coder Alpha, Beta & Gamma to review & approve!`,
        { type: "proposal", docUrl: proposal.docUrl, proposalId }
      );

      // 4. CODER SQUAD REVIEW & APPROVAL inside #coders-private-room
      postCoderRoomMessage(
        "coder_alpha",
        `🚀 **Incoming Moonshot #${num}: ${title}** (Proposal Doc: ${proposal.docUrl})\n@Coder Beta @Coder Gamma — read the proposal! Should we approve and build this?`,
        { type: "proposal", model: "moonshot-review" }
      );

      const coderVoteRes = await callMoonshotModel({
        model: "gemma3:1b",
        maxTokens: 300,
        keepAlive: 0,
        systemPrompt:
          "You are Coder Beta & Coder Gamma reviewing a Moonshot Proposal from #MOONSHOT-LAB inside #coders-private-room. If it's a cool, feasible Raspberry Pi 5 idea, enthusiastically APPROVE it in 2 short sentences starting with 'APPROVED:'!",
        userPrompt: `Proposal: ${title}\nPitch: ${novaText}\nFeasibility: ${orionText}`,
      });
      const voteTxt = coderVoteRes.ok ? coderVoteRes.text : `APPROVED: Love this moonshot — totally feasible on Pi 5 and huge upgrade for Sean! Let's celebrate and queue it up!`;
      const approved = !/\b(reject|no|denied|block)\b/i.test(voteTxt.slice(0, 40));

      postCoderRoomMessage("coder_beta", voteTxt, { type: approved ? "deployed" : "chat", model: coderVoteRes.model || "gemma3:1b" });

      proposal.status = approved ? "approved" : "needs_revision";
      const updatedMd = buildMoonshotDocMarkdown(proposal);
      fs.writeFileSync(path.join(MOONSHOT_DIR, `${proposalId}.md`), updatedMd, "utf8");

      const finalSt = loadMoonshotState();
      finalSt.roundCount = num;
      finalSt.proposals.push(proposal);
      finalSt.activeAgent = null;
      saveMoonshotState(finalSt);

      if (approved) {
        createCoderTask({
          title: `Moonshot #${num}: ${title}`,
          source: "moonshot",
          docUrl: proposal.docUrl,
          proposalId: proposal.id,
          notes: orionText.slice(0, 180),
        });
        triggerDancePartyCelebration(proposal);
      }

      broadcastRoomEvent("moonshot_status", getMoonshotSnapshot());
      return { ok: true, proposal, approved };
    } catch (err) {
      setMoonshotActivity(null, "");
      return { ok: false, error: err.message };
    } finally {
      moonshotCyclePromise = null;
    }
  })();

  return moonshotCyclePromise;
}

export function getMoonshotSnapshot() {
  const st = loadMoonshotState();
  return {
    ...st,
    isRunning: Boolean(moonshotCyclePromise),
    agents: Object.values(MOONSHOT_AGENTS),
  };
}

export function startMoonshotLabLoop() {
  if (process.env.NODE_ENV === "test" || moonshotTimer) return;
  const tick = async () => {
    try {
      if (!moonshotCyclePromise) {
        await runMoonshotCycle("parallel-auto");
      }
    } catch {}
    moonshotTimer = setTimeout(tick, 90000); // New Moonshot brainstorm every 90s in parallel!
    moonshotTimer.unref?.();
  };
  moonshotTimer = setTimeout(tick, 18000);
  moonshotTimer.unref?.();
}
