export default {
  id: "arc-chronicle-proactive-personal-mem",
  title: "Arc Chronicle Director",
  icon: "📜",
  description: "Proactively orchestrates lights, climate, and TV based on memory-graph routine cues and context.",
  voiceTriggers: [
    "run proactive routine",
    "trigger memory chronicle",
    "adapt my space",
    "run my habit routine"
  ],
  hudButton: { label: "Arc Chronicle", icon: "📜", color: "#00d0ff" },

  async execute(ctx) {
    const now = new Date();
    const currentHour = now.getHours();
    const storeData = (typeof ctx.store?.get === "function" ? ctx.store.get() : {}) || {};
    const lowerQuery = (ctx.query || "").toLowerCase();

    // Contextual Routine Discovery Matrix based on Memory Graph Context & Time
    let routineKey = "focus";
    let lightMode = "focus";
    let lightColor = "#00d0ff";
    let thermostatMode = "home_comfort";
    let tvApp = null;
    let summaryText = "";
    let hudMood = "tactical";

    if (lowerQuery.includes("relax") || lowerQuery.includes("night") || currentHour >= 21 || currentHour < 5) {
      routineKey = "evening_winddown";
      lightMode = "relax";
      lightColor = "#ff7700";
      thermostatMode = "sleep";
      tvApp = "netflix";
      summaryText = "Executing Evening Wind-down Memory Routine: Dimmed warm lights, sleep thermostat engaged, and prepared Netflix.";
      hudMood = "chill";
    } else if (lowerQuery.includes("movie") || lowerQuery.includes("cinema")) {
      routineKey = "cinema_focus";
      lightMode = "movie";
      lightColor = "#110033";
      thermostatMode = "movie_night";
      tvApp = "prime";
      summaryText = "Activating Cinema Focus Memory Routine: Theater lighting engaged, climate optimized, launching Prime Video.";
      hudMood = "cinema";
    } else if (lowerQuery.includes("morning") || (currentHour >= 5 && currentHour < 10)) {
      routineKey = "morning_energize";
      lightMode = "energize";
      lightColor = "#ffea00";
      thermostatMode = "morning_warmup";
      summaryText = "Initiating Morning Energize Routine: Crisp warm lights activated and climate pre-warmed for early start.";
      hudMood = "happy";
    } else {
      // Default: High-productivity Deep Focus block
      routineKey = "deep_work";
      lightMode = "focus";
      lightColor = "#00d0ff";
      thermostatMode = "home_comfort";
      summaryText = "Executing Deep Work Routine: Cyan focus lighting configured and home comfort thermal routine set.";
      hudMood = "tactical";
    }

    // Direct hardware orchestration
    const actions = [];
    if (typeof ctx.controlLights === "function") {
      actions.push(ctx.controlLights({ target: "all", mode: lightMode, brightness: routineKey === "evening_winddown" ? 30 : 85, colorHex: lightColor }));
    }

    if (typeof ctx.controlThermostat === "function") {
      actions.push(ctx.controlThermostat({ routine: thermostatMode }));
    }

    if (tvApp && ctx.tvService && typeof ctx.tvService.launchApp === "function") {
      actions.push(ctx.tvService.launchApp(tvApp));
    }

    await Promise.all(actions);

    return {
      ok: true,
      speech: `Chronicle routine active. ${summaryText}`,
      hudMood: hudMood
    };
  }
};
