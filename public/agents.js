const els = {
  phaseSubtitle: document.getElementById("phaseSubtitle"),
  wsBadge: document.getElementById("wsBadge"),
  agentsList: document.getElementById("agentsList"),
  chatScroll: document.getElementById("chatScroll"),
  msgCount: document.getElementById("msgCount"),
  typingBar: document.getElementById("typingBar"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  btnSend: document.getElementById("btnSend"),
  changesScroll: document.getElementById("changesScroll"),
  changeCount: document.getElementById("changeCount"),
  btnShipperPush: document.getElementById("btnShipperPush"),
};

let snapshot = null;
const urlRoomParam = new URLSearchParams(location.search).get("room");
let activeRoomTab =
  urlRoomParam === "coders" || location.pathname === "/coders"
    ? "coders"
    : urlRoomParam === "moonshot" || location.pathname === "/moonshot"
      ? "moonshot"
      : "main";

const tabMainBtn = document.getElementById("tabMainRoom");
const tabCodersBtn = document.getElementById("tabCodersRoom");
const tabMoonshotBtn = document.getElementById("tabMoonshotRoom");
const coderMsgBadge = document.getElementById("coderMsgBadge");
const moonshotMsgBadge = document.getElementById("moonshotMsgBadge");
const btnHeaderCoders = document.getElementById("btnHeaderCoders");
const btnHeaderMoonshot = document.getElementById("btnHeaderMoonshot");
const dancePartyOverlay = document.getElementById("dancePartyOverlay");
const partyTitleEl = document.getElementById("partyTitle");
const partyDocLink = document.getElementById("partyDocLink");
document.getElementById("btnCloseParty")?.addEventListener("click", () => dancePartyOverlay?.classList.remove("show"));

function launchDanceParty(payload) {
  if (!dancePartyOverlay) return;
  if (partyTitleEl) partyTitleEl.textContent = payload?.title || "New Moonshot Approved!";
  if (partyDocLink) {
    partyDocLink.href = payload?.docUrl || "#";
    partyDocLink.style.display = payload?.docUrl ? "" : "none";
  }
  dancePartyOverlay.classList.add("show");
  const colors = ["#00d0ff", "#e879f9", "#34d399", "#fbbf24", "#f472b6", "#a78bfa"];
  for (let i = 0; i < 48; i++) {
    const p = document.createElement("div");
    p.className = "confetti-piece";
    p.style.left = `${Math.random() * 100}vw`;
    p.style.background = colors[i % colors.length];
    p.style.animationDuration = `${2.2 + Math.random() * 2.5}s`;
    p.style.animationDelay = `${Math.random() * 0.9}s`;
    document.body.appendChild(p);
    setTimeout(() => p.remove(), 5500);
  }
  setTimeout(() => dancePartyOverlay.classList.remove("show"), 9500);
}

function setRoomTab(tab) {
  activeRoomTab = ["main", "coders", "moonshot"].includes(tab) ? tab : "main";
  tabMainBtn?.classList.toggle("primary", activeRoomTab === "main");
  tabCodersBtn?.classList.toggle("primary", activeRoomTab === "coders");
  tabMoonshotBtn?.classList.toggle("primary", activeRoomTab === "moonshot");
  if (btnHeaderCoders) {
    btnHeaderCoders.innerHTML =
      activeRoomTab === "coders"
        ? `💬 BACK TO MAIN ROOM`
        : `🔒 CODER SQUAD ROOM <span id="hdrCoderCount">(${(snapshot?.coderMessages || []).length})</span>`;
  }
  if (btnHeaderMoonshot) {
    btnHeaderMoonshot.innerHTML =
      activeRoomTab === "moonshot"
        ? `💬 BACK TO MAIN ROOM`
        : `🚀 MOONSHOT LAB <span id="hdrMoonshotCount">(${(snapshot?.moonshot?.messages || []).length})</span>`;
  }
  renderMessages();
}
tabMainBtn?.addEventListener("click", () => setRoomTab("main"));
tabCodersBtn?.addEventListener("click", () => setRoomTab("coders"));
tabMoonshotBtn?.addEventListener("click", () => setRoomTab("moonshot"));
btnHeaderCoders?.addEventListener("click", () => setRoomTab(activeRoomTab === "coders" ? "main" : "coders"));
btnHeaderMoonshot?.addEventListener("click", () => setRoomTab(activeRoomTab === "moonshot" ? "main" : "moonshot"));

function esc(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderMarkdownLite(raw) {
  const parts = String(raw || "").split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        const inner = part.replace(/^```[a-zA-Z0-9_-]*\r?\n?/, "").replace(/\r?\n?```$/, "");
        return `<pre class="diff" style="margin-top:6px;color:#cde4f7">${esc(inner)}</pre>`;
      }
      let out = esc(part);
      out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/api\/moonshot\/doc\/[^\s)]+)\)/g, '<a href="$2" target="_blank" style="color:#38bdf8;text-decoration:underline;font-weight:700">$1</a>');
      out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
      out = out.replace(/`([^`\n]+)`/g, '<code style="background:#0c2236;padding:1px 5px;border-radius:4px;color:#7de3ff">$1</code>');
      out = out.replace(/(^|\s)(@(?:Scout|Architect|Coder(?:\s+(?:Alpha|Beta|Gamma))?|Senior|Reviewer|Shipper|Nova|Orion|Lyra|Sean))/gi, '$1<strong style="color:#38bdf8">$2</strong>');
      return out;
    })
    .join("");
}

function formatDiffHtml(diffText) {
  if (!diffText) return "";
  return String(diffText)
    .split("\n")
    .map((line) => {
      if (line.startsWith("+") && !line.startsWith("+++")) return `<span class="d-add">${esc(line)}</span>`;
      if (line.startsWith("-") && !line.startsWith("---")) return `<span class="d-del">${esc(line)}</span>`;
      if (line.startsWith("@@") || line.startsWith("diff ") || line.startsWith("--- ") || line.startsWith("+++ ")) {
        return `<span class="d-hdr">${esc(line)}</span>`;
      }
      return esc(line);
    })
    .join("\n");
}

async function api(url, method = "GET", body = null) {
  const opts = { method, headers: {} };
  if (body !== null) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

function renderAgents() {
  if (!snapshot) return;
  const activeId = snapshot.activeAgent;
  const workMap = snapshot.agentWork || {};
  const team = [
    ...(snapshot.agents || []).filter((a) => a.id !== "system" && a.id !== "sean" && a.id !== "coder"),
    ...(snapshot.moonshot?.agents || []),
  ];
  const moonWork = snapshot.moonshot?.agentWork || {};
  const moonActive = snapshot.moonshot?.activeAgent;

  els.agentsList.innerHTML = team
    .map((a) => {
      const isAct = activeId === a.id || moonActive === a.id;
      const doing = workMap[a.id] || moonWork[a.id] || "Listening in #vega-dev-chat";
      return `<div class="agent-card ${isAct ? "active" : ""}">
        <div class="agent-top">
          <span style="color:${esc(a.color)}">${esc(a.name)}</span>
          <span class="badge" style="color:${esc(a.color)}">${isAct ? "TYPING..." : esc(a.badge)}</span>
        </div>
        <div class="agent-role">${esc(a.role)}</div>
        <div class="agent-work">${esc(doing)}</div>
      </div>`;
    })
    .join("");

  const activeProfile = team.find((a) => a.id === activeId);
  if (activeProfile) {
    const activity = workMap[activeId] || "thinking...";
    els.typingBar.textContent = `💬 ${activeProfile.name} is ${activity}`;
    els.phaseSubtitle.textContent = `${activeProfile.name}: ${activity}`;
  } else {
    els.typingBar.textContent = "💬 Agents active in #vega-dev-chat — type below anytime";
    els.phaseSubtitle.textContent = `Live on Raspberry Pi 5 • ${snapshot.totalApplied || 0} real code upgrades deployed`;
  }
}

function renderMessages() {
  if (!snapshot) return;
  const mainMsgs = (snapshot.messages || []).filter((m) => m.agentId !== "system");
  const coderMsgs = snapshot.coderMessages || [];
  const moonMsgs = snapshot.moonshot?.messages || [];
  if (coderMsgBadge) coderMsgBadge.textContent = `(${coderMsgs.length})`;
  if (moonshotMsgBadge) moonshotMsgBadge.textContent = `(${moonMsgs.length})`;
  const hdrCountEl = document.getElementById("hdrCoderCount");
  if (hdrCountEl) hdrCountEl.textContent = `(${coderMsgs.length})`;
  const hdrMoonEl = document.getElementById("hdrMoonshotCount");
  if (hdrMoonEl) hdrMoonEl.textContent = `(${moonMsgs.length})`;

  const msgs = activeRoomTab === "coders" ? coderMsgs : activeRoomTab === "moonshot" ? moonMsgs : mainMsgs;
  els.msgCount.textContent = `${msgs.length} msgs`;
  const wasAtBottom = els.chatScroll.scrollHeight - els.chatScroll.scrollTop - els.chatScroll.clientHeight < 80;
  if (!msgs.length && activeRoomTab === "coders") {
    els.chatScroll.innerHTML = `<div class="msg">
      <div class="msg-body">Coder Alpha (Qwen 3.5 2B), Coder Beta (Qwen Coder 1.5B), and Coder Gamma (Gemma 3 1B) will debate and draft code privately here as soon as Architect hands them the next task.</div>
    </div>`;
    return;
  }
  if (!msgs.length && activeRoomTab === "moonshot") {
    els.chatScroll.innerHTML = `<div class="msg">
      <div class="msg-body">Nova (Visionary), Orion (Pi 5 Feasibility), and Lyra (UX &amp; Consensus) are brainstorming game-changing V.E.G.A. moonshots in parallel! Once they hit consensus, they link the Proposal Doc and send it to the Coder Squad for approval + a Dance Party!</div>
    </div>`;
    return;
  }
  els.chatScroll.innerHTML = msgs
    .map((m) => {
      const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
      const diffBlock = m.diff ? `<pre class="diff" style="margin-top:8px">${formatDiffHtml(m.diff)}</pre>` : "";
      const modelTag = m.model ? ` • ${m.model}` : "";
      return `<div class="msg ${esc(m.type)}">
        <div class="msg-head">
          <span class="badge" style="color:${esc(m.color)}">${esc(m.agentName)}${esc(modelTag)}</span>
          <span class="msg-ts">${esc(m.file ? `${m.file} • ` : "")}${esc(timeStr)}</span>
        </div>
        <div class="msg-body">${renderMarkdownLite(m.text)}</div>
        ${diffBlock}
      </div>`;
    })
    .join("");
  if (wasAtBottom || msgs.length <= 10) {
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }
}

function renderChanges() {
  if (!snapshot) return;
  const changes = [...(snapshot.changes || [])].reverse();
  const applied = changes.filter((c) => c.status === "applied").length;
  els.changeCount.textContent = `${applied} deployed`;

  if (!changes.length) {
    els.changesScroll.innerHTML = `<div class="change-card">
      <div class="change-title">Agents are brainstorming the next code change...</div>
      <div class="change-meta">Verified git diffs &amp; commits appear here live as soon as Coder, Reviewer &amp; Shipper deploy them.</div>
    </div>`;
    return;
  }

  els.changesScroll.innerHTML = changes
    .map((c) => {
      const isReverted = c.status === "reverted";
      const badgeColor = isReverted ? "#f87171" : "#34d399";
      return `<div class="change-card">
        <div class="change-head">
          <div>
            <div class="change-title">#${c.cycleNumber}: ${esc(c.title)}</div>
            <div class="change-meta">
              <span style="color:${badgeColor};font-weight:700">${isReverted ? "REVERTED" : "SHIPPED &amp; TESTED"}</span>
              &bull; <code>${esc(c.file)}</code>
              ${c.commitHash ? `&bull; <code>${esc(c.commitHash)}</code>` : ""}
              ${c.flattenedCount > 1 ? `&bull; Flattened ${c.flattenedCount}x` : ""}
              ${c.githubOk ? "&bull; GitHub ✓" : ""}
              ${c.seagateOk ? "&bull; Seagate ✓" : ""}
            </div>
          </div>
          ${isReverted || !c.commitHash ? "" : `<button class="danger" onclick="revertChange('${esc(c.id)}')">⟲ REVERT</button>`}
        </div>
        <div style="font-size:12px;color:#cde4f7;margin-bottom:8px">${esc(c.summary)}</div>
        <pre class="diff">${formatDiffHtml(c.diff)}</pre>
      </div>`;
    })
    .join("");
}

window.revertChange = async (changeId) => {
  if (!confirm("Revert this commit via git revert + smoke tests?")) return;
  try {
    const r = await api("/api/agents/revert", "POST", { changeId });
    if (r && !r.ok) alert(r.error || "Revert failed");
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

async function loadState() {
  try {
    const data = await api("/api/agents/state");
    snapshot = data;
    renderAgents();
    renderMessages();
    renderChanges();
  } catch (err) {
    els.typingBar.textContent = `Connection hiccup (${err.message}) — retrying...`;
  }
}

function connectWs() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${location.host}/ws/agents`);
  ws.onopen = () => {
    els.wsBadge.textContent = "LIVE";
    els.wsBadge.style.color = "#34d399";
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.event === "message" && snapshot) {
        const exists = (snapshot.messages || []).some((x) => x.id === msg.payload.id);
        if (!exists) {
          snapshot.messages = [...(snapshot.messages || []), msg.payload].slice(-140);
          renderMessages();
        }
      } else if (msg.event === "coder_message" && snapshot) {
        const list = snapshot.coderMessages || [];
        if (!list.some((x) => x.id === msg.payload.id)) {
          snapshot.coderMessages = [...list, msg.payload].slice(-140);
          renderMessages();
        }
      } else if (msg.event === "moonshot_message" && snapshot) {
        if (!snapshot.moonshot) snapshot.moonshot = { messages: [] };
        const list = snapshot.moonshot.messages || [];
        if (!list.some((x) => x.id === msg.payload.id)) {
          snapshot.moonshot.messages = [...list, msg.payload].slice(-140);
          renderMessages();
        }
      } else if (msg.event === "moonshot_phase" && snapshot) {
        if (!snapshot.moonshot) snapshot.moonshot = {};
        snapshot.moonshot.activeAgent = msg.payload.activeAgent;
        if (msg.payload.agentWork) snapshot.moonshot.agentWork = msg.payload.agentWork;
        renderAgents();
      } else if (msg.event === "dance_party") {
        launchDanceParty(msg.payload);
      } else if (msg.event === "phase" && snapshot) {
        snapshot.currentPhase = msg.payload.phase;
        snapshot.activeAgent = msg.payload.activeAgent;
        if (msg.payload.agentWork) snapshot.agentWork = msg.payload.agentWork;
        renderAgents();
      } else if (msg.event === "change" || msg.event === "status") {
        loadState();
      }
    } catch {}
  };
  ws.onclose = () => {
    els.wsBadge.textContent = "RECONNECTING";
    els.wsBadge.style.color = "#fbbf24";
    setTimeout(connectWs, 2500);
  };
}

