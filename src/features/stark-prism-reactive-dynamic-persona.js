export default {
  id: "stark-prism-reactive-dynamic-persona",
  title: "Stark-Prism HUD Engine",
  icon: "⚡",
  description: "Dynamically transforms home ambient lighting, climate, and HUD theme across Stark AI personas.",
  voiceTriggers: [
    "activate stark prism",
    "switch to jarvis",
    "switch to friday",
    "switch to edith",
    "tactical mode",
    "cinema mode"
  ],
  hudButton: {
    label: "Stark Prism",
    icon: "⚡",
    color: "#00d0ff"
  },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Determine target persona mode based on voice input or current context state
    let targetMode = "tactical"; // Default: Jarvis (Tactical)
    if (rawQuery.includes("friday") || rawQuery.includes("chill") || rawQuery.includes("relax")) {
      targetMode = "chill";
    } else if (rawQuery.includes("edith") || rawQuery.includes("cinema") || rawQuery.includes("movie")) {
      targetMode = "cinema";
    }

    // Define optimized hardware & visual profiles
    const profiles = {
      tactical: {
        persona: "J.A.R.V.I.S.",
        lightMode: "focus",
        brightness: 90,
        colorHex: "#00d0ff",
        thermostat: "home_comfort",
        hudMood: "tactical",
        speech: "J.A.R.V.I.S. online. Tactical HUD activated, primary optics set to cyan high-visibility."
      },
      chill: {
        persona: "F.R.I.D.A.Y.",
        lightMode: "relax",
        brightness: 65,
        colorHex: "#ff9d00",
        thermostat: "home_comfort",
        hudMood: "chill",
        speech: "F.R.I.D.A.Y. ready. Ambient lighting adjusted to warm copper. Relax, Boss."
      },
      cinema: {
        persona: "E.D.I.T.H.",
        lightMode: "movie",
        brightness: 25,
        colorHex: "#7000ff",
        thermostat: "movie_night",
        hudMood: "cinema",
        speech: "E.D.I.T.H. initialized. Dimming house lighting, engagement theater mode active."
      }
    };

    const config = profiles[targetMode];

    // Execute hardware state updates simultaneously to keep latency < 100ms
    const tasks = [
      ctx.controlLights({
        target: "all",
        mode: config.lightMode,
        brightness: config.brightness,
        colorHex: config.colorHex
      }),
      ctx.controlThermostat({
        routine: config.thermostat
      })
    ];

    // Launch media action if shifting into Cinema mode
    if (targetMode === "cinema" && ctx.tvService) {
      tasks.push(ctx.tvService.launchApp("netflix").catch(() => {}));
    }

    await Promise.allSettled(tasks);

    return {
      ok: true,
      speech: config.speech,
      hudMood: config.hudMood
    };
  }
};
