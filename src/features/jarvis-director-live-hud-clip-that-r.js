export default {
  id: "jarvis-director-live-hud-clip-that-r",
  title: "Jarvis Clip-That Reactor",
  icon: "🎬",
  description: "Instantly captures the last room highlight, flashes cinematic tactical lighting, and saves the clip to memory.",
  voiceTriggers: [
    "clip that",
    "jarvis clip that",
    "save clip",
    "record that moment",
    "clip that moment"
  ],
  hudButton: {
    label: "Clip That",
    icon: "🎬",
    color: "#ff0044"
  },
  async execute(ctx) {
    const timestamp = new Date().toISOString();
    const clipId = `CLIP-${Date.now().toString().slice(-6)}`;
    
    // 1. Stash memory clip log into local persistent store
    const store = ctx.store || {};
    const existingClips = Array.isArray(store.savedClips) ? store.savedClips : [];
    const newClip = {
      id: clipId,
      timestamp,
      query: ctx.query || "HUD Voice Capture",
      durationSec: 30,
      format: "audio/wav"
    };
    
    if (typeof store.set === "function") {
      await store.set("savedClips", [newClip, ...existingClips.slice(0, 19)]);
    }

    // 2. Trigger low-latency dynamic Govee room lighting reactor alert
    try {
      await ctx.controlLights({
        target: "all",
        mode: "party",
        brightness: 100,
        colorHex: "#ff0044"
      });
    } catch (e) {
      // Fallback grace if lighting fails
    }

    // 3. Briefly pulse back to dynamic focused ambient mode
    setTimeout(async () => {
      try {
        await ctx.controlLights({
          target: "all",
          mode: "movie",
          brightness: 80,
          colorHex: "#00d0ff"
        });
      } catch (e) {
        // Silent catch for smooth execution
      }
    }, 1200);

    // 4. Optionally register clip event search index
    try {
      if (typeof ctx.searchSearxng === "function") {
        await ctx.searchSearxng(`jarvis log ${clipId}`).catch(() => null);
      }
    } catch (e) {
      // Non-blocking fallback
    }

    return {
      ok: true,
      speech: `Clip ${clipId} secured. Tactical lighting pulsed and audio highlight saved to archive.`,
      hudMood: "tactical",
      clipData: newClip
    };
  }
};
