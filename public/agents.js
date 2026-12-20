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
      : urlRoomParam === "qa" || location.pathname === "/qa"
        ? "qa"
        : urlRoomParam === "debug" || location.pathname === "/debug"
          ? "debug"
          : urlRoomParam === "ui-studio" || location.pathname === "/ui-studio"
            ? "ui_studio"
            : urlRoomParam === "press" || location.pathname === "/press"
              ? "press"
              : "main";

const tabMainBtn = document.getElementById("tabMainRoom");
const tabCodersBtn = document.getElementById("tabCodersRoom");
const tabMoonshotBtn = document.getElementById("tabMoonshotRoom");
const tabQaBtn = document.getElementById("tabQaRoom");
const tabDebugBtn = document.getElementById("tabDebugRoom");
const tabUiStudioBtn = document.getElementById("tabUiStudioRoom");
const tabPressBtn = document.getElementById("tabPressRoom");
const coderMsgBadge = document.getElementById("coderMsgBadge");
const moonshotMsgBadge = document.getElementById("moonshotMsgBadge");
const qaMsgBadge = document.getElementById("qaMsgBadge");
const debugMsgBadge = document.getElementById("debugMsgBadge");
const uiMsgBadge = document.getElementById("uiMsgBadge");
const pressMsgBadge = document.getElementById("pressMsgBadge");
const btnHeaderCoders = document.getElementById("btnHeaderCoders");
const btnHeaderMoonshot = document.getElementById("btnHeaderMoonshot");
const btnHeaderQa = document.getElementById("btnHeaderQa");
const btnHeaderDebug = document.getElementById("btnHeaderDebug");
const btnHeaderUiStudio = document.getElementById("btnHeaderUiStudio");
const btnHeaderPress = document.getElementById("btnHeaderPress");
const btnHeaderTasks = document.getElementById("btnHeaderTasks");
const btnHeaderPayroll = document.getElementById("btnHeaderPayroll");
const btnTeamBuilding = document.getElementById("btnTeamBuilding");
const tabRightTasks = document.getElementById("tabRightTasks");
const tabRightPayroll = document.getElementById("tabRightPayroll");
const tabRightDiffs = document.getElementById("tabRightDiffs");
const taskTabCount = document.getElementById("taskTabCount");
let activeRightTab = "tasks"; // "tasks" | "payroll" | "diffs"

function setRightTab(tab) {
  activeRightTab = ["tasks", "payroll", "diffs"].includes(tab) ? tab : "tasks";
  tabRightTasks?.classList.toggle("primary", activeRightTab === "tasks");
  tabRightPayroll?.classList.toggle("primary", activeRightTab === "payroll");
  tabRightDiffs?.classList.toggle("primary", activeRightTab === "diffs");
  renderChanges();
}
tabRightTasks?.addEventListener("click", () => setRightTab("tasks"));
tabRightPayroll?.addEventListener("click", () => setRightTab("payroll"));
tabRightDiffs?.addEventListener("click", () => setRightTab("diffs"));
btnHeaderTasks?.addEventListener("click", () => setRightTab("tasks"));
btnHeaderPayroll?.addEventListener("click", () => setRightTab("payroll"));

// Dance party modal permanently removed.

const uiCompareModal = document.getElementById("uiCompareModal");
const uiCompareBody = document.getElementById("uiCompareBody");
const btnCmpMerged = document.getElementById("btnCmpMerged");
const btnCmpSide = document.getElementById("btnCmpSide");
const btnCmpDiff = document.getElementById("btnCmpDiff");
const btnCmpClose = document.getElementById("btnCmpClose");
let uiCompareState = { before: "", after: "", mode: "merged", pct: 50 };

function renderUiCompareModal() {
  if (!uiCompareBody) return;
  const { before, after, mode, pct } = uiCompareState;
  btnCmpMerged?.classList.toggle("primary", mode === "merged");
  btnCmpSide?.classList.toggle("primary", mode === "side");
  btnCmpDiff?.classList.toggle("primary", mode === "diff");

  if (mode === "side" || !before || !after) {
    uiCompareBody.innerHTML = `<div class="ui-side-grid">
      ${before ? `<div class="ui-side-card"><div style="font-size:0.8rem;font-weight:800;color:#93c5fd;margin-bottom:6px">📸 BEFORE</div><img src="${esc(before)}" alt="Before" /></div>` : ""}
      ${after ? `<div class="ui-side-card"><div style="font-size:0.8rem;font-weight:800;color:#34d399;margin-bottom:6px">✨ AFTER (LIVE ON 5&quot; SCREEN)</div><img src="${esc(after)}" alt="After" /></div>` : ""}
    </div>`;
    return;
  }

  if (mode === "diff") {
    uiCompareBody.innerHTML = `<div class="ui-slider-stage" id="uiDiffStage">
      <img src="${esc(after)}" alt="After" style="opacity:0.45" />
      <canvas id="uiDiffCanvas" width="800" height="480"></canvas>
      <span class="ui-slider-tag left">⚡ CHANGED PIXELS HIGHLIGHTED IN NEON MAGENTA</span>
    </div>`;
    const canvas = document.getElementById("uiDiffCanvas");
    const ctx = canvas?.getContext("2d");
    if (ctx) {
      const imgA = new Image();
      const imgB = new Image();
      imgA.crossOrigin = "anonymous";
      imgB.crossOrigin = "anonymous";
      let loaded = 0;
      const drawDiff = () => {
        if (++loaded < 2) return;
        const w = 800;
        const h = 480;
        const c1 = document.createElement("canvas");
        const c2 = document.createElement("canvas");
        c1.width = c2.width = w;
        c1.height = c2.height = h;
        const x1 = c1.getContext("2d");
        const x2 = c2.getContext("2d");
        x1.drawImage(imgA, 0, 0, w, h);
        x2.drawImage(imgB, 0, 0, w, h);
        const d1 = x1.getImageData(0, 0, w, h).data;
        const d2 = x2.getImageData(0, 0, w, h).data;
        const out = ctx.createImageData(w, h);
        let changed = 0;
        for (let i = 0; i < d1.length; i += 4) {
          const delta = Math.abs(d1[i] - d2[i]) + Math.abs(d1[i + 1] - d2[i + 1]) + Math.abs(d1[i + 2] - d2[i + 2]);
          if (delta > 36) {
            out.data[i] = 255;
            out.data[i + 1] = 45;
            out.data[i + 2] = 175;
            out.data[i + 3] = 235;
            changed++;
          } else {
            out.data[i + 3] = 0;
          }
        }
        ctx.putImageData(out, 0, 0);
        const tag = document.querySelector("#uiDiffStage .ui-slider-tag");
        if (tag) tag.textContent = `⚡ ${((changed / (w * h)) * 100).toFixed(1)}% OF PIXELS CHANGED (MAGENTA = DIFF)`;
      };
      imgA.onload = drawDiff;
      imgB.onload = drawDiff;
      imgA.src = before;
      imgB.src = after;
    }
    return;
  }

  // Default: MERGED SLIDER (wipe left/right to compare BEFORE vs AFTER seamlessly!)
  uiCompareBody.innerHTML = `<div class="ui-slider-stage">
    <img src="${esc(before)}" alt="Before" />
    <div class="ui-slider-after-wrap" id="uiAfterWrap" style="clip-path:inset(0 0 0 ${pct}%)">
      <img src="${esc(after)}" alt="After" />
    </div>
    <div class="ui-slider-divider" id="uiSliderDiv" style="left:${pct}%"></div>
    <div class="ui-slider-handle" id="uiSliderHandle" style="left:${pct}%">↔</div>
    <span class="ui-slider-tag left">📸 BEFORE</span>
    <span class="ui-slider-tag right">✨ AFTER</span>
    <input type="range" min="0" max="100" value="${pct}" class="ui-slider-range" id="uiSliderRange" aria-label="Before and After wipe slider" />
  </div>
  <div style="text-align:center;font-size:0.8rem;color:#93c5fd">Drag left / right across the image to compare BEFORE vs AFTER pixel-by-pixel • Or click <strong>BOTH ENLARGED</strong> / <strong>SPOT DIFF</strong></div>`;

  const range = document.getElementById("uiSliderRange");
  const afterWrap = document.getElementById("uiAfterWrap");
  const divEl = document.getElementById("uiSliderDiv");
  const handleEl = document.getElementById("uiSliderHandle");
  range?.addEventListener("input", (e) => {
    const v = Number(e.target.value);
    uiCompareState.pct = v;
    if (afterWrap) afterWrap.style.clipPath = `inset(0 0 0 ${v}%)`;
    if (divEl) divEl.style.left = `${v}%`;
    if (handleEl) handleEl.style.left = `${v}%`;
  });
}

