export default {
  id: "moonshot-mxvwcfgo",
  title: "AirAttune Fatigue Neutralizer",
  icon: "🍃",
  description: "Lightweight ambient fatigue neutralizer that adjusts lighting, thermostat, and audio streams instantly.",
  voiceTriggers: [
    "air attune",
    "attune room",
    "fatigue mode",
    "trigger posture check",
    "ambient fatigue override"
  ],
  hudButton: {
    label: "AirAttune",
    icon: "🍃",
    color: "#10b981"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Check current state from store
    const storeData = ctx.store?.get?.() || {};
    const currentThermostat = storeData.thermostat || {};
    
    // Determine target ambiance based on user intent or default to relaxation mode
    const isNightMode = rawQuery.includes("night") || rawQuery.includes("sleep");
    
    // 1. Adjust smart lighting via Govee/Home integration
    await ctx.controlLights({
      target: "Living Room",
      mode: isNightMode ? "night" : "relax",
      brightness: isNightMode ? 15 : 40,
      colorHex: isNightMode ? "#ff6b00" : "#10b981"
    });

    // 2. Adjust thermostat to optimal home comfort / sleep routine
    await ctx.controlThermostat({
      routine: isNightMode ? "sleep" : "home_comfort"
    });

    // 3. Search ambient sound / relaxation streams via Searxng for context awareness
    let streamTopic = "calming ambient rain sounds";
    try {
      const searchRes = await ctx.searchSearxng("relaxing ambient soundscapes white noise");
      if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
        streamTopic = searchRes.snippets[0].slice(0, 60);
      }
    } catch (err) {
      // Graceful fallback if search is offline
    }

    // 4. Launch YouTube relaxation ambient media on smart TV
    try {
      await ctx.tvService.launchApp("youtube");
    } catch (err) {
      // Fallback key press if app launching is deferred
      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
    }

    const speechText = isNightMode
      ? "AirAttune activated night mode. Thermostat lowered, lights dimmed to amber, and YouTube ready."
      : "AirAttune engaged. Adjusted Living Room lights to soothing emerald, optimized thermostat, and cued ambient streams.";

    return {
      ok: true,
      speech: speechText,
      hudMood: isNightMode ? "chill" : "happy",
      meta: {
        mode: isNightMode ? "sleep" : "relax",
        streamSnippet: streamTopic,
        thermostatRoutine: isNightMode ? "sleep" : "home_comfort"
      }
    };
  }
};
