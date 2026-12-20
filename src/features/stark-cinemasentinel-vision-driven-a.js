export default {
  id: "stark-cinemasentinel-vision-driven-a",
  title: "Stark CinemaSentinel",
  icon: "🎬",
  description: "Triggers ambient Govee movie lighting, Nest cinema temperature, and launches TV apps automatically when Sean sits down.",
  voiceTriggers: [
    "activate cinema sentinel",
    "stark movie mode",
    "cinema autopilot",
    "start movie night"
  ],
  hudButton: { label: "Cinema Sentinel", icon: "🎬", color: "#7928CA" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();

    // 1. Determine target app (default to netflix or extract from voice query)
    let appToLaunch = "netflix";
    if (rawQuery.includes("prime") || rawQuery.includes("amazon")) {
      appToLaunch = "prime";
    } else if (rawQuery.includes("youtube")) {
      appToLaunch = "youtube";
    }

    // 2. Fire immediate hardware control actions in parallel for low latency
    const lightPromise = ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 15,
      colorHex: "#1a0033"
    });

    const tempPromise = ctx.controlThermostat({
      routine: "movie_night"
    });

    const tvPromise = ctx.tvService ? ctx.tvService.launchApp(appToLaunch) : Promise.resolve();

    // 3. Optional contextual web search to fetch latest trending movie for voice readout
    let movieRecommendation = "";
    try {
      const searchRes = await ctx.searchSearxng("popular new movie releases 2026");
      if (searchRes && searchRes.snippets && searchRes.snippets.length > 0) {
        movieRecommendation = searchRes.snippets[0].substring(0, 80) + "...";
      }
    } catch (e) {
      // Fallback gracefully if SearXNG is offline
    }

    // Await low-latency physical executions
    await Promise.all([lightPromise, tempPromise, tvPromise]);

    const appTitle = appToLaunch.charAt(0).toUpperCase() + appToLaunch.slice(1);
    const speechText = movieRecommendation
      ? `Cinema Sentinel engaged. Living room dimmed to cinema magenta, climate set for comfort, and ${appTitle} launched. Trending tonight: ${movieRecommendation}`
      : `Cinema Sentinel engaged. Living Room lights dimmed, Nest set to movie comfort, and ${appTitle} launched. Enjoy the show, Sean.`;

    return {
      ok: true,
      speech: speechText,
      hudMood: "cinema"
    };
  }
};