function openUiCompare(before, after) {
  uiCompareState = { before: before || "", after: after || "", mode: before && after ? "merged" : "side", pct: 50 };
  renderUiCompareModal();
  uiCompareModal?.classList.add("show");
}

btnCmpMerged?.addEventListener("click", () => { uiCompareState.mode = "merged"; renderUiCompareModal(); });
btnCmpSide?.addEventListener("click", () => { uiCompareState.mode = "side"; renderUiCompareModal(); });
btnCmpDiff?.addEventListener("click", () => { uiCompareState.mode = "diff"; renderUiCompareModal(); });
btnCmpClose?.addEventListener("click", () => uiCompareModal?.classList.remove("show"));
uiCompareModal?.addEventListener("click", () => uiCompareModal.classList.remove("show"));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") uiCompareModal?.classList.remove("show");
});
window.openUiCompare = openUiCompare;
els.chatScroll?.addEventListener("click", (e) => {
  const pair = e.target?.closest?.(".ui-shots-pair");
  if (!pair) return;
  openUiCompare(pair.getAttribute("data-before") || "", pair.getAttribute("data-after") || "");
});

function setRoomTab(tab) {
  activeRoomTab = ["main", "coders", "moonshot", "qa", "debug", "ui_studio", "press"].includes(tab) ? tab : "main";
  tabMainBtn?.classList.toggle("primary", activeRoomTab === "main");
  tabCodersBtn?.classList.toggle("primary", activeRoomTab === "coders");
  tabMoonshotBtn?.classList.toggle("primary", activeRoomTab === "moonshot");
  tabQaBtn?.classList.toggle("primary", activeRoomTab === "qa");
  tabDebugBtn?.classList.toggle("primary", activeRoomTab === "debug");
  tabUiStudioBtn?.classList.toggle("primary", activeRoomTab === "ui_studio");
  tabPressBtn?.classList.toggle("primary", activeRoomTab === "press");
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
  if (btnHeaderQa) {
    const qaSt = snapshot?.qa?.lastStatus === "green" ? "✅ GREEN" : "LIVE";
    btnHeaderQa.innerHTML =
      activeRoomTab === "qa"
        ? `💬 BACK TO MAIN ROOM`
        : `🛡️ QA REVIEW ROOM <span id="hdrQaBadge">(${qaSt})</span>`;
  }
  if (btnHeaderDebug) {
    const dbgSt = snapshot?.debug?.bugsFixed ? `${snapshot.debug.bugsFixed} FIXED` : "CLEAN";
    btnHeaderDebug.innerHTML =
      activeRoomTab === "debug"
        ? `💬 BACK TO MAIN ROOM`
        : `🐞 DEBUG ROOM <span id="hdrDebugBadge">(${dbgSt})</span>`;
  }
  if (btnHeaderUiStudio) {
    btnHeaderUiStudio.innerHTML =
      activeRoomTab === "ui_studio"
        ? `💬 BACK TO MAIN ROOM`
        : `🎨 UI STUDIO <span id="hdrUiBadge">(${snapshot?.uiStudio?.shippedCount || 0})</span>`;
  }
  if (btnHeaderPress) {
    btnHeaderPress.innerHTML =
      activeRoomTab === "press"
        ? `💬 BACK TO MAIN ROOM`
        : `📰 PRESS ROOM <span id="hdrPressCount">(${(snapshot?.press?.briefCount || 0)})</span>`;
  }
  renderMessages();
}
tabMainBtn?.addEventListener("click", () => setRoomTab("main"));
tabCodersBtn?.addEventListener("click", () => setRoomTab("coders"));
tabMoonshotBtn?.addEventListener("click", () => setRoomTab("moonshot"));
tabQaBtn?.addEventListener("click", () => setRoomTab("qa"));
tabDebugBtn?.addEventListener("click", () => setRoomTab("debug"));
tabUiStudioBtn?.addEventListener("click", () => setRoomTab("ui_studio"));
tabPressBtn?.addEventListener("click", () => setRoomTab("press"));
btnHeaderCoders?.addEventListener("click", () => setRoomTab(activeRoomTab === "coders" ? "main" : "coders"));
btnHeaderMoonshot?.addEventListener("click", () => setRoomTab(activeRoomTab === "moonshot" ? "main" : "moonshot"));
btnHeaderQa?.addEventListener("click", () => setRoomTab(activeRoomTab === "qa" ? "main" : "qa"));
btnHeaderDebug?.addEventListener("click", () => setRoomTab(activeRoomTab === "debug" ? "main" : "debug"));
btnHeaderUiStudio?.addEventListener("click", () => setRoomTab(activeRoomTab === "ui_studio" ? "main" : "ui_studio"));
btnHeaderPress?.addEventListener("click", () => setRoomTab(activeRoomTab === "press" ? "main" : "press"));

