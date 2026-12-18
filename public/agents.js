const els = {
  liveDot: document.getElementById("liveDot"),
  phaseSubtitle: document.getElementById("phaseSubtitle"),
  btnRunCycle: document.getElementById("btnRunCycle"),
  btnPause: document.getElementById("btnPause"),
  btnLogout: document.getElementById("btnLogout"),
  wsBadge: document.getElementById("wsBadge"),
  agentsList: document.getElementById("agentsList"),
  piStatsBox: document.getElementById("piStatsBox"),
  targetsList: document.getElementById("targetsList"),
  chatScroll: document.getElementById("chatScroll"),
  msgCount: document.getElementById("msgCount"),
  chatForm: document.getElementById("chatForm"),
  chatInput: document.getElementById("chatInput"),
  btnSendGo: document.getElementById("btnSendGo"),
  changesScroll: document.getElementById("changesScroll"),
  changeCount: document.getElementById("changeCount"),
};

let snapshot = null;

function esc(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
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
  if (res.status === 401) {
    location.href = `/login?next=${encodeURIComponent(location.pathname)}`;
    return null;
  }
  return await res.json();
}

function renderMarkdownLite(raw) {
  let out = esc(raw || "");
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/`([^`\n]+)`/g, "<code style=\"background:#0c2236;padding:1px 5px;border-radius:4px;color:#7de3ff\">$1</code>");
  out = out.replace(/(^|\s)(@(?:Scout|Architect|Coder|Reviewer|Sean))/gi, "$1<strong style=\"color:#38bdf8\">$2</strong>");
  return out;
}

function renderAgents() {
  if (!snapshot) return;
  const activeId = snapshot.activeAgent;
  const team = (snapshot.agents || []).filter((a) => a.id !== "system");
  els.agentsList.innerHTML = team
    .map((a) => {
      const isAct = activeId === a.id;
      return `<div class="agent-card ${isAct ? "active" : ""}">
        <div class="agent-top">
          <span style="color:${esc(a.color)}">${esc(a.name)}</span>
          <span class="badge" style="color:${esc(a.color)}">${isAct ? "WORKING" : esc(a.badge)}</span>
        </div>
        <div class="agent-role">${esc(a.role)}</div>
      </div>`;
    })
    .join("");

  els.targetsList.innerHTML = (snapshot.editableFiles || [])
    .map((t) => `<span class="file-chip" title="${esc(t.area)}">${esc(t.file)}</span>`)
    .join("");

  const tunnelLine = snapshot.tunnelUrl
    ? `<a class="tunnel-pill" href="${esc(snapshot.tunnelUrl)}/agents" target="_blank">🌐 External URL: ${esc(snapshot.tunnelUrl)}/agents</a>`
    : `<div style="margin-top:6px;color:#8cb3d0">External tunnel: checking...</div>`;

  els.piStatsBox.innerHTML = `
    <div><strong>Cycles:</strong> ${snapshot.cycleCount || 0} (${snapshot.totalApplied || 0} deployed / ${snapshot.totalFailed || 0} rolled back)</div>
    <div><strong>Planner:</strong> <code>${esc(snapshot.plannerModel || "qwen3.5:0.8b")}</code></div>
    <div><strong>Coder:</strong> <code>${esc(snapshot.coderModel || "qwen2.5-coder:1.5b")}</code></div>
    <div><strong>Auto-Loop:</strong> ${snapshot.paused ? "PAUSED" : "ON (every 3m)"}</div>
    ${tunnelLine}
  `;

  els.liveDot.classList.toggle("busy", Boolean(snapshot.isRunning));
  els.phaseSubtitle.textContent = snapshot.isRunning
    ? `${snapshot.activeAgent || "Team"} is working right now...`
    : snapshot.paused
      ? `Paused (${snapshot.pauseReason || "awaiting resume"})`
      : `Auto-evolving continuously on Raspberry Pi 5 (new cycle every 3m)`;

  els.btnRunCycle.disabled = Boolean(snapshot.isRunning);
  els.btnPause.textContent = snapshot.paused ? "▶ RESUME" : "⏸ PAUSE";
  els.btnPause.dataset.paused = snapshot.paused ? "1" : "0";
  if (els.btnLogout) els.btnLogout.style.display = snapshot.authRequired ? "" : "none";
}

function renderMessages() {
  if (!snapshot) return;
  const msgs = snapshot.messages || [];
  els.msgCount.textContent = `${msgs.length} msgs`;
  const wasAtBottom = els.chatScroll.scrollHeight - els.chatScroll.scrollTop - els.chatScroll.clientHeight < 60;
  els.chatScroll.innerHTML = msgs
    .map((m) => {
      const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString() : "";
      const diffBlock = m.diff ? `<pre class="diff" style="margin-top:7px">${formatDiffHtml(m.diff)}</pre>` : "";
      return `<div class="msg ${esc(m.type)}">
        <div class="msg-head">
          <span class="badge" style="color:${esc(m.color)}">${esc(m.agentName)} &bull; ${esc(m.badge)}</span>
          <span class="msg-ts">${esc(m.file ? `${m.file} • ` : "")}${esc(timeStr)}</span>
        </div>
        <div class="msg-body">${renderMarkdownLite(m.text)}</div>
        ${diffBlock}
      </div>`;
    })
    .join("");
  if (wasAtBottom || msgs.length <= 8) {
    els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
  }
}

function renderChanges() {
  if (!snapshot) return;
  const changes = [...(snapshot.changes || [])].reverse();
  const applied = changes.filter((c) => c.status === "applied").length;
  els.changeCount.textContent = `${applied} deployed`;

  if (!changes.length) {
    const commitsHtml = (snapshot.recentCommits || [])
      .map((line) => `<div style="font-family:monospace;font-size:12px;margin-bottom:5px;color:#9fc6e4">${esc(line)}</div>`)
      .join("");
    els.changesScroll.innerHTML = `<div class="change-card">
      <div class="change-title">No War Room code commits recorded yet</div>
      <div class="change-meta">Click <strong>⚡ RUN AGENT CYCLE</strong> or send a coding instruction in the chat room to see live diffs &amp; commits here.</div>
      ${commitsHtml ? `<div style="margin-top:10px"><strong>Recent Pi Git Commits:</strong>${commitsHtml}</div>` : ""}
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
              <span style="color:${badgeColor};font-weight:700">${isReverted ? "REVERTED" : "APPLIED &amp; TESTED"}</span>
              &bull; <code>${esc(c.file)}</code>
              ${c.commitHash ? `&bull; commit <code>${esc(c.commitHash)}</code>` : ""}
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
  if (!confirm("Revert this committed code change cleanly via git revert + smoke tests?")) return;
  const r = await api("/api/agents/revert", "POST", { changeId });
  if (r && !r.ok) alert(r.error || "Revert failed");
  await loadState();
};

