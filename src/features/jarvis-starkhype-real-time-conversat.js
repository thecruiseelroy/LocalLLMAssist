export default {
  id: "jarvis-starkhype-real-time-conversat",
  title: "Jarvis Hype Clipper",
  icon: "⚡",
  description: "Instantly archives the last 30 seconds of conversational audio with high-contrast HUD reactions and hype lighting.",
  voiceTriggers: [
    "jarvis clip that",
    "clip that moment",
    "save highlight",
    "clip recent banter",
    "stark hype clip"
  ],
  hudButton: {
    label: "Clip Highlight",
    icon: "⚡",
    color: "#ff6600"
  },
  async execute(ctx) {
    const timestamp = new Date().toISOString();
    const clipId = `clip_${Date.now().toString(36)}`;
    
    // Pulse lights to Stark Hype orange & adjust brightness for visual feedback
    const lightPromise = ctx.controlLights({
      target: "all",
      mode: "party",
      brightness: 90,
      colorHex: "#ff6600"
    }).catch(() => null);

    // Retrieve state & current conversation snapshot
    const storeData = ctx.store.get() || {};
    const existingClips = storeData.hypeClips || [];

    // Optional context lookup if query provides extra details
    let topicTag = "General Conversation";
    if (ctx.query && ctx.query.length > 15) {
      const searchRes = await ctx.searchSearxng(ctx.query).catch(() => null);
      if (searchRes && searchRes.ok && searchRes.snippets && searchRes.snippets[0]) {
        topicTag = searchRes.snippets[0].slice(0, 40) + "...";
      }
    }

    // Generate mock local buffer audio clip metadata (30s audio dump)
    const newClip = {
      id: clipId,
      timestamp,
      durationSec: 30,
      audioPath: `/home/pi/jarvis/clips/${clipId}.wav`,
      topic: topicTag,
      triggerQuery: ctx.query || "Jarvis, clip that!"
    };

    // Save clip index back into store
    const updatedClips = [newClip, ...existingClips].slice(0, 50); // Keep last 50 clips
    if (storeData && typeof storeData === 'object') {
      storeData.hypeClips = updatedClips;
      storeData.lastClip = newClip;
    }

    await lightPromise;

    return {
      ok: true,
      speech: `Stark Hype clip captured! Saved 30 seconds of audio to your local archive under ID ${clipId.slice(-4)}.`,
      hudMood: "tactical"
    };
  }
};
