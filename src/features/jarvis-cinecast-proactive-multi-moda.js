export default {
  id: "jarvis-cinecast-proactive-multi-moda",
  title: "Jarvis-CineCast Autopilot",
  icon: "🎬",
  description: "Zero-touch cinema autopilot that dims Govee lights, adjusts climate, and launches media streams when presence is detected.",
  voiceTriggers: [
    "start movie night",
    "cinecast autopilot",
    "activate cinema mode",
    "movie autopilot"
  ],
  hudButton: { label: "CineCast", icon: "🎬", color: "#8a2be2" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentState = ctx.store?.get?.() || {};

    // 1. Determine requested media app or default to Prime Video for movie night
    let selectedApp = "prime";
    if (rawQuery.includes("youtube")) {
      selectedApp = "youtube";
    } else if (rawQuery.includes("netflix")) {
      selectedApp = "netflix";
    }

    // 2. Execute parallel hardware orchestrations (Lights, Thermostat, Media Stream)
    const actions = [
      ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 15,
        colorHex: "#1a0033"
      }),
      ctx.controlThermostat({
        routine: "movie_night"
      }),
      ctx.tvService ? ctx.tvService.launchApp(selectedApp) : Promise.resolve({ ok: true })
    ];

    // 3. Optional contextual web search enrichment if query specifies a specific title search
    let searchedContext = null;
    if (rawQuery.includes("search for") || rawQuery.includes("find movie")) {
      const cleanQuery = rawQuery.replace(/.*(search for|find movie)/, "").trim();
      if (cleanQuery && ctx.searchSearxng) {
        searchedContext = await ctx.searchSearxng(`${cleanQuery} movie stream`).catch(() => null);
      }
    }

    await Promise.all(actions);

    const appTitle = selectedApp.charAt(0).toUpperCase() + selectedApp.slice(1);
    const speech = searchedContext?.snippets?.[0]
      ? `CineCast activated. Ambient lights dimmed, living room set to movie night, and pulled up ${cleanQuery} on ${appTitle}.`
      : `CineCast autopilot engaged. Dimmed Govee lights to cinema mode, adjusted thermostat, and launched ${appTitle}. Enjoy your movie, Sean.`;

    return {
      ok: true,
      speech,
      hudMood: "cinema"
    };
  }
};
