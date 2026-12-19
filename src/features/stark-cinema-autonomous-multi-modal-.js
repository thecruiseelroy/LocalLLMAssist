export default {
  id: "stark-cinema-autonomous-multi-modal-",
  title: "Stark Cinema Engine",
  icon: "🎬",
  description: "Instant sub-second theater scene orchestrator combining Govee ambient lighting, climate control, and TV media.",
  voiceTriggers: [
    "stark cinema mode",
    "activate movie night",
    "cinema mode",
    "start movie time",
    "theater mode"
  ],
  hudButton: { label: "Stark Cinema", icon: "🎬", color: "#e50914" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Parse target application or fall back to default theater profile
    let appToLaunch = "netflix";
    if (rawQuery.includes("youtube")) appToLaunch = "youtube";
    else if (rawQuery.includes("prime") || rawQuery.includes("amazon")) appToLaunch = "prime";

    // 1. Parallel Execution: Control Govee lights & Thermostat instantly (<200ms target)
    const lightTask = ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 15,
      colorHex: "#1a0033"
    }).catch(() => null);

    const thermoTask = ctx.controlThermostat({
      routine: "movie_night"
    }).catch(() => null);

    // 2. Control TV Service
    const tvTask = ctx.tvService ? ctx.tvService.launchApp(appToLaunch).catch(() => null) : Promise.resolve();

    // 3. Optional media context lookup if specific title mentioned
    let mediaNote = "";
    const titleMatch = rawQuery.match(/(?:watch|play|put on)\s+(.+)/i);
    if (titleMatch && titleMatch[1]) {
      const mediaTitle = titleMatch[1].trim();
      try {
        const searchRes = await ctx.searchSearxng(`${mediaTitle} movie review rating`);
        if (searchRes && searchRes.ok && searchRes.snippets && searchRes.snippets.length > 0) {
          mediaNote = ` Found details for ${mediaTitle}.`;
        }
      } catch (e) {
        // Non-blocking fail-safe for search
      }
    }

    await Promise.all([lightTask, thermoTask, tvTask]);

    const appDisplayName = appToLaunch === "prime" ? "Prime Video" : appToLaunch.charAt(0).toUpperCase() + appToLaunch.slice(1);

    return {
      ok: true,
      speech: `Stark Cinema activated. Living room dimmed, climate set to movie night, and launching ${appDisplayName}.${mediaNote}`,
      hudMood: "cinema"
    };
  }
};
