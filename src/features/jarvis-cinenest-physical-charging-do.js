export default {
  id: "jarvis-cinenest-physical-charging-do",
  title: "CineNest Dock Director",
  icon: "🎬",
  description: "Transforms the living room into a cinema sanctuary zero-clicks after docking Sean's device.",
  voiceTriggers: [
    "dock phone movie mode",
    "activate cinenest",
    "start movie dock sanctuary",
    "cinema dock mode"
  ],
  hudButton: { label: "CineNest", icon: "🎬", color: "#8a2be2" },
  async execute(ctx) {
    const query = (ctx.query || "").toLowerCase();
    const store = ctx.store.get() || {};
    const tvState = store.tv || {};

    // Check if phone was un-docked or toggle play pause requested
    const isPauseToggle = query.includes("pause") || query.includes("play");
    const isExit = query.includes("undock") || query.includes("stop") || query.includes("exit");

    if (isExit) {
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 75,
        colorHex: "#ffb74d"
      });
      await ctx.controlThermostat({ routine: "home_comfort" });

      return {
        ok: true,
        speech: "CineNest deactivated. Living room returned to comfortable ambient lighting.",
        hudMood: "chill"
      };
    }

    if (isPauseToggle && tvState.app === "prime") {
      const isCurrentlyPlaying = tvState.playback === "playing";
      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");

      if (isCurrentlyPlaying) {
        // Paused: Raise light bars for quick intermission orientation
        await ctx.controlLights({
          target: "Living Room",
          mode: "relax",
          brightness: 35,
          colorHex: "#ff8c00"
        });
        return {
          ok: true,
          speech: "Intermission mode engaged. Lights elevated slightly.",
          hudMood: "chill"
        };
      } else {
        // Resumed: Dim back down to dark movie mode
        await ctx.controlLights({
          target: "Living Room",
          mode: "movie",
          brightness: 10,
          colorHex: "#1a0033"
        });
        return {
          ok: true,
          speech: "Resuming feature film. Dimming lights.",
          hudMood: "cinema"
        };
      }
    }

    // Default physical dock sequence
    await ctx.controlThermostat({ routine: "movie_night" });
    
    await ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 12,
      colorHex: "#10002b"
    });

    await ctx.tvService.launchApp("prime");

    return {
      ok: true,
      speech: "Device docked. Prime Video launched, thermostat set for movie night, and living room dimmed to cinema mode.",
      hudMood: "cinema"
    };
  }
};
