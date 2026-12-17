/**
 * Ready-to-paste Google Apps Script Web App bridge + live HTML dashboard
 * so the Raspberry Pi 5 can autonomously create, refine over 30 minutes,
 * and archive Google Docs in Sean's Drive without expiring OAuth tokens.
 */

export const APPS_SCRIPT_BRIDGE = `// Google Apps Script Web App Bridge for V.E.G.A. Autonomous Planner
// 1. Open https://script.google.com -> New Project -> Paste this entire file
// 2. Deploy -> New deployment -> Type: Web app -> Execute as: Me -> Who has access: Anyone
// 3. Copy the Web App URL (https://script.google.com/macros/s/.../exec)
// 4. Paste it into V.E.G.A. -> SYSTEM -> HUB -> Google Drive Apps Script URL (or .env GOOGLE_DOC_WEBHOOK_URL)

var DEFAULT_ACTIVE_FOLDER = "1OuGujsU8qLYgtgCxl76L5_oW62fCD272";
var DEFAULT_ARCHIVE_FOLDER = "1katM7b2SWQBqUoqAo8M2IvQ7f9XWyplc";

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var action = String(req.action || "create");
    var activeId = String(req.activeFolderId || req.folderId || DEFAULT_ACTIVE_FOLDER);
    var archiveId = String(req.archiveFolderId || DEFAULT_ARCHIVE_FOLDER);

    if (action === "create") {
      var doc = DocumentApp.create(String(req.title || "V.E.G.A. Handoff Plan"));
      doc.getBody().setText(String(req.content || ""));
      doc.saveAndClose();
      if (activeId) {
        DriveApp.getFileById(doc.getId()).moveTo(DriveApp.getFolderById(activeId));
      }
      return jsonOut({ ok: true, fileId: doc.getId(), name: doc.getName(), url: doc.getUrl() });
    }

    if (action === "update") {
      var fileId = String(req.fileId || "");
      if (!fileId) return jsonOut({ ok: false, error: "Missing fileId" });
      var updDoc = DocumentApp.openById(fileId);
      if (req.title) DriveApp.getFileById(fileId).setName(String(req.title));
      updDoc.getBody().setText(String(req.content || ""));
      updDoc.saveAndClose();
      return jsonOut({ ok: true, fileId: updDoc.getId(), name: updDoc.getName(), url: updDoc.getUrl() });
    }

    if (action === "archive") {
      var arcFileId = String(req.fileId || "");
      if (!arcFileId) return jsonOut({ ok: false, error: "Missing fileId" });
      var file = DriveApp.getFileById(arcFileId);
      if (req.title) file.setName(String(req.title));
      if (archiveId) file.moveTo(DriveApp.getFolderById(archiveId));
      return jsonOut({ ok: true, fileId: file.getId(), name: file.getName(), url: file.getUrl() });
    }

    return jsonOut({ ok: false, error: "Unknown action: " + action });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
`;

