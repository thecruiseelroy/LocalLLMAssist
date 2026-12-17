import { store } from "../store.js";

function getGoogleCreds() {
  const s = store.get().settings || {};
  return {
    webhookUrl: process.env.GOOGLE_DOC_WEBHOOK_URL || s.googleDocWebhookUrl || "",
    clientId: process.env.GOOGLE_CLIENT_ID || s.googleClientId || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || s.googleClientSecret || "",
    refreshToken: process.env.GOOGLE_REFRESH_TOKEN || s.googleRefreshToken || "",
    plansFolderId: process.env.GOOGLE_PLANS_FOLDER_ID || s.googlePlansFolderId || "",
    activeFolderId: process.env.GOOGLE_PLANS_ACTIVE_FOLDER_ID || process.env.GOOGLE_PLANS_FOLDER_ID || s.googlePlansFolderId || "",
    archiveFolderId: process.env.GOOGLE_PLANS_ARCHIVE_FOLDER_ID || "",
  };
}

async function callDocWebhook(payload) {
  const { webhookUrl, activeFolderId, archiveFolderId } = getGoogleCreds();
  if (!webhookUrl) return null;
  try {
    const resp = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, activeFolderId, archiveFolderId }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await resp.json();
    if (!resp.ok || !data?.ok) return { ok: false, error: data?.error || `Webhook HTTP ${resp.status}` };
    return data;
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function getGoogleAccessToken() {
  const { clientId, clientSecret, refreshToken } = getGoogleCreds();
  if (!clientId || !clientSecret || !refreshToken) {
    return { ok: false, error: "Google OAuth refresh token not configured on Pi" };
  }
  try {
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
    const resp = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const data = await resp.json();
    if (!resp.ok || !data.access_token) {
      return { ok: false, error: data.error_description || data.error || `HTTP ${resp.status}` };
    }
    return { ok: true, accessToken: data.access_token };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function buildMultipartDocBody(boundary, metadata, content) {
  return (
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
    `${String(content || "")}\r\n` +
    `--${boundary}--`
  );
}

export async function createGoogleDoc(title, markdownOrText, parentIdOverride = "") {
  const { activeFolderId } = getGoogleCreds();
  const folderId = parentIdOverride || activeFolderId;
  const hookRes = await callDocWebhook({ action: "create", title, content: markdownOrText, folderId });
  if (hookRes) return hookRes;

  const tok = await getGoogleAccessToken();
  if (!tok.ok) return { ok: false, error: tok.error };

  const boundary = `vega_${Date.now()}`;
  const metadata = {
    name: String(title || "AI Assistant Handoff Plan"),
    mimeType: "application/vnd.google-apps.document",
  };
  if (folderId) metadata.parents = [folderId];

  try {
    const resp = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink,parents",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok.accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: buildMultipartDocBody(boundary, metadata, markdownOrText),
        signal: AbortSignal.timeout(15000),
      }
    );
    const data = await resp.json();
    if (!resp.ok || !data.id) {
      return { ok: false, error: data.error?.message || `Drive HTTP ${resp.status}` };
    }
    return {
      ok: true,
      fileId: data.id,
      name: data.name,
      parents: data.parents || [],
      url: data.webViewLink || `https://docs.google.com/document/d/${data.id}/edit`,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function updateGoogleDoc(fileId, title, markdownOrText) {
  if (!fileId) return { ok: false, error: "Missing fileId" };
  const hookRes = await callDocWebhook({ action: "update", fileId, title, content: markdownOrText });
  if (hookRes) return hookRes;

  const tok = await getGoogleAccessToken();
  if (!tok.ok) return { ok: false, error: tok.error };

  const boundary = `vega_upd_${Date.now()}`;
  const metadata = title ? { name: String(title) } : {};

  try {
    const resp = await fetch(
      `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id,name,webViewLink`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${tok.accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body: buildMultipartDocBody(boundary, metadata, markdownOrText),
        signal: AbortSignal.timeout(15000),
      }
    );
    const data = await resp.json();
    if (!resp.ok || !data.id) {
      return { ok: false, error: data.error?.message || `Drive PATCH HTTP ${resp.status}` };
    }
    return {
      ok: true,
      fileId: data.id,
      name: data.name,
      url: data.webViewLink || `https://docs.google.com/document/d/${data.id}/edit`,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function archiveGoogleDoc(fileId, newTitle = "") {
  if (!fileId) return { ok: false, error: "Missing fileId" };
  const hookRes = await callDocWebhook({ action: "archive", fileId, title: newTitle });
  if (hookRes) return hookRes;

  const tok = await getGoogleAccessToken();
  if (!tok.ok) return { ok: false, error: tok.error };

  const { activeFolderId, archiveFolderId } = getGoogleCreds();
  if (!archiveFolderId) return { ok: false, error: "Archive folder ID not set" };

  const params = new URLSearchParams({
    addParents: archiveFolderId,
    fields: "id,name,parents,webViewLink",
  });
  if (activeFolderId) params.set("removeParents", activeFolderId);

  try {
    const resp = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${tok.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(newTitle ? { name: newTitle } : {}),
        signal: AbortSignal.timeout(12000),
      }
    );
    const data = await resp.json();
    if (!resp.ok || !data.id) {
      return { ok: false, error: data.error?.message || `Drive archive HTTP ${resp.status}` };
    }
    return { ok: true, fileId: data.id, name: data.name, url: data.webViewLink || "" };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
