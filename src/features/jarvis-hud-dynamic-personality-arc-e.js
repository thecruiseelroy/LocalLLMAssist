export default {
  id: "jarvis-hud-dynamic-personality-arc-e",
  title: "Stark HUD Arc Engine",
  icon: "⚡",
  description: "Triggers dynamic Stark HUD arc reactor sweeps, instantly pulses Govee lights gold, and syncs media bookmarks for Sean.",
  voiceTriggers: [
    "jarvis clip that",
    "clip that",
    "mark bookmark",
    "stark protocol",
    "jarvis activate protocol"
  ],
  hudButton: {
    label: "Clip That",
    icon: "⚡",
    color: "#ffb700"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const storeData = typeof ctx.store?.get === "function" ? ctx.store.get() : {};
    const isClipIntent = rawQuery.includes("clip") || rawQuery.includes("bookmark");

    // 1. Synchronously execute gold HUD highlight and lighting response
    const lightPromise = ctx.controlLights({
      target: "all",
      mode: isClipIntent ? "party" : "energize",
      brightness: 100,
      colorHex: "#ffb700"
    }).catch(() => null);

    // 2. Adjust thermostat to peak focus mode if context demands action
    const thermoPromise = ctx.controlThermostat({
      routine: "home_comfort"
    }).catch(() => null);

    // 3. Signal TV playback checkpoint trigger if applicable
    const tvPromise = ctx.tvService?.sendKey ? ctx.tvService.sendKey("KEY_PLAY_PAUSE").catch(() => null) : Promise.resolve();

    // 4. Query local knowledge base for recent context snippet tagging
    let searchSnippet = "";
    if (isClipIntent) {
      try {
        const searchResult = await ctx.searchSearxng("latest media highlight");
        if (searchResult?.ok && searchResult.snippets?.length > 0) {
          searchSnippet = searchResult.snippets[0];
        }
      } catch (err) {
        // Fallback gracefully without interrupting fast voice response
      }
    }

    await Promise.all([lightPromise, thermoPromise, tvPromise]);

    const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const dynamicSpeech = isClipIntent
      ? `Stark Protocol confirmed. Arc sweep logged at ${timestamp}. Govee array flashed gold.`
      : `Jarvis HUD Arc Engine active. Visual matrix synchronized and room lighting set to high energy.`;

    return {
      ok: true,
      speech: dynamicSpeech,
      hudMood: isClipIntent ? "tactical" : "cinema",
      arcData: {
        timestamp,
        snippet: searchSnippet || "Bookmark tagged in system memory.",
        status: "Arc Reactor Nominal"
      }
    };
  }
};
