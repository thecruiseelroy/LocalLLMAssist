export default {
  id: "stark-matrix-multi-persona-voice-hud",
  title: "Stark-Matrix Persona HUD",
  icon: "⚡",
  description: "Instantly shifts home environment lighting, thermostat, and HUD visual states between Iron Man AI personas.",
  voiceTriggers: [
    "switch to jarvis",
    "activate friday persona",
    "edith tactical mode",
    "karen protocol"
  ],
  hudButton: { label: "Stark HUD", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Matrix of AI Personas with optimized state presets
    const personas = {
      jarvis: {
        name: "J.A.R.V.I.S.",
        colorHex: "#00d0ff",
        lightMode: "focus",
        thermostat: "home_comfort",
        hudMood: "tactical",
        speech: "J.A.R.V.I.S. online. All systems nominal, Sean. How may I assist your work today?"
      },
      friday: {
        name: "F.R.I.D.A.Y.",
        colorHex: "#ff0055",
        lightMode: "party",
        thermostat: "movie_night",
        hudMood: "happy",
        speech: "F.R.I.D.A.Y. connected! Boss, boss, room diagnostics loaded and primary visual HUD synced."
      },
      edith: {
        name: "E.D.I.T.H.",
        colorHex: "#00ff66",
        lightMode: "night",
        thermostat: "sleep",
        hudMood: "chill",
        speech: "E.D.I.T.H. active. Tactical overlay rendered. Perimeter and local network streams monitored."
      },
      karen: {
        name: "K.A.R.E.N.",
        colorHex: "#ffaa00",
        lightMode: "movie",
        thermostat: "morning_warmup",
        hudMood: "cinema",
        speech: "K.A.R.E.N. initialized. Suit interface configured. Media suite and comfort controls locked."
      }
    };

    // Determine target persona from query trigger or fallback to store default
    let selectedKey = "jarvis";
    if (rawQuery.includes("friday")) selectedKey = "friday";
    else if (rawQuery.includes("edith")) selectedKey = "edith";
    else if (rawQuery.includes("karen")) selectedKey = "karen";
    
    const activePersona = personas[selectedKey];

    // Execute non-blocking hardware actions in parallel
    const lightPromise = ctx.controlLights({
      target: "all",
      mode: activePersona.lightMode,
      brightness: 85,
      colorHex: activePersona.colorHex
    }).catch(() => null);

    const thermoPromise = ctx.controlThermostat({
      routine: activePersona.thermostat
    }).catch(() => null);

    // Optional lightweight context fetch via Searxng if query requests extra details
    let extendedInfo = "";
    if (rawQuery.includes("status") || rawQuery.includes("search")) {
      try {
        const searchRes = await ctx.searchSearxng("Raspberry Pi system telemetry status");
        if (searchRes && searchRes.ok && searchRes.snippets.length > 0) {
          extendedInfo = ` Secondary query complete: ${searchRes.snippets[0].slice(0, 80)}.`;
        }
      } catch (e) {
        // Silently continue to maintain sub-second response limit
      }
    }

    await Promise.all([lightPromise, thermoPromise]);

    return {
      ok: true,
      speech: `${activePersona.speech}${extendedInfo}`,
      hudMood: activePersona.hudMood,
      persona: activePersona.name,
      hudThemeHex: activePersona.colorHex
    };
  }
};
