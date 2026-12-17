import { store } from "../store.js";

function getGoogleCreds() {
  const s = store.get().settings || {};
  return {
    clientId: process.env.GOOGLE_CLIENT_ID || s.googleClientId || "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || s.googleClientSecret || "",
    refreshToken: process.env.GOOGLE_REFRESH_TOKEN || s.googleRefreshToken || "",
    plansFolderId: process.env.GOOGLE_PLANS_FOLDER_ID || s.googlePlansFolderId || "",
  };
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

export async function createGoogleDoc(title, markdownOrText) {
  const tok = await getGoogleAccessToken();
  if (!tok.ok) return { ok: false, error: tok.error };

  const { plansFolderId } = getGoogleCreds();
  const boundary = `vega_${Date.now()}`;
  const metadata = {
    name: String(title || "V.E.G.A. Evolution Plan"),
    mimeType: "application/vnd.google-apps.document",
  };
  if (plansFolderId) metadata.parents = [plansFolderId];

  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: text/plain; charset=UTF-8\r\n\r\n` +
    `${String(markdownOrText || "")}\r\n` +
    `--${boundary}--`;

  try {
    const resp = await fetch(
      "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${tok.accessToken}`,
          "Content-Type": `multipart/related; boundary=${boundary}`,
        },
        body,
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
      url: data.webViewLink || `https://docs.google.com/document/d/${data.id}/edit`,
    };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}
