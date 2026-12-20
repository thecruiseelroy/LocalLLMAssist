export default {
  id: "jarvis-cinesync-conversational-home-",
  title: "Jarvis-CineSync Cinema Autopilot",
  icon: "🎬",
  description: "Hands-free home cinema launcher that orchestrates Govee mood lighting, CEC TV control, thermostat settings, and Sci-Fi recommendations.",
  voiceTriggers: [
    "let's watch sci-fi",
    "jarvis movie night",
    "start movie mode",
    "cinema mode",
    "jarvis let's watch a movie"
  ],
  hudButton: { label: "CineSync", icon: "🎬", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Determine target app or genre from query context
    let targetApp = "netflix";
    let genreKeyword = "sci-fi";
    
    if (rawQuery.includes("youtube")) {
      targetApp = "youtube";
    } else if (rawQuery.includes("prime") || rawQuery.includes("amazon")) {
      targetApp = "prime";
    } else if (rawQuery.includes("horror") || rawQuery.includes("action") || rawQuery.includes("comedy")) {
      const match = rawQuery.match(/(horror|action|comedy)/);
      if (match) genreKeyword = match[0];
    }

    // Parallel execution for near-instant execution (<2 seconds budget)
    const lightPromise = ctx.controlLights ? ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 15,
      colorHex: "#00d0ff"
    }) : Promise.resolve();

    const thermoPromise = ctx.controlThermostat ? ctx.controlThermostat({
      routine: "movie_night"
    }) : Promise.resolve();

    const tvPromise = (ctx.tvService && ctx.tvService.launchApp) ? ctx.tvService.launchApp(targetApp) : Promise.resolve();

    // Query local SearxNG search for top trending titles if query explicitly asks
    let recSpeech = "";
    if (rawQuery.includes("recommend") || rawQuery.includes("what to watch") || rawQuery.includes("sci-fi")) {
      try {
        if (ctx.searchSearxng) {
          const searchRes = await ctx.searchSearxng(`top trending ${genreKeyword} movies 2026`);
          if (searchRes && searchRes.snippets && searchRes.snippets.length > 0) {
            const cleanSnippet = searchRes.snippets[0].replace(/<[^>]*>?/gm, '');
            const titleMatch = cleanSnippet.split('.')[0];
            if (titleMatch && titleMatch.length < 60) {
              recSpeech = ` Recommended title: ${titleMatch}.`;
            }
          }
        }
      } catch (err) {
        // Fallback gracefully without blocking flow
      }
    }

    // Await low-latency home operations
    await Promise.all([lightPromise, thermoPromise, tvPromise]);

    const appDisplayName = targetApp === "prime" ? "Amazon Prime" : targetApp.toUpperCase();
    const speechResult = `CineSync sequence activated, Sean. Living room lights dimmed to 15 percent arc blue, climate locked for movie night, and ${appDisplayName} launched.${recSpeech}`;

    return {
      ok: true,
      speech: speechResult,
      hudMood: "cinema",
      data: {
        appLaunched: targetApp,
        ambientLighting: "Movie Arc-Blue (15%)",
        thermostatRoutine: "movie_night",
        status: "Active"
      }
    };
  }
};