async function loadState() {
  const data = await api("/api/agents/state");
  if (!data) return;
  snapshot = data;
  renderAgents();
  renderMessages();
  renderChanges();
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
        snapshot.messages = [...(snapshot.messages || []), msg.payload].slice(-160);
        renderMessages();
      } else if (msg.event === "phase" && snapshot) {
        snapshot.currentPhase = msg.payload.phase;
        snapshot.activeAgent = msg.payload.activeAgent;
        snapshot.isRunning = msg.payload.isRunning;
        renderAgents();
      } else if (msg.event === "change" || msg.event === "status") {
        loadState();
      }
    } catch {}
  };
  ws.onclose = () => {
    els.wsBadge.textContent = "RECONNECTING";
    els.wsBadge.style.color = "#fbbf24";
    setTimeout(connectWs, 3000);
  };
}

els.btnRunCycle.onclick = async () => {
  els.btnRunCycle.disabled = true;
  await api("/api/agents/run", "POST", {});
  await loadState();
};

els.btnPause.onclick = async () => {
  const currentlyPaused = els.btnPause.dataset.paused === "1";
  await api("/api/agents/pause", "POST", { paused: !currentlyPaused });
  await loadState();
};

els.btnLogout.onclick = async () => {
  await api("/api/auth/logout", "POST", {});
  location.href = "/login";
};

els.chatForm.onsubmit = async (e) => {
  e.preventDefault();
  const txt = els.chatInput.value.trim();
  if (!txt) return;
  els.chatInput.value = "";
  els.btnSendGo.disabled = true;
  try {
    await api("/api/agents/chat", "POST", { text: txt, triggerCycle: true });
    await loadState();
  } finally {
    els.btnSendGo.disabled = false;
  }
};

loadState();
connectWs();
setInterval(loadState, 20000);