els.chatForm.onsubmit = async (e) => {
  e.preventDefault();
  const txt = els.chatInput.value.trim();
  if (!txt) return;
  els.chatInput.value = "";
  els.btnSend.disabled = true;

  // Show Sean's message instantly in UI
  const tempId = `tmp-${Date.now()}`;
  if (snapshot) {
    snapshot.messages = [
      ...(snapshot.messages || []),
      {
        id: tempId,
        ts: new Date().toISOString(),
        agentId: "sean",
        agentName: "Sean",
        color: "#f472b6",
        type: "user",
        text: txt,
      },
    ];
    renderMessages();
  }

  try {
    const endpoint = activeRoomTab === "moonshot" ? "/api/moonshot/chat" : "/api/agents/chat";
    const res = await api(endpoint, "POST", { text: txt, triggerCycle: true });
    if (snapshot && res?.message) {
      if (activeRoomTab === "moonshot") {
        if (!snapshot.moonshot) snapshot.moonshot = { messages: [] };
        if (!snapshot.moonshot.messages.some((m) => m.id === res.message.id)) {
          snapshot.moonshot.messages.push(res.message);
        }
      } else {
        snapshot.messages = snapshot.messages.filter((m) => m.id !== tempId);
        if (!snapshot.messages.some((m) => m.id === res.message.id)) {
          snapshot.messages.push(res.message);
        }
      }
      renderMessages();
    }
  } catch (err) {
    els.typingBar.textContent = `Could not send message: ${err.message}`;
  } finally {
    els.btnSend.disabled = false;
    els.chatInput.focus();
  }
};

if (els.btnShipperPush) {
  els.btnShipperPush.onclick = async () => {
    els.btnShipperPush.disabled = true;
    els.btnShipperPush.textContent = "⏳ SHIPPING...";
    try {
      const r = await api("/api/agents/ship", "POST", { mode: "agent-batch", reason: "war-room-button" });
      if (r && !r.ok) {
        alert(r.error || "Shipper failed to push");
      }
      await loadState();
    } catch (err) {
      alert(err.message);
    } finally {
      els.btnShipperPush.disabled = false;
      els.btnShipperPush.textContent = "🚀 FLATTEN & PUSH";
    }
  };
}

loadState();
connectWs();
setInterval(loadState, 8000);
