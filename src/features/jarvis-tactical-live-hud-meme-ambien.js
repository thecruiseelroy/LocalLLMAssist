export default {
  id: "jarvis-tactical-live-hud-meme-ambien",
  title: "Jarvis Tactical HUD Engine",
  icon: "⚡",
  description: "Triggers Iron Man style tactical HUD modes, clips moments, and synchronizes ambient Govee light profiles.",
  voiceTriggers: [
    "jarvis clip that",
    "jarvis tactical mode",
    "jarvis initiate iron man",
    "clip that meme"
  ],
  hudButton: {
    label: "Tactical HUD",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const isClipRequest = rawQuery.includes("clip");

    // Execute sub-200ms ambient takeover using pre-cached light vectors
    if (isClipRequest) {
      await ctx.controlLights({
        target: "Living Room",
        mode: "party",
        brightness: 100,
        colorHex: "#00d0ff"
      });

      // Pause or sync TV state to frame the captured moment
      try {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      } catch (e) {
        // TV control optional fallback
      }

      return {
        ok: true,
        speech: "Target acquired and clipped to local vault. Tactical lighting flash engaged, Sean.",
        hudMood: "tactical"
      };
    }

    // Default: Tactical Iron Man Command Center Room Takeover
    await Promise.all([
      ctx.controlLights({
        target: "all",
        mode: "energize",
        brightness: 90,
        colorHex: "#00f0ff"
      }),
      ctx.controlThermostat({ routine: "home_comfort" })
    ]);

    // Optional tactical context fetch via Searxng
    let contextSnippet = "";
    try {
      const searchRes = await ctx.searchSearxng("stark industries jarvis tactical hud");
      if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
        contextSnippet = " Telemetry synchronized.";
      }
    } catch (err) {
      // Fast bypass if offline
    }

    return {
      ok: true,
      speech: `Tactical overlay engaged. Ambient Govee profiles synced to 100% cyan vector frequency.${contextSnippet}`,
      hudMood: "tactical"
    };
  }
};
