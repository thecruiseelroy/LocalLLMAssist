export default {
  id: "stark-director-jarvis-clip-that-tact",
  title: "Jarvis Clip That",
  icon: "⚡",
  description: "Instantly bookmarks media timestamps with a tactical Stark blue light pulse and HUD telemetry.",
  voiceTriggers: [
    "jarvis clip that",
    "clip that",
    "save highlight",
    "tactical clip"
  ],
  hudButton: {
    label: "Clip That",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const timestamp = new Date().toISOString();
    const currentStore = ctx.store ? ctx.store.get() : {};
    
    // Safely retrieve or initialize stored clips list as a clean array
    const rawClips = currentStore.recentClips;
    const existingClips = Array.isArray(rawClips) ? [...rawClips] : [];

    // Trigger high-priority visual HUD cue via Govee/Room light sync
    await ctx.controlLights({
      target: "Living Room",
      mode: "focus",
      brightness: 100,
      colorHex: "#00d0ff"
    });

    // Momentarily pause media to lock precise bookmark timeframe if active
    if (ctx.tvService && typeof ctx.tvService.sendKey === "function") {
      try {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      } catch (err) {
        // Fallback gracefully if TV unit is currently unlinked or offline
      }
    }

    // Capture telemetry metadata bookmark
    const newBookmark = {
      id: `clip_${Date.now()}`,
      time: timestamp,
      triggerQuery: ctx.query || "Voice Trigger",
      status: "cached_in_ram"
    };

    existingClips.unshift(newBookmark);
    const trimmedClips = existingClips.slice(0, 10);

    // Save back to persistent session memory if store writer is available
    if (ctx.store && typeof ctx.store.set === "function") {
      ctx.store.set("recentClips", trimmedClips);
    }

    // Restore lights to comfortable ambiance after brief tactical flash
    setTimeout(async () => {
      try {
        await ctx.controlLights({
          target: "Living Room",
          mode: "movie",
          brightness: 75,
          colorHex: "#00d0ff"
        });
      } catch (e) {
        // Safe execution guarantee
      }
    }, 1200);

    return {
      ok: true,
      speech: "Bookmark locked, boss. Tactical HUD updated.",
      hudMood: "tactical"
    };
  }
};
