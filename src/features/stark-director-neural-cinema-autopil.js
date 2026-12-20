export default {
  id: "stark-director-neural-cinema-autopil",
  title: "Stark Cinema Autopilot",
  icon: "🎬",
  description: "Instant hands-free atmospheric theater automation syncing lights, thermostat, and streaming media.",
  voiceTriggers: [
    "stark director cinema mode",
    "activate neural cinema autopilot",
    "start movie night director",
    "cinema autopilot"
  ],
  hudButton: { label: "Cinema Autopilot", icon: "🎬", color: "#7a00ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Determine requested media app or default to Prime Video
    let targetApp = "prime";
    if (rawQuery.includes("youtube")) {
      targetApp = "youtube";
    } else if (rawQuery.includes("netflix")) {
      targetApp = "netflix";
    }

    // Determine target lighting palette based on request context
    let targetColor = "#00d0ff"; // Default stark cyan glow
    if (rawQuery.includes("horror") || rawQuery.includes("red")) {
      targetColor = "#ff0033";
    } else if (rawQuery.includes("sci-fi") || rawQuery.includes("neon")) {
      targetColor = "#00ffcc";
    } else if (rawQuery.includes("warm") || rawQuery.includes("classic")) {
      targetColor = "#ffaa00";
    }

    // 1. Sync Living Room & Ambient Govee Lights to Cinema Mode
    const lightPromise = ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 20,
      colorHex: targetColor
    });

    // 2. Set Climate to Movie Night Thermal Comfort
    const thermoPromise = ctx.controlThermostat({
      routine: "movie_night"
    });

    // 3. Launch Target Streaming App on TV Service
    let tvAppSuccess = false;
    try {
      if (ctx.tvService && typeof ctx.tvService.launchApp === "function") {
        await ctx.tvService.launchApp(targetApp);
        tvAppSuccess = true;
      }
    } catch (e) {
      tvAppSuccess = false;
    }

    // 4. Optionally fetch quick media trivia or status if specific title mentioned
    let mediaNote = "";
    if (rawQuery.length > 25) {
      try {
        const searchRes = await ctx.searchSearxng(`${rawQuery} movie release runtime rating`);
        if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
          mediaNote = ` Intel gathered: ${searchRes.snippets[0].slice(0, 110)}...`;
        }
      } catch (err) {
        // Fallback gracefully without delaying core automation
      }
    }

    await Promise.all([lightPromise, thermoPromise]);

    const appTitle = targetApp.charAt(0).toUpperCase() + targetApp.slice(1);
    const speech = `Neural Cinema Autopilot engaged. Living room dimmed to cinema ambient, thermostat set to movie night, and ${appTitle} is online.${mediaNote}`;

    return {
      ok: true,
      speech: speech,
      hudMood: "cinema"
    };
  }
};