function esc(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderPlanCards(items, isArchive) {
  if (!items || !items.length) {
    return `<div class="empty">${isArchive ? "No archived plans yet." : "No active plan right now."}</div>`;
  }
  return items
    .map(
      (item) => `<article class="card">
        <div class="card-head">
          <div class="card-title">${esc(item.filename || item.fileName)}</div>
          <span class="badge ${isArchive ? "done" : "active"}">${isArchive ? "ARCHIVED" : "ACTIVE"}</span>
        </div>
        <div class="meta">Updated: ${esc(item.updatedAt)}</div>
        <pre class="md">${esc(item.content)}</pre>
      </article>`
    )
    .join("\n");
}

export function renderPlansDashboardHtml({ mode, state, active, archive, webhookConfigured }) {
  const pending = state?.pendingPlan || null;
  const statusLine = pending
    ? pending.status === "brainstorming"
      ? `BRAINSTORMING Pass ${pending.brainstormPass || 1}/${pending.maxBrainstormPasses || 5} — Plan #${pending.cycleNumber}: ${pending.title}`
      : `AWAITING APPROVAL — Plan #${pending.cycleNumber}: ${pending.title}`
    : `Idle / Standby (Mode: ${mode === "nightly" ? "Night QA 5PM-9AM" : "Day 9-5 Brainstormer"})`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="refresh" content="30" />
  <title>V.E.G.A. Autonomous Plans</title>
  <style>
    :root { color-scheme: dark; }
    body { margin: 0; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; background: #070d14; color: #dbe9f4; }
    header { padding: 16px 24px; border-bottom: 1px solid #163047; display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between; background: #0b1622; }
    h1 { margin: 0; font-size: 18px; letter-spacing: 0.08em; color: #54d2ff; }
    .sub { font-size: 13px; color: #8fb3cc; margin-top: 4px; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    button, a.btn { cursor: pointer; border: 1px solid #1e4b6e; background: #102538; color: #dff3ff; padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; text-decoration: none; }
    button.primary { background: #106088; border-color: #4cc8ff; }
    button.ok { background: #0f5132; border-color: #2fb67c; }
    main { max-width: 1120px; margin: 0 auto; padding: 20px; display: grid; gap: 20px; }
    .panel { background: #0b1622; border: 1px solid #163047; border-radius: 12px; padding: 16px; }
    .panel h2 { margin: 0 0 12px; font-size: 15px; letter-spacing: 0.06em; color: #79dcff; }
    .card { background: #071019; border: 1px solid #18364f; border-radius: 10px; padding: 14px; margin-bottom: 12px; }
    .card-head { display: flex; justify-content: space-between; gap: 10px; align-items: center; }
    .card-title { font-weight: 700; color: #eef8ff; }
    .badge { font-size: 11px; padding: 3px 8px; border-radius: 999px; font-weight: 700; }
    .badge.active { background: #104966; color: #70e0ff; border: 1px solid #35b9eb; }
    .badge.done { background: #123e2a; color: #6ef0b2; border: 1px solid #2ab573; }
    .meta { font-size: 12px; color: #7fa2bb; margin: 6px 0 10px; }
    pre.md { white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, Consolas, monospace; font-size: 12.5px; line-height: 1.5; background: #04090f; padding: 12px; border-radius: 8px; border: 1px solid #102436; max-height: 460px; overflow-y: auto; margin: 0; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    input[type="url"] { flex: 1; min-width: 260px; padding: 9px 12px; border-radius: 8px; border: 1px solid #214a6b; background: #060d15; color: #eaf6ff; }
    .msg { font-size: 13px; color: #6ef0b2; margin-top: 8px; }
    .empty { font-size: 13px; color: #7a9bb3; }
  </style>
</head>
<body>
  <header>
    <div>
      <h1>V.E.G.A. AUTONOMOUS HANDOFF PLANS (PI 5 LIVE)</h1>
      <div class="sub">${esc(statusLine)} • Plans: ${Number(state?.cycleCount || 0)} • Drive Webhook: ${webhookConfigured ? "CONNECTED ✓" : "NOT LINKED YET"}</div>
    </div>
    <div class="actions">
      <a class="btn" href="/">← Hub UI</a>
      <button class="primary" id="btnNextPass">⚡ Advance Brainstorm Pass</button>
      ${pending ? '<button class="ok" id="btnApproveNow">✅ Approve &amp; Execute Plan</button>' : ""}
      <button id="btnCheckMail">📬 Check Email</button>
    </div>
  </header>
  <main>
    <section class="panel">
      <h2>GOOGLE DRIVE AUTONOMOUS SYNC (1-TIME 45s SETUP FOR PI)</h2>
      <p class="sub" style="margin-bottom:10px">Without this URL, the Pi has no permission to update Docs in Google Drive directly (it only saves locally &amp; to Seagate).<br/>
      <strong>1.</strong> Click <button type="button" id="btnCopyScript">📋 Copy Apps Script Code</button> &nbsp;
      <strong>2.</strong> Open <a href="https://script.google.com/home/projects/create" target="_blank" style="color:#70e0ff">script.google.com</a> → paste &amp; click <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Who has access: <em>Anyone</em>). &nbsp;
      <strong>3.</strong> Paste the <code>/exec</code> URL below and click Save:</p>
      <div class="row">
        <input id="hookUrl" type="url" placeholder="https://script.google.com/macros/s/.../exec" />
        <button class="primary" id="btnSaveHook">Save Drive Webhook URL</button>
      </div>
      <div class="msg" id="hookMsg"></div>
    </section>

    <section class="panel">
      <h2>01 - ACTIVE &amp; PENDING (${active.length})</h2>
      ${renderPlanCards(active, false)}
    </section>

    <section class="panel">
      <h2>02 - ARCHIVE (${archive.length})</h2>
      ${renderPlanCards(archive, true)}
    </section>
  </main>
  <script>
    const msgEl = document.getElementById("hookMsg");
    async function post(url, body) {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
      return r.json();
    }
    document.getElementById("btnNextPass")?.addEventListener("click", async () => {
      msgEl.textContent = "Running brainstorm pass on Pi...";
      const r = await post("/api/evolver/brainstorm");
      msgEl.textContent = r.ok ? "Updated ✓ Reloading..." : (r.reason || r.error || "Done");
      setTimeout(() => location.reload(), 900);
    });
    document.getElementById("btnApproveNow")?.addEventListener("click", async () => {
      msgEl.textContent = "Executing & archiving approved plan on Pi...";
      const r = await post("/api/evolver/approve");
      msgEl.textContent = r.ok ? "Executed & archived ✓" : (r.error || "Failed");
      setTimeout(() => location.reload(), 900);
    });
    document.getElementById("btnCheckMail")?.addEventListener("click", async () => {
      msgEl.textContent = "Polling AgentMail...";
      const r = await post("/api/evolver/check-mail");
      msgEl.textContent = r.ok ? "Checked mail (" + ((r.actions || []).length) + " updates)" : (r.error || "Failed");
      setTimeout(() => location.reload(), 900);
    });
    document.getElementById("btnCopyScript")?.addEventListener("click", async () => {
      try {
        const txt = await fetch("/api/google/apps-script").then((r) => r.text());
        await navigator.clipboard.writeText(txt);
        msgEl.textContent = "Copied Apps Script code ✓ Paste into script.google.com and deploy as Web app (Anyone).";
      } catch {
        window.open("/api/google/apps-script", "_blank");
      }
    });
    document.getElementById("btnSaveHook")?.addEventListener("click", async () => {
      const url = document.getElementById("hookUrl").value.trim();
      await post("/api/settings", { googleDocWebhookUrl: url });
      msgEl.textContent = "Saved Drive Webhook URL to Pi settings ✓";
      setTimeout(() => location.reload(), 700);
    });
  </script>
</body>
</html>`;
}
