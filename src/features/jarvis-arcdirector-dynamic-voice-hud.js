export default {
  id: "jarvis-arcdirector-dynamic-voice-hud",
  title: "Jarvis ArcDirector HUD",
  icon: "⚡",
  description: "Triggers dynamic Iron Man HUD modes with instant ambient lighting, room temperature presets, and theater controls.",
  voiceTriggers: [
    "alert protocol",
    "stealth mode",
    "cinema protocol",
    "house party mode",
    "jarvis warm up"
  ],
  hudButton: { label: "ArcDirector HUD", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();

    // Protocol Configurations
    const protocols = {
      alert: {
        hudMood: "tactical",
        lightMode: "party",
        colorHex: "#ff0033",
        brightness: 100,
        thermostat: "home_comfort",
        speech: "Alert protocol engaged, Sean. Visualizing tactical HUD, perimeter lights set to high-contrast red.",
        media: null
      },
      stealth: {
        hudMood: "chill",
        lightMode: "night",
        colorHex: "#0055ff",
        brightness: 15,
        thermostat: "sleep",
        speech: "Stealth protocol active. Light output minimized, thermostat set to cool sleep mode.",
        media: null
      },
      cinema: {
        hudMood: "cinema",
        lightMode: "movie",
        colorHex: "#110022",
        brightness: 10,
        thermostat: "movie_night",
        speech: "Cinema protocol initialized. Dimming ambient lights and launching Prime Video.",
        media: "prime"
      },
      party: {
        hudMood: "happy",
        lightMode: "party",
        colorHex: "#00ffcc",
        brightness: 90,
        thermostat: "home_comfort",
        speech: "House party protocol online. Arc Reactor illuminated, YouTube launched for visualizer audio.",
        media: "youtube"
      },
      warmup: {
        hudMood: "chill",
        lightMode: "energize",
        colorHex: "#ffaa00",
        brightness: 85,
        thermostat: "morning_warmup",
        speech: "Systems primed. Warming ambient temperature and activating morning energize illumination.",
        media: null
      }
    };

    // Determine active protocol from query or fallback to dynamic search
    let targetKey = "alert";
    if (rawQuery.includes("stealth")) {
      targetKey = "stealth";
    } else if (rawQuery.includes("cinema") || rawQuery.includes("movie")) {
      targetKey = "cinema";
    } else if (rawQuery.includes("party")) {
      targetKey = "party";
    } else if (rawQuery.includes("warm")) {
      targetKey = "warmup";
    }

    const selected = protocols[targetKey];

    // Execute hardware control promises concurrently for sub-200ms latency
    const tasks = [
      ctx.controlLights({
        target: "all",
        mode: selected.lightMode,
        brightness: selected.brightness,
        colorHex: selected.colorHex
      }),
      ctx.controlThermostat({
        routine: selected.thermostat
      })
    ];

    if (selected.media && ctx.tvService?.launchApp) {
      tasks.push(ctx.tvService.launchApp(selected.media));
    }

    await Promise.allSettled(tasks);

    return {
      ok: true,
      speech: selected.speech,
      hudMood: selected.hudMood
    };
  }
};
