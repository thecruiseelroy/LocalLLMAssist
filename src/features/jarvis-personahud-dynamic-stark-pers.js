export default {
  id: "jarvis-personahud-dynamic-stark-pers",
  title: "Jarvis PersonaHUD",
  icon: "⚡",
  description: "Swaps Jarvis dynamic personas with instant voice responses, ambient lighting matrix updates, and targeted thermostat/TV routines.",
  voiceTriggers: [
    "tactical mode",
    "hype mode",
    "protocol zero",
    "stark mode",
    "butler mode"
  ],
  hudButton: { label: "Persona HUD", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Configured Stark Personas & Environmental Matrices
    const personas = {
      tactical: {
        title: "Tactical Command",
        speech: "Tactical HUD engaged, Sean. High-focus illumination activated and system diagnostics nominal.",
        hudMood: "tactical",
        lightMode: "focus",
        colorHex: "#00d0ff",
        brightness: 100,
        thermostat: "home_comfort"
      },
      hype: {
        title: "Hype Director",
        speech: "Let's turn it up, boss! Party lights on, temperature set, system boosted to 100%!",
        hudMood: "happy",
        lightMode: "party",
        colorHex: "#ff007f",
        brightness: 100,
        thermostat: "home_comfort",
        app: "youtube"
      },
      butler: {
        title: "Calm Butler",
        speech: "Very good, sir. Relaxed ambiance established and climate adjusted for your maximum comfort.",
        hudMood: "chill",
        lightMode: "relax",
        colorHex: "#ffaa00",
        brightness: 40,
        thermostat: "home_comfort"
      },
      zero: {
        title: "Protocol Zero",
        speech: "Protocol Zero initiated. All systems entering low-power stealth configuration. Goodnight, Sean.",
        hudMood: "chill",
        lightMode: "off",
        colorHex: "#050510",
        brightness: 0,
        thermostat: "sleep"
      }
    };

    // Determine target persona based on query or default cycle
    let selectedKey = "tactical";
    if (rawQuery.includes("hype")) selectedKey = "hype";
    else if (rawQuery.includes("zero") || rawQuery.includes("stealth") || rawQuery.includes("night")) selectedKey = "zero";
    else if (rawQuery.includes("butler") || rawQuery.includes("calm")) selectedKey = "butler";
    else if (rawQuery.includes("tactical") || rawQuery.includes("stark")) selectedKey = "tactical";

    const activePersona = personas[selectedKey];

    // Hardware-safe environment updates
    try {
      // 1. Lighting Matrix Shift
      await ctx.controlLights({
        target: "all",
        mode: activePersona.lightMode,
        brightness: activePersona.brightness,
        colorHex: activePersona.colorHex
      });

      // 2. Thermostat Alignment
      if (activePersona.thermostat) {
        await ctx.controlThermostat({ routine: activePersona.thermostat });
      }

      // 3. Optional TV Media Launch for specific modes
      if (activePersona.app && ctx.tvService?.launchApp) {
        await ctx.tvService.launchApp(activePersona.app);
      }
    } catch (err) {
      // Graceful fallback if hardware APIs respond slowly
      console.warn("PersonaHUD hardware adjustment warning:", err);
    }

    return {
      ok: true,
      speech: activePersona.speech,
      hudMood: activePersona.hudMood,
      persona: {
        id: selectedKey,
        name: activePersona.title,
        color: activePersona.colorHex
      }
    };
  }
};
