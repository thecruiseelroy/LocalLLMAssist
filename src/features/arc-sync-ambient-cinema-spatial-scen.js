export default {
  id: "arc-sync-ambient-cinema-spatial-scen",
  title: "Arc-Sync Ambient Cinema",
  icon: "🎬",
  description: "Triggers immersive cinema light synchronization, optimizes climate, and manages media controls for movie night.",
  voiceTriggers: [
    "start movie night",
    "activate cinema mode",
    "arc sync cinema",
    "movie mode"
  ],
  hudButton: {
    label: "Cinema Arc",
    icon: "🎬",
    color: "#7b2cbf"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Determine action intent: pause vs play/start vs quiet adjustments
    const isPauseQuery = rawQuery.includes("pause") || rawQuery.includes("stop");
    const isPrimeQuery = rawQuery.includes("prime");
    const isYoutubeQuery = rawQuery.includes("youtube");

    if (isPauseQuery) {
      if (ctx.tvService?.sendKey) {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      }
      
      // Elevate lights for intermission break
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 35,
        colorHex: "#ffb703"
      });

      return {
        ok: true,
        speech: "Intermission mode engaged. Lights elevated to soft warm ambient.",
        hudMood: "chill"
      };
    }

    // Default: Full Cinema Sync Sequence
    // 1. Set Thermostat to cozy movie night setting
    if (ctx.controlThermostat) {
      await ctx.controlThermostat({ routine: "movie_night" });
    }

    // 2. Launch App if explicitly requested
    let launchedApp = "netflix";
    if (isPrimeQuery) launchedApp = "prime";
    if (isYoutubeQuery) launchedApp = "youtube";

    if (ctx.tvService?.launchApp) {
      await ctx.tvService.launchApp(launchedApp);
    }

    // 3. Dynamic ambient lighting arc setup
    await ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 12,
      colorHex: "#3a0ca3"
    });

    const currentThermostat = ctx.store?.get("thermostat") || {};
    const tempText = currentThermostat.targetTemp ? ` at ${currentThermostat.targetTemp} degrees` : "";

    return {
      ok: true,
      speech: `Arc Sync initialized. Living room dimmed for cinema, thermostat updated${tempText}, and ${launchedApp.toUpperCase()} is ready. Sit back and enjoy.`,
      hudMood: "cinema"
    };
  }
};
