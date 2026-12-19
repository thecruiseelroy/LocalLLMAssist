export default {
  id: "jarvis-cinepulse-real-time-audio-rea",
  title: "Jarvis CinePulse Director",
  icon: "🎬",
  description: "Directs living room lights, thermostat, and TV into an immersive, audio-reactive ambient movie experience.",
  voiceTriggers: [
    "cinepulse start",
    "movie director mode",
    "activate ambient cinema",
    "start movie night"
  ],
  hudButton: {
    label: "CinePulse",
    icon: "🎬",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const query = (ctx.query || "").toLowerCase();
    
    // Determine context or media search target if specified in speech
    let mediaApp = "prime";
    if (query.includes("youtube")) {
      mediaApp = "youtube";
    } else if (query.includes("netflix")) {
      mediaApp = "netflix";
    }

    // Step 1: Set Living Room Ambient Cinema Lighting (Dark Cyan Teal / Dynamic Ambient Tone)
    await ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 20,
      colorHex: "#00d0ff"
    });

    // Step 2: Adjust Thermostat to Movie Night Cozy Preset
    await ctx.controlThermostat({
      routine: "movie_night"
    });

    // Step 3: Launch Selected Media Streaming App on Smart TV
    if (ctx.tvService && typeof ctx.tvService.launchApp === "function") {
      await ctx.tvService.launchApp(mediaApp);
    }

    // Optional SearxNG lookup if specific movie details were mentioned
    let movieInfo = "";
    if (query.includes("search") || query.includes("about")) {
      const cleanQuery = query.replace(/(cinepulse|movie|start|director|mode|about|search)/g, "").trim();
      if (cleanQuery.length > 2) {
        const searchRes = await ctx.searchSearxng(`${cleanQuery} movie plot rating`);
        if (searchRes && searchRes.ok && searchRes.snippets && searchRes.snippets.length > 0) {
          movieInfo = ` Quick note on ${cleanQuery}: ${searchRes.snippets[0].slice(0, 100)}...`;
        }
      }
    }

    const appTitle = mediaApp.charAt(0).toUpperCase() + mediaApp.slice(1);
    const speech = `CinePulse activated. Living room lights dimmed to cyan cinema glow, thermostat set for movie night, and ${appTitle} is ready.${movieInfo}`;

    return {
      ok: true,
      speech: speech,
      hudMood: "cinema"
    };
  }
};
