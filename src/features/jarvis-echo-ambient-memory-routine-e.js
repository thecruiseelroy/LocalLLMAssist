export default {
  id: "jarvis-echo-ambient-memory-routine-e",
  title: "Jarvis Ambient Memory & Routine Engine",
  icon: "⚡",
  description: "Lightweight habit-state engine that instantly triggers ambient routines for lighting, climate, and media.",
  voiceTriggers: [
    "run ambient memory routine",
    "activate focus mode",
    "trigger movie night routine",
    "set morning comfort"
  ],
  hudButton: {
    label: "Echo Routine",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentState = (typeof ctx.store?.get === "function" ? ctx.store.get() : {}) || {};
    
    let targetRoutine = "focus";
    let lightMode = "focus";
    let lightColor = "#00d0ff";
    let lightBrightness = 85;
    let thermoRoutine = "home_comfort";
    let appToLaunch = null;
    let speechMessage = "";
    let hudMood = "tactical";

    if (rawQuery.includes("movie") || rawQuery.includes("relax")) {
      targetRoutine = "movie";
      lightMode = "movie";
      lightColor = "#ff7700";
      lightBrightness = 30;
      thermoRoutine = "movie_night";
      appToLaunch = "netflix";
      hudMood = "cinema";
      speechMessage = "Ambient memory executed: Dimmed lights for movie night, set comfortable climate, and launched Netflix.";
    } else if (rawQuery.includes("morning") || rawQuery.includes("warmup")) {
      targetRoutine = "morning";
      lightMode = "energize";
      lightColor = "#ffea00";
      lightBrightness = 90;
      thermoRoutine = "morning_warmup";
      appToLaunch = "youtube";
      hudMood = "happy";
      speechMessage = "Morning routine active: Brightened ambient lighting, warmed up the thermostat, and ready on YouTube.";
    } else {
      // Default / Focus mode
      targetRoutine = "focus";
      lightMode = "focus";
      lightColor = "#00d0ff";
      lightBrightness = 80;
      thermoRoutine = "home_comfort";
      appToLaunch = null;
      hudMood = "tactical";
      speechMessage = "Focus memory state engaged: Optimized crisp lighting and set steady home climate.";
    }

    // Execute actions in parallel for low latency (<2s target)
    const tasks = [];

    if (typeof ctx.controlLights === "function") {
      tasks.push(
        ctx.controlLights({
          target: "all",
          mode: lightMode,
          brightness: lightBrightness,
          colorHex: lightColor
        })
      );
    }

    if (typeof ctx.controlThermostat === "function") {
      tasks.push(
        ctx.controlThermostat({
          routine: thermoRoutine
        })
      );
    }

    if (appToLaunch && ctx.tvService && typeof ctx.tvService.launchApp === "function") {
      tasks.push(ctx.tvService.launchApp(appToLaunch));
    }

    await Promise.all(tasks);

    return {
      ok: true,
      speech: speechMessage,
      hudMood: hudMood,
      routineExecuted: targetRoutine,
      timestamp: Date.now()
    };
  }
};
