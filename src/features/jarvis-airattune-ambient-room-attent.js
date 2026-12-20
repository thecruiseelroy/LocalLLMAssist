export default {
  id: "jarvis-airattune-ambient-room-attent",
  title: "AirAttune Ambient Director",
  icon: "🌐",
  description: "Seamlessly aligns ambient lighting, climate routines, and TV playback to your physical focus and room presence.",
  voiceTriggers: [
    "airattune focus mode",
    "airattune movie mode",
    "airattune pause media",
    "airattune resume media",
    "airattune leave room",
    "activate ambient director",
    "attentiveness focus"
  ],
  hudButton: {
    label: "AirAttune",
    icon: "🌐",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const query = (ctx.query || "").toLowerCase();
    const currentState = ctx.store?.get?.() || {};

    let targetMode = "focus";
    let targetThermostat = "home_comfort";
    let mediaAction = null;
    let hudMood = "tactical";
    let speechMessage = "";

    if (query.includes("movie") || query.includes("cinema") || query.includes("relax")) {
      targetMode = "movie";
      targetThermostat = "movie_night";
      mediaAction = "KEY_PLAY_PAUSE";
      hudMood = "cinema";
      speechMessage = "AirAttune set to Movie Director mode. Ambient lights dimmed and media primed.";
    } else if (query.includes("leave") || query.includes("away") || query.includes("pause")) {
      targetMode = "night";
      targetThermostat = "away_eco";
      mediaAction = "KEY_PLAY_PAUSE";
      hudMood = "chill";
      speechMessage = "AirAttune detected room departure. Media paused and lights set to low ambient eco.";
    } else if (query.includes("resume") || query.includes("energize") || query.includes("happy")) {
      targetMode = "energize";
      targetThermostat = "home_comfort";
      mediaAction = "KEY_PLAY_PAUSE";
      hudMood = "happy";
      speechMessage = "Welcome back, Sean. Resuming media playback and energizing room ambiance.";
    } else {
      targetMode = "focus";
      targetThermostat = "home_comfort";
      hudMood = "tactical";
      speechMessage = "AirAttune Focus Mode engaged. Adjusting Govee spectrum for deep concentration.";
    }

    // Execute lighting adjustment (Govee / Home Assistant state sync)
    if (typeof ctx.controlLights === "function") {
      await ctx.controlLights({
        target: "Living Room",
        mode: targetMode,
        brightness: targetMode === "movie" ? 20 : targetMode === "night" ? 10 : 85,
        colorHex: targetMode === "movie" ? "#ff7700" : targetMode === "focus" ? "#00d0ff" : "#ffffff"
      });
    }

    // Synchronize climate profile
    if (typeof ctx.controlThermostat === "function") {
      await ctx.controlThermostat({
        routine: targetThermostat
      });
    }

    // Send media toggle/pause signal if required
    if (mediaAction && ctx.tvService && typeof ctx.tvService.sendKey === "function") {
      await ctx.tvService.sendKey(mediaAction);
    }

    return {
      ok: true,
      speech: speechMessage,
      hudMood: hudMood
    };
  }
};
