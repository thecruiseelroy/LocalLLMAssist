export default {
  id: "jarvis-echograph-proactive-memory-dr",
  title: "EchoGraph Conductor",
  icon: "⚡",
  description: "Proactively triggers memory-driven light, thermostat, and TV routines tuned for off-grid Pi 5 performance.",
  voiceTriggers: [
    "run my memory routine",
    "trigger ambient conductor",
    "echograph auto routine",
    "adapt my environment",
    "execute routine conductor"
  ],
  hudButton: {
    label: "EchoGraph",
    icon: "⚡",
    color: "#00d0ff"
  },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentHour = new Date().getHours();
    const storeState = (typeof ctx.store?.get === "function" ? ctx.store.get() : {}) || {};
    
    // Flat JSON Memory Node Cache (Optimized for Pi 5 low RAM/zero-latency overhead)
    const memoryNodes = {
      morning: {
        id: "routine_morning",
        lightMode: "energize",
        lightTarget: "Living Room",
        thermostat: "morning_warmup",
        tvApp: "youtube",
        hudMood: "happy",
        speech: "Good morning Sean. Ambient lights set to energize, thermostat warming up, and YouTube ready."
      },
      focus: {
        id: "routine_focus",
        lightMode: "focus",
        lightTarget: "all",
        thermostat: "home_comfort",
        tvApp: null,
        hudMood: "tactical",
        speech: "Focus memory node activated. Govee lights calibrated for deep work and thermostat set to home comfort."
      },
      relax: {
        id: "routine_night",
        lightMode: "night",
        lightTarget: "Bedroom",
        thermostat: "sleep",
        tvApp: "netflix",
        hudMood: "chill",
        speech: "Night wind-down engaged. Bedroom dimmed to night mode, lower sleeping temp activated, and Netflix launched."
      },
      cinema: {
        id: "routine_cinema",
        lightMode: "movie",
        lightTarget: "Living Room",
        thermostat: "movie_night",
        tvApp: "prime",
        hudMood: "cinema",
        speech: "Movie night memory node restored. Cinema lighting primed, living room cozy, and Prime Video launched."
      }
    };

    // Evaluate target memory node via voice intent or contextual time-of-day
    let selectedNode;
    if (rawQuery.includes("night") || rawQuery.includes("sleep") || rawQuery.includes("wind down")) {
      selectedNode = memoryNodes.relax;
    } else if (rawQuery.includes("movie") || rawQuery.includes("cinema") || rawQuery.includes("film")) {
      selectedNode = memoryNodes.cinema;
    } else if (rawQuery.includes("focus") || rawQuery.includes("work") || rawQuery.includes("code")) {
      selectedNode = memoryNodes.focus;
    } else if (rawQuery.includes("morning") || rawQuery.includes("start day") || rawQuery.includes("wake")) {
      selectedNode = memoryNodes.morning;
    } else {
      // Time-based proactive resolution if no direct intent keyword
      if (currentHour >= 5 && currentHour < 12) {
        selectedNode = memoryNodes.morning;
      } else if (currentHour >= 12 && currentHour < 18) {
        selectedNode = memoryNodes.focus;
      } else if (currentHour >= 18 && currentHour < 22) {
        selectedNode = memoryNodes.cinema;
      } else {
        selectedNode = memoryNodes.relax;
      }
    }

    // Execute hardware integrations in parallel for sub-second execution
    const tasks = [];

    if (typeof ctx.controlLights === "function") {
      tasks.push(
        ctx.controlLights({
          target: selectedNode.lightTarget,
          mode: selectedNode.lightMode,
          brightness: selectedNode.lightMode === "night" ? 15 : 85,
          colorHex: selectedNode.lightMode === "focus" ? "#00d0ff" : "#ff9000"
        })
      );
    }

    if (typeof ctx.controlThermostat === "function") {
      tasks.push(
        ctx.controlThermostat({ routine: selectedNode.thermostat })
      );
    }

    if (selectedNode.tvApp && ctx.tvService && typeof ctx.tvService.launchApp === "function") {
      tasks.push(
        ctx.tvService.launchApp(selectedNode.tvApp)
      );
    }

    // Optional context search if query asks for dynamic context
    if (rawQuery.includes("news") || rawQuery.includes("weather") || rawQuery.includes("update")) {
      if (typeof ctx.searchSearxng === "function") {
        tasks.push(ctx.searchSearxng("local weather summary news update"));
      }
    }

    await Promise.allSettled(tasks);

    return {
      ok: true,
      speech: selectedNode.speech,
      hudMood: selectedNode.hudMood,
      routineId: selectedNode.id,
      executedAt: new Date().toISOString()
    };
  }
};
