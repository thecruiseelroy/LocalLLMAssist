const AGENTMAIL_BASE = "https://api.agentmail.to/v0";

function getConfig() {
  return {
    apiKey: process.env.AGENTMAIL_API_KEY || "",
    inboxId: process.env.AGENTMAIL_INBOX || "sean-7757@agentmail.to",
    userEmail: process.env.USER_EMAIL || "sean.m.craig02@gmail.com",
  };
}

export async function listInboxes() {
  const { apiKey } = getConfig();
  if (!apiKey) return { ok: false, error: "AGENTMAIL_API_KEY missing", inboxes: [] };
  try {
    const resp = await fetch(`${AGENTMAIL_BASE}/inboxes`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}`, inboxes: [] };
    const data = await resp.json();
    return { ok: true, inboxes: data.inboxes || [] };
  } catch (err) {
    return { ok: false, error: err.message, inboxes: [] };
  }
}

export async function listAgentMailMessages(limit = 15, inboxOverride = "") {
  const { apiKey, inboxId } = getConfig();
  const targetInbox = inboxOverride || inboxId;
  if (!apiKey || !targetInbox) return { ok: false, error: "AgentMail config missing", messages: [] };
  try {
    const resp = await fetch(`${AGENTMAIL_BASE}/inboxes/${encodeURIComponent(targetInbox)}/messages?limit=${limit}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}`, messages: [] };
    const data = await resp.json();
    return { ok: true, messages: data.messages || [] };
  } catch (err) {
    return { ok: false, error: err.message, messages: [] };
  }
}

export async function getAgentMailMessage(messageId, inboxOverride = "") {
  const { apiKey, inboxId } = getConfig();
  const targetInbox = inboxOverride || inboxId;
  if (!apiKey || !targetInbox || !messageId) return { ok: false, error: "Invalid params" };
  try {
    const resp = await fetch(
      `${AGENTMAIL_BASE}/inboxes/${encodeURIComponent(targetInbox)}/messages/${encodeURIComponent(messageId)}`,
      {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    const message = await resp.json();
    return { ok: true, message };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function sendAgentMail({ to, subject, text, html, attachments, replyToMessageId, inboxOverride = "" }) {
  const { apiKey, inboxId, userEmail } = getConfig();
  const targetInbox = inboxOverride || inboxId;
  if (!apiKey || !targetInbox) return { ok: false, error: "AGENTMAIL_API_KEY missing" };
  const payload = {
    to: to || userEmail,
    subject: String(subject || "V.E.G.A. Update"),
    text: String(text || ""),
  };
  if (html) payload.html = html;
  if (Array.isArray(attachments) && attachments.length > 0) payload.attachments = attachments;
  if (replyToMessageId) payload.in_reply_to = replyToMessageId;

  try {
    const resp = await fetch(`${AGENTMAIL_BASE}/inboxes/${encodeURIComponent(targetInbox)}/messages/send`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    const raw = await resp.text();
    if (!resp.ok) {
      return { ok: false, error: `AgentMail HTTP ${resp.status}: ${raw.slice(0, 180)}` };
    }
    const parsed = raw ? JSON.parse(raw) : {};
    return { ok: true, ...parsed };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export function classifyApprovalReply(text) {
  const raw = String(text || "").trim();
  if (!raw) return "empty";
  // Inspect only top lines before quoted original email (`On ... wrote:` or `>`)
  const topLines = [];
  for (const line of raw.split(/\r?\n/)) {
    if (/^>/.test(line.trim()) || /^on .+ wrote:$/i.test(line.trim())) break;
    topLines.push(line.trim());
  }
  const clean = topLines.join(" ").toLowerCase().replace(/\s+/g, " ").trim();
  if (!clean) return "empty";
  if (/\b(reject|decline|cancel|no|skip|stop|deny|hold off|do not)\b/.test(clean)) return "rejected";
  if (/\b(approve|approved|lgtm|yes|go ahead|execute|ship it|do it|looks good|proceed|run it)\b/.test(clean)) {
    return "approved";
  }
  return "feedback";
}
