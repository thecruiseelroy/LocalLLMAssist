import { store } from "../store.js";

const DEFAULT_SEARXNG_URL = "http://127.0.0.1:8888";

function extractVideoId(url) {
  const m = String(url || "").match(/(?:v=|youtu\.be\/|\/shorts\/)([a-zA-Z0-9_-]{11})/);
  return m ? m[1] : "";
}

export async function searchYouTubeVideos(query, maxResults = 4) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, videos: [] };

  const apiKey = process.env.YOUTUBE_API_KEY || store.get().settings?.youtubeApiKey || "";
  if (apiKey) {
    try {
      const apiUrl =
        `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&order=relevance` +
        `&maxResults=${Math.min(maxResults, 8)}&q=${encodeURIComponent(q)}&key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(apiUrl, { signal: AbortSignal.timeout(7000) });
      if (resp.ok) {
        const data = await resp.json();
        const videos = (data.items || [])
          .filter((it) => it?.id?.videoId)
          .map((it) => ({
            videoId: it.id.videoId,
            title: it.snippet?.title || "YouTube Video",
            channel: it.snippet?.channelTitle || "YouTube",
            url: `https://www.youtube.com/watch?v=${it.id.videoId}`,
            snippet: String(it.snippet?.description || "").slice(0, 140),
            source: "youtube-api-v3",
          }));
        if (videos.length > 0) return { ok: true, query: q, videos };
      }
    } catch {}
  }

  // Zero-key local SearXNG video search fallback
  const searxBase = (store.get().settings?.searxngUrl || DEFAULT_SEARXNG_URL).replace(/\/+$/, "");
  try {
    const url = `${searxBase}/search?q=${encodeURIComponent(q)}&categories=videos&format=json&language=en-US`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (resp.ok) {
      const data = await resp.json();
      const seen = new Set();
      const videos = [];
      for (const r of data.results || []) {
        const vid = extractVideoId(r.url);
        if (!vid || seen.has(vid)) continue;
        seen.add(vid);
        videos.push({
          videoId: vid,
          title: String(r.title || "YouTube Video").replace(/\s*-\s*YouTube$/i, "").trim(),
          channel: r.author || "YouTube",
          url: `https://www.youtube.com/watch?v=${vid}`,
          snippet: String(r.content || "").slice(0, 140),
          source: "searxng-videos",
        });
        if (videos.length >= maxResults) break;
      }
      if (videos.length > 0) return { ok: true, query: q, videos };
    }
  } catch {}

  // Direct lightweight YouTube HTML search fallback
  try {
    const resp = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
      headers: { "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(7000),
    });
    if (resp.ok) {
      const html = await resp.text();
      const ids = [...new Set([...html.matchAll(/"videoId":"([a-zA-Z0-9_-]{11})"/g)].map((m) => m[1]))].slice(0, maxResults);
      const titles = [...html.matchAll(/"title":\{"runs":\[\{"text":"([^"]+)"\}\]/g)].map((m) => m[1]);
      const videos = ids.map((id, i) => ({
        videoId: id,
        title: titles[i] || `YouTube Video (${id})`,
        channel: "YouTube",
        url: `https://www.youtube.com/watch?v=${id}`,
        snippet: "",
        source: "youtube-web",
      }));
      return { ok: videos.length > 0, query: q, videos };
    }
  } catch {}

  return { ok: false, query: q, videos: [] };
}

export async function getCuratedVideosForSean() {
  const queries = [
    "bouldering climbing technique training pro tips",
    "local AI agents Qwen Raspberry Pi projects 2026",
    "Nvidia NVDA AI semiconductors tech breakdown",
  ];
  const picks = [];
  const seen = new Set();
  for (const q of queries) {
    const res = await searchYouTubeVideos(q, 2);
    for (const v of res.videos || []) {
      if (!seen.has(v.videoId)) {
        seen.add(v.videoId);
        picks.push({ ...v, topic: q });
      }
    }
  }
  return picks.slice(0, 6);
}
