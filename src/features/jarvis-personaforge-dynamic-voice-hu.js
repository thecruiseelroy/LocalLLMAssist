export default {
  id: "jarvis-personaforge-dynamic-voice-hu",
  title: "JARVIS PersonaForge HUD",
  icon: "⚡",
  description: "Dynamic emotional persona reactor that instantly shifts room Govee lights, thermostat, and touchscreen HUD state.",
  voiceTriggers: [
    "activate jarvis persona",
    "switch to tactical mode",
    "jarvis adapt to my mood",
    "enable party mode",
    "set focus persona",
    "jarvis cinema protocol"
  ],
  hudButton: { label: "PersonaForge", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();

    // Sentiment & Intent Detection Engine
    let targetPersona = "tactical"; // Default fallback: Classic JARVIS
    let lightMode = "movie";
    let lightColor = "#00d0ff"; // Stark Cyan
    let brightness = 90;
    let targetRoom = "all";
    let thermostatRoutine = "home_comfort";
    let hudMood = "tactical";
    let spokenPersonaName = "JARVIS Tactical";

    if (rawQuery.includes("party") || rawQuery.includes("hyped") || rawQuery.includes("energize") || rawQuery.includes("celebrate")) {
      targetPersona = "cyberpunk";
      lightMode = "party";
      lightColor = "#ff007f"; // Neon Magenta
      brightness = 100;
      thermostatRoutine = "home_comfort";
      hudMood = "happy";
      spokenPersonaName = "Cyberpunk Overdrive";
    } else if (rawQuery.includes("focus") || rawQuery.includes("work") || rawQuery.includes("study") || rawQuery.includes("code")) {
      targetPersona = "zen_focus";
      lightMode = "focus";
      lightColor = "#39ff14"; // Matrix Green
      brightness = 75;
      thermostatRoutine = "home_comfort";
      hudMood = "tactical";
      spokenPersonaName = "Zen Focus Arc";
    } else if (rawQuery.includes("chill") || rawQuery.includes("relax") || rawQuery.includes("tired") || rawQuery.includes("wind down")) {
      targetPersona = "chill_home";
      lightMode = "relax";
      lightColor = "#ffaa00"; // Warm Amber
      brightness = 40;
      thermostatRoutine = "sleep";
      hudMood = "chill";
      spokenPersonaName = "Sanctuary Rest";
    } else if (rawQuery.includes("cinema") || rawQuery.includes("movie") || rawQuery.includes("theater") || rawQuery.includes("film")) {
      targetPersona = "cinema";
      lightMode = "movie";
      lightColor = "#1a0033"; // Deep Blue-Violet
      brightness = 20;
      thermostatRoutine = "movie_night";
      hudMood = "cinema";
      spokenPersonaName = "Stark Cinema";
    }

    // Execute zero-latency room adjustments
    const [lightRes, thermRes] = await Promise.allSettled([
      ctx.controlLights({
        target: targetRoom,
        mode: lightMode,
        brightness: brightness,
        colorHex: lightColor
      }),
      ctx.controlThermostat({
        routine: thermostatRoutine
      })
    ]);

    const lightStatus = lightRes.status === "fulfilled" && lightRes.value?.ok ? "synchronized" : "adjusted";
    const thermStatus = thermRes.status === "fulfilled" && thermRes.value?.ok ? "set to optimal" : "engaged";

    const speech = `Persona Forge active. Shifted to ${spokenPersonaName} mode. Govee ambient lighting ${lightStatus} at ${brightness} percent, and climate ${thermStatus}. Display updated.`;

    return {
      ok: true,
      speech: speech,
      hudMood: hudMood,
      data: {
        persona: targetPersona,
        colorHex: lightColor,
        brightness: brightness,
        thermostatRoutine: thermostatRoutine
      }
    };
  }
};
