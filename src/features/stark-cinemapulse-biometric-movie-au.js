export default {
  id: "stark-cinemapulse-biometric-movie-au",
  title: "Stark CinemaPulse",
  icon: "🍿",
  description: "Triggers dynamic movie night presets, syncing TV apps, Govee dynamic lighting, and climate comfort.",
  voiceTriggers: [
    "cinema pulse",
    "biometric movie autopilot",
    "start movie night",
    "activate cinema mode",
    "stark cinema pulse"
  ],
  hudButton: {
    label: "Cinema Pulse",
    icon: "🎬",
    color: "#9d4edd"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Determine target media app based on input or default to Prime Video
    let app = "prime";
    if (rawQuery.includes("netflix")) app = "netflix";
    else if (rawQuery.includes("youtube")) app = "youtube";

    // 1. Launch requested media app on TV
    if (ctx.tvService && typeof ctx.tvService.launchApp === "function") {
      await ctx.tvService.launchApp(app);
    }

    // 2. Morph Govee lighting to warm, dimmed low-contrast movie mode
    if (typeof ctx.controlLights === "function") {
      await ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 12,
        colorHex: "#ffaa33"
      });
    }

    // 3. Set thermostat to movie night comfort climate
    if (typeof ctx.controlThermostat === "function") {
      await ctx.controlThermostat({
        routine: "movie_night"
      });
    }

    const appTitle = app.charAt(0).toUpperCase() + app.slice(1);
    
    return {
      ok: true,
      speech: `Stark CinemaPulse engaged. Launched ${appTitle}, dimmed living room lights to twelve percent movie glow, and set climate to movie comfort.`,
      hudMood: "cinema"
    };
  }
};