function esc(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatMoney(n) {
  const num = Number(n || 0);
  return `$${num.toLocaleString()}`;
}

function formatCompactMoney(n) {
  const num = Number(n || 0);
  if (num >= 1000000) return `$${(num / 1000000).toFixed(2)}M`;
  if (num >= 1000) return `$${(num / 1000).toFixed(num % 1000 === 0 ? 0 : 1)}k`;
  return `$${num}`;
}

function renderInlineMarkdown(text) {
  let out = esc(text);
  // Inline code first (protect from emphasis parsing)
  const codeTokens = [];
  out = out.replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = codeTokens.push(`<code>${code}</code>`) - 1;
    return `@@CODE${idx}@@`;
  });
  // Markdown links
  out = out.replace(
    /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/api\/moonshot\/doc\/[^\s)]+)\)/g,
    '<a href="$2" target="_blank" rel="noopener">$1</a>'
  );
  // Bold (**text**)
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  // Italics (*text* or _text_)
  out = out.replace(/(^|[^*\w])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^_\w])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");
  // @Mentions
  out = out.replace(
    /(^|\s)(@(?:Steve(?:\s*\(CEO\))?|CEO|PM\s+(?:Dev|Moonshot|QA(?:\s*&\s*Ops)?)|Manager|Scout|Architect|Coder(?:\s+(?:Alpha|Beta|Gamma))?|Senior|Reviewer|Shipper|Nova|Orion|Lyra|Sean))/gi,
    '$1<span class="md-mention">$2</span>'
  );
  // Restore code pills
  out = out.replace(/@@CODE(\d+)@@/g, (_m, i) => codeTokens[Number(i)] || "");
  return out;
}

function renderProseBlocks(prose) {
  const normalized = String(prose || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";
  const lines = normalized.split("\n");
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i++;
      continue;
    }

    // Headings: #, ##, ###
    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const level = Math.min(4, Math.max(2, hMatch[1].length + 1));
      html.push(`<h${level}>${renderInlineMarkdown(hMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Blockquotes: > ...
    if (/^>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      html.push(`<blockquote>${qLines.map((l) => renderInlineMarkdown(l)).join("<br/>")}</blockquote>`);
      continue;
    }

    // Unordered list: - , * , • (also normalizes double bullets like "* - **Cut:**")
    if (/^(?:[-*•]\s+)+/.test(line)) {
      const items = [];
      while (i < lines.length && /^(?:[-*•]\s+)+/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^(?:[-*•]\s+)+/, ""))}</li>`);
        i++;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list: 1. , 2.
    if (/^\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Regular paragraph — gather consecutive non-special lines
    const pLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s+|>\s?|[-*•]\s+|\d+\.\s+)/.test(lines[i].trim())
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    const joined = pLines.join(" ");

    // Auto-break very long wall-of-text paragraphs (3+ sentences, >260 chars) into scannable paragraphs
    if (joined.length > 260) {
      const sentences = joined.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [joined];
      if (sentences.length >= 3) {
        const mid = Math.ceil(sentences.length / 2);
        html.push(`<p>${renderInlineMarkdown(sentences.slice(0, mid).join("").trim())}</p>`);
        html.push(`<p>${renderInlineMarkdown(sentences.slice(mid).join("").trim())}</p>`);
        continue;
      }
    }
    html.push(`<p>${renderInlineMarkdown(joined)}</p>`);
  }

  return html.join("");
}

