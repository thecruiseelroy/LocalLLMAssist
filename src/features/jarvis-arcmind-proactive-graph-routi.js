export default {
  id: "jarvis-arcmind-proactive-graph-routi",
  title: "ArcMind Routine Engine",
  icon: "⚡",
  description: "Proactively evaluates habit graph nodes to automate lighting, thermostat, and media routines for Sean.",
  voiceTriggers: [
    "run proactive routine",
    "trigger evening flow",
    "arcmind auto routine",
    "start night transition",
    "optimise home state"
  ],
  hudButton: {
    label: "ArcMind Flow",
    icon: "⚡",
    color: "#00d0ff"
  },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentHour = new Date().getHours();
    
    // Static graph transition nodes (lightweight determinism for Pi 5)
    const habitGraph = {
      morning: {
        node: "morning_warmup",
        lightMode: "energize",
        brightness: 85,
        thermostat: "morning_warmup",
        tvApp: null,
        speech: "Good morning Sean. Ambient lights set to energize and heating boosted for your start.",
        hudMood: "happy"
      },
      work: {
        node: "focus_session",
        lightMode: "focus",
        brightness: 90,
        thermostat: "home_comfort",
        tvApp: null,
        speech: "ArcMind focus node engaged. Task lighting optimized and climate balanced.",
        hudMood: "tactical"
      },
      evening: {
        node: "evening_relax",
        lightMode: "relax",
        brightness: 45,
        thermostat: "movie_night",
        tvApp: "youtube",
        speech: "Evening transition activated. Dimming living room lights and opening YouTube.",
        hudMood: "chill"
      },
      night: {
        node: "cinema_winddown",
        lightMode: "movie",
        brightness: 20,
        thermostat: "sleep",
        tvApp: "netflix",
        speech: "Cinema wind-down initiated. Lights dimmed to movie mode, lower temp set, launch initiated.",
        hudMood: "cinema"
      }
    };

    // Determine target node based on query keywords or hour fallback
    let targetKey = "evening";
    if (rawQuery.includes("morning") || (currentHour >= 6 && currentHour < 11)) {
      targetKey = "morning";
    } else if (rawQuery.includes("focus") || rawQuery.includes("work") || (currentHour >= 11 && currentHour < 17)) {
      targetKey = "work";
    } else if (rawQuery.includes("night") || rawQuery.includes("sleep") || currentHour >= 22 || currentHour < 6) {
      targetKey = "night";
    }

    const activeNode = habitGraph[targetKey];

    // Execute environment controls in parallel for zero latency
    const actions = [
      ctx.controlLights({
        target: "Living Room",
        mode: activeNode.lightMode,
        brightness: activeNode.brightness,
        colorHex: "#00d0ff"
      }),
      ctx.controlThermostat({
        routine: activeNode.thermostat
      })
    ];

    if (activeNode.tvApp && ctx.tvService) {
      actions.push(ctx.tvService.launchApp(activeNode.tvApp));
    }

    await Promise.allSettled(actions);

    return {
      ok: true,
      speech: activeNode.speech,
      hudMood: activeNode.hudMood
    };
  }
};