function renderMarkdownLite(raw) {
  const parts = String(raw || "").split(/(```[\s\S]*?```)/g);
  return parts
    .map((part) => {
      if (part.startsWith("```") && part.endsWith("```")) {
        const inner = part.replace(/^```[a-zA-Z0-9_-]*\r?\n?/, "").replace(/\r?\n?```$/, "");
        return `<pre class="diff" style="color:#cde4f7">${esc(inner)}</pre>`;
      }
      return renderProseBlocks(part);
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
  const payMap = {};
  for (const emp of snapshot.rewards?.leaderboard || []) {
    payMap[emp.id] = emp;
  }

  const hdrBonusEl = document.getElementById("hdrBonusTotal");
  if (hdrBonusEl) {
    hdrBonusEl.textContent = `(${formatMoney(snapshot.rewards?.totalBonusesPaid || 0)})`;
  }

  const renderCard = (a) => {
    const isAct = activeId === a.id || moonActive === a.id;
    const doing = workMap[a.id] || moonWork[a.id] || "Listening in #ATLAS-DEV-CHAT";
    const pay = payMap[a.id];
    const compHtml = pay
      ? `<div class="agent-comp">
          <span>💰 ${formatCompactMoney(pay.totalComp)}/yr</span>
          <span style="color:${pay.bonusesEarned > 0 ? "#34d399" : "#8cb0ce"}">+${formatMoney(pay.bonusesEarned)}</span>
        </div>`
      : "";
    return `<div class="agent-card ${isAct ? "active" : ""}">
      <div class="agent-top">
        <span style="color:${esc(a.color)}">${esc(a.name)}</span>
        <span class="badge" style="color:${esc(a.color)}">${isAct ? "TYPING..." : esc(a.badge)}</span>
      </div>
      <div class="agent-role">${esc(a.role)}</div>
      ${compHtml}
      <div class="agent-work">${esc(doing)}</div>
    </div>`;
  };

  const groups = [
    { label: "🍎 EXECUTIVE", ids: ["ceo"] },
    { label: "🏢 VP MANAGEMENT", ids: ["manager"] },
    { label: "📋 PROJECT MANAGERS", ids: ["pm_dev", "pm_moonshot", "pm_qa"] },
    { label: "💻 ENGINEERING SQUAD", ids: ["coder_alpha", "coder_beta", "coder_gamma", "architect", "senior"] },
    { label: "🚀 MOONSHOT R&D", ids: ["nova", "orion", "lyra"] },
    { label: "🛡️ QA & RELEASE", ids: ["reviewer", "shipper"] },
  ];

  els.agentsList.innerHTML = groups
    .map((g) => {
      const members = g.ids.map((id) => team.find((a) => a.id === id)).filter(Boolean);
      if (!members.length) return "";
      return `<div class="section-hdr" style="margin:10px 0 6px;font-size:0.72rem">${g.label}</div>` + members.map(renderCard).join("");
    })
    .join("");

  const activeProfile = team.find((a) => a.id === activeId);
  if (activeProfile) {
    const activity = workMap[activeId] || "thinking...";
    els.typingBar.textContent = `💬 ${activeProfile.name} is ${activity}`;
    els.phaseSubtitle.textContent = `${activeProfile.name}: ${activity}`;
  } else {
    els.typingBar.textContent = "💬 Agents active in #ATLAS-DEV-CHAT — type below anytime";
    els.phaseSubtitle.textContent = `Live on Raspberry Pi 5 • ${snapshot.totalApplied || 0} upgrades • ${formatMoney(snapshot.rewards?.totalBonusesPaid || 0)} bonuses paid`;
  }
}

function renderMessages() {
  if (!snapshot) return;
  const mainMsgs = (snapshot.messages || []).filter((m) => m.agentId !== "system");
  const coderMsgs = snapshot.coderMessages || [];
  const moonMsgs = snapshot.moonshot?.messages || [];
  const qaMsgs = snapshot.qa?.messages || [];
  const debugMsgs = snapshot.debug?.messages || [];
  const uiMsgs = snapshot.uiStudio?.messages || [];
  const pressMsgs = snapshot.press?.messages || [];
  if (coderMsgBadge) coderMsgBadge.textContent = `(${coderMsgs.length})`;
  if (moonshotMsgBadge) moonshotMsgBadge.textContent = `(${moonMsgs.length})`;
  if (qaMsgBadge) qaMsgBadge.textContent = `(${qaMsgs.length})`;
  if (debugMsgBadge) debugMsgBadge.textContent = `(${debugMsgs.length})`;
  if (uiMsgBadge) uiMsgBadge.textContent = `(${uiMsgs.length})`;
  if (pressMsgBadge) pressMsgBadge.textContent = `(${pressMsgs.length})`;
  const hdrCountEl = document.getElementById("hdrCoderCount");
  if (hdrCountEl) hdrCountEl.textContent = `(${coderMsgs.length})`;
  const hdrMoonEl = document.getElementById("hdrMoonshotCount");
  if (hdrMoonEl) hdrMoonEl.textContent = `(${moonMsgs.length})`;
  const hdrQaEl = document.getElementById("hdrQaBadge");
  if (hdrQaEl) hdrQaEl.textContent = snapshot.qa?.lastStatus === "green" ? "(✅ GREEN)" : `(${qaMsgs.length})`;
  const hdrDebugEl = document.getElementById("hdrDebugBadge");
  if (hdrDebugEl) hdrDebugEl.textContent = snapshot.debug?.bugsFixed ? `(${snapshot.debug.bugsFixed} FIXED)` : "(CLEAN)";
  const hdrUiEl = document.getElementById("hdrUiBadge");
  if (hdrUiEl) hdrUiEl.textContent = `(${snapshot.uiStudio?.shippedCount || 0})`;
  const hdrPressEl = document.getElementById("hdrPressCount");
  if (hdrPressEl) hdrPressEl.textContent = `(${snapshot.press?.briefCount || pressMsgs.length})`;

  const msgs =
    activeRoomTab === "coders"
      ? coderMsgs
      : activeRoomTab === "moonshot"
        ? moonMsgs
        : activeRoomTab === "qa"
          ? qaMsgs
          : activeRoomTab === "debug"
            ? debugMsgs
            : activeRoomTab === "ui_studio"
              ? uiMsgs
              : activeRoomTab === "press"
                ? pressMsgs
                : mainMsgs;
  els.msgCount.textContent = `${msgs.length} msgs`;
  const wasAtBottom = els.chatScroll.scrollHeight - els.chatScroll.scrollTop - els.chatScroll.clientHeight < 90;

  if (activeRoomTab === "ui_studio") {
    const u = snapshot.uiStudio || {};
    const uiBanner = `<div class="msg" style="border-color:#f472b6;background:linear-gradient(135deg, rgba(80,7,36,0.55), rgba(15,23,42,0.92))">
      <div style="font-weight:900;font-size:1.05rem;color:#fbcfe8">🎨 Internal 5-Inch Touchscreen UI Studio — Auto-Upgrading Live</div>
      <div style="font-size:0.86rem;color:#f9a8d4;margin-top:3px"><strong>Pixel</strong> (inspects real 800×480 screenshots) → <strong>Craft</strong> (improves button placement, touch targets &amp; layout) → <strong>TouchQA</strong> (verifies DOM &amp; auto-ships). Auto-Upgrades Shipped: <strong>${u.shippedCount || 0}</strong></div>
    </div>`;
    if (!msgs.length) {
      els.chatScroll.innerHTML = uiBanner;
      return;
    }
    const afterByPass = {};
    for (const msg of msgs) {
      const mAfter = String(msg.afterShot || "").match(/pass-(\d+)-after\.png/i);
      if (mAfter) afterByPass[mAfter[1]] = msg.afterShot;
    }
    els.chatScroll.innerHTML =
      uiBanner +
      msgs
        .map((m) => {
          const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
          const tag = m.model ? ` • ${m.model}` : "";
          const mBefore = String(m.beforeShot || "").match(/pass-(\d+)-before\.png/i);
          const pairedAfter = m.afterShot || (mBefore ? afterByPass[mBefore[1]] || "" : "");
          const tabTag = m.targetTab ? ` (${m.targetTab})` : "";
          const shotsHtml =
            m.beforeShot || pairedAfter
              ? `<div class="ui-shots-pair" data-before="${esc(m.beforeShot || "")}" data-after="${esc(pairedAfter)}" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:10px;margin:6px 0 10px;cursor:zoom-in" title="Click to enlarge & compare BEFORE vs AFTER">
                  ${
                    m.beforeShot
                      ? `<div style="background:#07101c;border:1px solid #264869;border-radius:10px;padding:6px">
                          <div style="font-size:0.75rem;font-weight:800;color:#93c5fd;margin-bottom:4px">📸 BEFORE${esc(tabTag)} <span style="opacity:0.7;font-weight:600">${pairedAfter ? "(click for merged slider)" : "(capturing AFTER...)"}</span></div>
                          <img src="${esc(m.beforeShot)}" alt="Before UI Upgrade" style="width:100%;border-radius:6px;display:block;border:1px solid #16304a" loading="lazy" />
                        </div>`
                      : ""
                  }
                  ${
                    pairedAfter
                      ? `<div style="background:#07101c;border:1px solid #10b981;border-radius:10px;padding:6px">
                          <div style="font-size:0.75rem;font-weight:800;color:#34d399;margin-bottom:4px">✨ AFTER${esc(tabTag)} <span style="opacity:0.7;font-weight:600">(click for merged slider)</span></div>
                          <img src="${esc(pairedAfter)}" alt="After UI Upgrade" style="width:100%;border-radius:6px;display:block;border:1px solid #16304a" loading="lazy" />
                        </div>`
                      : ""
                  }
                </div>`
              : "";
          return `<div class="msg ${esc(m.type)}">
            <div class="msg-head">
              <span class="badge" style="color:${esc(m.color)}">${esc(m.agentName)}${esc(tag)}</span>
              <span class="msg-ts">${esc(timeStr)}</span>
            </div>
            <div class="msg-body">${shotsHtml}${renderMarkdownLite(m.text)}</div>
          </div>`;
        })
        .join("");
    if (wasAtBottom || msgs.length <= 10) els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
    return;
  }

  if (activeRoomTab === "debug") {
    const dbg = snapshot.debug || {};
    const debugBanner = `<div class="msg" style="border-color:#f87171;background:linear-gradient(135deg, rgba(69,10,10,0.55), rgba(15,23,42,0.92));display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div>
        <div style="font-weight:900;font-size:1.05rem;color:#fecaca">🐞 Autonomous Self-Healing Debug Room (3 Agents)</div>
        <div style="font-size:0.86rem;color:#fca5a5;margin-top:3px"><strong>Scanner</strong> (scans every 2m) → <strong>Fixer</strong> (auto-patches bugs) → <strong>Auto-Shipper</strong> (verifies, auto-approves &amp; pushes to GitHub). Scans: <strong>${dbg.scanCount || 0}</strong> • Auto-Fixed: <strong>${dbg.bugsFixed || 0}</strong></div>
      </div>
      <button class="danger" onclick="runDebugScanNow()">▶ SCAN &amp; AUTO-FIX NOW</button>
    </div>`;
    if (!msgs.length) {
      els.chatScroll.innerHTML = debugBanner;
      return;
    }
    els.chatScroll.innerHTML =
      debugBanner +
      msgs
        .map((m) => {
          const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
          const fileTag = m.file ? `${m.file} • ` : "";
          return `<div class="msg ${esc(m.type)}">
            <div class="msg-head">
              <span class="badge" style="color:${esc(m.color)}">${esc(m.agentName)}</span>
              <span class="msg-ts">${esc(fileTag)}${esc(timeStr)}</span>
            </div>
            <div class="msg-body">${renderMarkdownLite(m.text)}</div>
          </div>`;
        })
        .join("");
    if (wasAtBottom || msgs.length <= 10) els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
    return;
  }

  if (activeRoomTab === "press") {
    const pressBanner = `<div class="msg" style="border-color:#94a3b8;background:linear-gradient(135deg, rgba(30,41,59,0.9), rgba(15,23,42,0.95));display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div>
        <div style="font-weight:900;font-size:1.05rem;color:#ffffff">🍎 Atlas Labs Press Room — Steve (CEO) Keynotes</div>
        <div style="font-size:0.86rem;color:#cbd5e1;margin-top:3px">Fortune 500 Chain: <strong>Teams → PMs (Dev / Moonshot / QA) → Manager (VP) → Steve (CEO)</strong>. Publishes a Keynote News Brief on every GitHub push.</div>
      </div>
      <button class="primary" onclick="runCeoBriefNow()" style="background:#f8fafc;color:#0f172a;border-color:#ffffff">🍎 PUBLISH CEO BRIEF NOW</button>
    </div>`;
    if (!msgs.length) {
      els.chatScroll.innerHTML = pressBanner;
      return;
    }
    els.chatScroll.innerHTML =
      pressBanner +
      msgs
        .map((m) => {
          const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
          const commitTag = m.commitHash ? ` • ${m.commitHash}` : "";
          return `<div class="msg" style="border-color:#475569;background:#0b1320">
            <div class="msg-head">
              <span class="badge" style="color:${esc(m.color)};background:#1e293b">${esc(m.agentName)}${esc(commitTag)}</span>
              <span class="msg-ts">${esc(timeStr)}</span>
            </div>
            <div class="msg-body">${renderMarkdownLite(m.text)}</div>
          </div>`;
        })
        .join("");
    if (wasAtBottom || msgs.length <= 10) els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
    return;
  }

  if (activeRoomTab === "qa") {
    const qaBanner = `<div class="msg deployed" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <div>
        <div style="font-weight:900;color:#7dd3fc">🛡️ Pi 5 &amp; GitHub Auto-QA Review Room</div>
        <div style="font-size:0.86rem;color:#b8d7f0">Audits Pi services, RAM/temp, smoke tests, and auto-syncs GitHub every 3 minutes.</div>
      </div>
      <button class="primary" onclick="runQaAuditNow()">▶ RUN QA &amp; GIT SYNC NOW</button>
    </div>`;
    if (!msgs.length) {
      els.chatScroll.innerHTML = qaBanner;
      return;
    }
    els.chatScroll.innerHTML =
      qaBanner +
      msgs
        .map((m) => {
          const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
          const modelTag = m.model ? ` • ${m.model}` : "";
          return `<div class="msg ${esc(m.type)}">
            <div class="msg-head">
              <span class="badge" style="color:${esc(m.color)}">${esc(m.agentName)}${esc(modelTag)}</span>
              <span class="msg-ts">${esc(timeStr)}</span>
            </div>
            <div class="msg-body">${renderMarkdownLite(m.text)}</div>
          </div>`;
        })
        .join("");
    if (wasAtBottom || msgs.length <= 10) els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
    return;
  }

  if (!msgs.length && activeRoomTab === "coders") {
    els.chatScroll.innerHTML = `<div class="msg">
      <div class="msg-body"><p>Coder Alpha (Qwen 3.5 2B), Coder Beta (Qwen Coder 1.5B), and Coder Gamma (Gemma 3 1B) will debate and draft code privately here as soon as Architect hands them the next task.</p></div>
    </div>`;
    return;
  }
  if (!msgs.length && activeRoomTab === "moonshot") {
    els.chatScroll.innerHTML = `<div class="msg">
      <div class="msg-body"><p>Nova (Visionary), Orion (Devil's Advocate), and Lyra (UX Minimalist) are debating game-changing Atlas moonshots in parallel! Hard-won consensus earns company bonuses and a Dance Party!</p></div>
    </div>`;
    return;
  }

  els.chatScroll.innerHTML = msgs
    .map((m) => {
      const timeStr = m.ts ? new Date(m.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
      const diffBlock = m.diff ? `<pre class="diff">${formatDiffHtml(m.diff)}</pre>` : "";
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

function renderPayrollPanel() {
  const r = snapshot?.rewards;
  const tb = snapshot?.teamBuilding;
  if (!r) {
    els.changesScroll.innerHTML = `<div class="change-card"><div class="change-meta">Loading Co-Op payroll &amp; morale ledger...</div></div>`;
    return;
  }

  const shipProgress = (r.totalShips || 0) % 5;
  const shipPct = Math.round((shipProgress / 5) * 100);

  const tbHtml = (tb?.events || []).length
    ? tb.events
        .slice(0, 6)
        .map((ev) => {
          const ts = ev.ts ? new Date(ev.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          const names = (ev.participants || []).map((p) => p.name).join(", ");
          return `<div class="idea-row" style="border-color:#5b2b6e">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
              <span style="font-weight:900;font-size:0.9rem;color:#f5d0fe">${esc(ev.icon)} ${esc(ev.title)}</span>
              <span style="font-size:0.74rem;color:#8cb0ce">${esc(ts)}</span>
            </div>
            <div style="font-size:0.78rem;color:#9ec5e6;margin-top:3px">Squad: ${esc(names)} &bull; <span style="color:#34d399;font-weight:900">+${ev.moraleBoost || 4}% morale</span></div>
            <div style="font-size:0.84rem;color:#eaf4fc;margin-top:5px;line-height:1.45">${esc(ev.takeaway)}</div>
          </div>`;
        })
        .join("")
    : `<div class="change-card"><div class="change-meta">No random team-building events yet — click <strong>🎉 TEAM BUILDING</strong> above or wait for the next spontaneous Co-Op hangout!</div></div>`;

  const ideasHtml = (r.ideaLeaderboard || [])
    .map((c) => {
      const pct = c.proposed > 0 ? c.winRate : 0;
      return `<div class="idea-row">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <div style="font-weight:900;font-size:0.92rem">${esc(c.icon)} ${esc(c.label)}</div>
          <div style="font-size:0.82rem;font-weight:900;color:#34d399">${c.proposed ? `${pct}% win` : "New"}</div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:0.78rem;color:#8cb0ce;margin-top:3px">
          <span>${c.succeeded} shipped / ${c.proposed} pitched</span>
          <span style="color:#fcd34d;font-weight:700">${formatMoney(c.bonusesPaid)} shared</span>
        </div>
        <div class="idea-bar-wrap"><div class="idea-bar-fill" style="width:${Math.max(4, pct)}%"></div></div>
      </div>`;
    })
    .join("");

  const empHtml = (r.leaderboard || [])
    .map((e) => {
      return `<div class="pay-row">
        <div style="min-width:0">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span style="font-weight:900;font-size:0.96rem;color:${esc(e.color)}">${esc(e.name)}</span>
            <span class="tier-pill">${esc(e.tier)}</span>
            <span style="font-size:0.74rem;color:#34d399;font-weight:900">😊 ${e.happiness || 90}%</span>
          </div>
          <div style="font-size:0.78rem;color:#8cb0ce;margin-top:2px">${esc(e.role)} &bull; ${e.wins} wins &bull; ${e.saves} saves</div>
          <div style="font-size:0.84rem;margin-top:4px">
            <span style="color:#9ec5e6">Equal Base ${formatCompactMoney(e.baseSalary)}</span>
            <span style="color:#34d399;font-weight:900"> + ${formatMoney(e.bonusesEarned)}</span>
            <span style="color:#fcd34d;font-weight:900"> = ${formatCompactMoney(e.totalComp)}/yr</span>
          </div>
        </div>
        <button class="gold" onclick="awardSpotBonus('${esc(e.id)}','${esc(e.name)}')" style="white-space:nowrap;padding:6px 10px" title="Give ${esc(e.name)} a $500 spot bonus">+$500</button>
      </div>`;
    })
    .join("");

  const logHtml = (r.payoutLog || []).length
    ? r.payoutLog
        .slice(0, 12)
        .map((p) => {
          const ts = p.ts ? new Date(p.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
          return `<div class="idea-row" style="padding:8px 11px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span style="font-weight:900;font-size:0.88rem;color:${esc(p.color)}">${esc(p.agentName)} <span style="color:#34d399">+${formatMoney(p.amount)}</span></span>
              <span style="font-size:0.75rem;color:#8cb0ce">${esc(ts)}</span>
            </div>
            <div style="font-size:0.82rem;color:#cfe7fa;margin-top:2px">${esc(p.reason)}</div>
            <div style="font-size:0.74rem;color:#8cb0ce;margin-top:2px">${esc(p.ideaLabel)}</div>
          </div>`;
        })
        .join("")
    : `<div class="change-card"><div class="change-meta">Equal Co-Op bonuses pay out automatically on every shipped update + a <strong>$1,000/member dividend every 5 ships</strong>!</div></div>`;

  els.changesScroll.innerHTML = `
    <div class="payroll-summary">
      <div class="stat-box">
        <div class="stat-label">Co-Op Morale</div>
        <div class="stat-val" style="color:#34d399">😊 ${r.teamHappiness || 90}%</div>
      </div>
      <div class="stat-box">
        <div class="stat-label">Bonuses Shared</div>
        <div class="stat-val">${formatMoney(r.totalBonusesPaid)}</div>
      </div>
    </div>
    <div class="idea-row" style="border-color:#0e6288;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <span style="font-weight:900;font-size:0.9rem;color:#7dd3fc">🚢 5-Ship Milestone Dividend</span>
        <span style="font-size:0.82rem;font-weight:900;color:#fcd34d">${r.totalShips || 0} ships (${r.shipsUntilMilestone || 5} to +$1k each!)</span>
      </div>
      <div class="idea-bar-wrap"><div class="idea-bar-fill" style="width:${Math.max(6, shipPct)}%"></div></div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="gold" onclick="awardSpotBonus('all','Everyone')" style="flex:1">🤝 +$500 EQUAL BONUS TO ALL</button>
        <button onclick="triggerTeamBuilding()" style="flex:1;border-color:#f472b6;color:#fbcfe8">🎉 TEAM BUILDING</button>
      </div>
    </div>
    <div class="section-hdr" style="color:#f5d0fe">🎉 SAVED TEAM BUILDING EVENTS (${tb?.totalEvents || 0})</div>
    ${tbHtml}
    <div class="section-hdr">💡 WHAT IDEAS ACTUALLY WORK</div>
    ${ideasHtml}
    <div class="section-hdr">🤝 EQUAL CO-OP WAGE ROSTER ($150k EQUAL BASE)</div>
    ${empHtml}
    <div class="section-hdr">🧾 RECENT CO-OP PAYOUTS</div>
    ${logHtml}
  `;
}

function renderChanges() {
  if (!snapshot) return;
  const changes = [...(snapshot.changes || [])].reverse();
  const applied = changes.filter((c) => c.status === "applied").length;
  const tasks = snapshot.tasks || [];
  const proposals = [...(snapshot.moonshot?.proposals || [])].reverse();
  const openTasks = tasks.filter((t) => t.status !== "done").length;

  els.changeCount.textContent = `(${applied})`;
  if (taskTabCount) taskTabCount.textContent = `(${openTasks + proposals.length})`;
  const hdrTaskEl = document.getElementById("hdrTaskCount");
  if (hdrTaskEl) hdrTaskEl.textContent = `(${openTasks})`;

  if (activeRightTab === "payroll") {
    renderPayrollPanel();
    return;
  }

  if (activeRightTab === "tasks") {
    const tasksHtml = tasks.length
      ? tasks
          .map((t) => {
            const stColor = t.status === "done" ? "#34d399" : t.status === "in_progress" ? "#38bdf8" : "#fbbf24";
            const stLabel = t.status === "done" ? "DONE" : t.status === "in_progress" ? "WORKING NOW" : "QUEUED";
            const srcBadge = t.source === "moonshot" ? "🚀 MOONSHOT" : t.source === "sean" ? "💬 SEAN" : "🛠 AUTO";
            return `<div class="change-card">
              <div class="change-head">
                <div>
                  <div class="change-title">${esc(t.title)}</div>
                  <div class="change-meta">
                    <span style="color:${stColor};font-weight:900">${stLabel}</span>
                    &bull; ${srcBadge}
                    &bull; <code>${esc(t.file)}</code>
                    ${t.commitHash ? `&bull; <code>${esc(t.commitHash)}</code>` : ""}
                  </div>
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap">
                  ${t.docUrl ? `<a class="btn" href="${esc(t.docUrl)}" target="_blank" style="padding:4px 8px;font-size:0.76rem;border-color:#c084fc;color:#f5d0fe">📄 DOC</a>` : ""}
                  ${t.status !== "done" ? `<button onclick="taskAction('${esc(t.id)}','prioritize')" style="padding:4px 8px;font-size:0.76rem">▶ NEXT</button>` : ""}
                  <button class="danger" onclick="taskAction('${esc(t.id)}','delete')" style="padding:4px 8px;font-size:0.76rem">✕</button>
                </div>
              </div>
              ${t.notes ? `<div style="font-size:0.88rem;color:#b8d7f0;margin-top:5px;line-height:1.45">${esc(t.notes)}</div>` : ""}
            </div>`;
          })
          .join("")
      : `<div class="change-card"><div class="change-meta">No active coder tasks queued yet — approved Moonshot proposals automatically appear here with their linked docs.</div></div>`;

    const propsHtml = proposals.length
      ? proposals
          .map((p) => {
            const c = p.status === "approved" ? "#34d399" : "#fbbf24";
            return `<div class="change-card" style="border-color:#3b2663">
              <div class="change-head">
                <div>
                  <div class="change-title">🚀 #${p.number}: ${esc(p.title)}</div>
                  <div class="change-meta">
                    <span style="color:${c};font-weight:900">${esc(String(p.status || "pending").toUpperCase())}</span>
                    &bull; Consensus: Nova ✓ Orion ✓ Lyra ✓
                  </div>
                </div>
                ${p.docUrl ? `<a class="btn" href="${esc(p.docUrl)}" target="_blank" style="padding:4px 8px;font-size:0.76rem;border-color:#c084fc;color:#f5d0fe">📄 PROPOSAL</a>` : ""}
              </div>
            </div>`;
          })
          .join("")
      : `<div class="change-card"><div class="change-meta">Nova, Orion &amp; Lyra are debating Moonshot proposals in #MOONSHOT-LAB...</div></div>`;

    els.changesScroll.innerHTML =
      `<div class="section-hdr" style="margin-top:0">CODER SQUAD TASK QUEUE</div>` +
      tasksHtml +
      `<div class="section-hdr" style="color:#e879f9">MOONSHOT PROPOSALS MENU</div>` +
      propsHtml;
    return;
  }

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
              <span style="color:${badgeColor};font-weight:900">${isReverted ? "REVERTED" : "SHIPPED &amp; TESTED"}</span>
              &bull; <code>${esc(c.file)}</code>
              ${c.commitHash ? `&bull; <code>${esc(c.commitHash)}</code>` : ""}
              ${c.flattenedCount > 1 ? `&bull; Flattened ${c.flattenedCount}x` : ""}
              ${c.githubOk ? "&bull; GitHub ✓" : ""}
              ${c.seagateOk ? "&bull; Seagate ✓" : ""}
            </div>
          </div>
          ${isReverted || !c.commitHash ? "" : `<button class="danger" onclick="revertChange('${esc(c.id)}')">⟲ REVERT</button>`}
        </div>
        <div style="font-size:0.9rem;color:#cde4f7;margin-bottom:8px;line-height:1.5">${esc(c.summary)}</div>
        <pre class="diff">${formatDiffHtml(c.diff)}</pre>
      </div>`;
    })
    .join("");
}

window.runUiStudioNow = async () => {
  try {
    await api("/api/ui-studio/run", "POST", {});
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

window.runDebugScanNow = async () => {
  try {
    await api("/api/debug/scan", "POST", {});
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

window.runCeoBriefNow = async () => {
  try {
    await api("/api/press/brief", "POST", {});
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

window.runQaAuditNow = async () => {
  try {
    await api("/api/qa/run", "POST", {});
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

window.triggerTeamBuilding = async () => {
  if (btnTeamBuilding) {
    btnTeamBuilding.disabled = true;
    btnTeamBuilding.textContent = "🎉 HANGING OUT...";
  }
  try {
    await api("/api/agents/team-building/run", "POST", {});
    setRightTab("payroll");
    await loadState();
  } catch (err) {
    alert(err.message);
  } finally {
    if (btnTeamBuilding) {
      btnTeamBuilding.disabled = false;
      btnTeamBuilding.textContent = "🎉 TEAM BUILDING";
    }
  }
};
btnTeamBuilding?.addEventListener("click", () => window.triggerTeamBuilding());

window.awardSpotBonus = async (agentId, agentName) => {
  try {
    await api("/api/agents/rewards/bonus", "POST", {
      agentId,
      amount: 500,
      reason: `Sean Spot Bonus for ${agentName}`,
    });
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

window.taskAction = async (taskId, action) => {
  try {
    await api("/api/agents/tasks/action", "POST", { taskId, action });
    await loadState();
  } catch (err) {
    alert(err.message);
  }
};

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
      } else if (msg.event === "qa_message" && snapshot) {
        if (!snapshot.qa) snapshot.qa = { messages: [] };
        const list = snapshot.qa.messages || [];
        if (!list.some((x) => x.id === msg.payload.id)) {
          snapshot.qa.messages = [...list, msg.payload].slice(-120);
          renderMessages();
        }
      } else if (msg.event === "qa_status" && snapshot) {
        snapshot.qa = msg.payload;
        renderMessages();
      } else if (msg.event === "debug_message" && snapshot) {
        if (!snapshot.debug) snapshot.debug = { messages: [] };
        const list = snapshot.debug.messages || [];
        if (!list.some((x) => x.id === msg.payload.id)) {
          snapshot.debug.messages = [...list, msg.payload].slice(-120);
          renderMessages();
        }
      } else if (msg.event === "debug_status" && snapshot) {
        snapshot.debug = msg.payload;
        renderMessages();
      } else if (msg.event === "ui_studio_message" && snapshot) {
        if (!snapshot.uiStudio) snapshot.uiStudio = { messages: [] };
        const list = snapshot.uiStudio.messages || [];
        if (!list.some((x) => x.id === msg.payload.id)) {
          snapshot.uiStudio.messages = [...list, msg.payload].slice(-120);
          renderMessages();
        }
      } else if (msg.event === "ui_studio_status" && snapshot) {
        snapshot.uiStudio = msg.payload;
        renderMessages();
      } else if (msg.event === "press_message" && snapshot) {
        if (!snapshot.press) snapshot.press = { messages: [] };
        const list = snapshot.press.messages || [];
        if (!list.some((x) => x.id === msg.payload.id)) {
          snapshot.press.messages = [...list, msg.payload].slice(-100);
          renderMessages();
        }
      } else if (msg.event === "press_status" && snapshot) {
        snapshot.press = msg.payload;
        renderMessages();
      } else if (msg.event === "moonshot_phase" && snapshot) {
        if (!snapshot.moonshot) snapshot.moonshot = {};
        snapshot.moonshot.activeAgent = msg.payload.activeAgent;
        if (msg.payload.agentWork) snapshot.moonshot.agentWork = msg.payload.agentWork;
        renderAgents();
      } else if (msg.event === "dance_party") {
        // Ignored — modal permanently removed.
      } else if (msg.event === "phase" && snapshot) {
        snapshot.currentPhase = msg.payload.phase;
        snapshot.activeAgent = msg.payload.activeAgent;
        if (msg.payload.agentWork) snapshot.agentWork = msg.payload.agentWork;
        renderAgents();
      } else if (msg.event === "change" || msg.event === "status" || msg.event === "moonshot_status") {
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

  const tempId = `tmp-${Date.now()}`;
  if (snapshot && activeRoomTab !== "moonshot") {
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
    const endpoint =
      activeRoomTab === "moonshot"
        ? "/api/moonshot/chat"
        : activeRoomTab === "qa"
          ? "/api/qa/chat"
          : activeRoomTab === "debug"
            ? "/api/debug/chat"
            : activeRoomTab === "ui_studio"
              ? "/api/ui-studio/chat"
              : activeRoomTab === "press"
                ? "/api/press/chat"
                : "/api/agents/chat";
    const res = await api(endpoint, "POST", { text: txt, triggerCycle: true });
    if (snapshot && res?.message) {
      if (activeRoomTab === "moonshot") {
        if (!snapshot.moonshot) snapshot.moonshot = { messages: [] };
        if (!snapshot.moonshot.messages.some((m) => m.id === res.message.id)) {
          snapshot.moonshot.messages.push(res.message);
        }
      } else if (activeRoomTab === "qa") {
        if (!snapshot.qa) snapshot.qa = { messages: [] };
        if (!snapshot.qa.messages.some((m) => m.id === res.message.id)) {
          snapshot.qa.messages.push(res.message);
        }
      } else if (activeRoomTab === "debug") {
        if (!snapshot.debug) snapshot.debug = { messages: [] };
        if (!snapshot.debug.messages.some((m) => m.id === res.message.id)) {
          snapshot.debug.messages.push(res.message);
        }
      } else if (activeRoomTab === "ui_studio") {
        if (!snapshot.uiStudio) snapshot.uiStudio = { messages: [] };
        if (!snapshot.uiStudio.messages.some((m) => m.id === res.message.id)) {
          snapshot.uiStudio.messages.push(res.message);
        }
      } else if (activeRoomTab === "press") {
        if (!snapshot.press) snapshot.press = { messages: [] };
        if (!snapshot.press.messages.some((m) => m.id === res.message.id)) {
          snapshot.press.messages.push(res.message);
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
