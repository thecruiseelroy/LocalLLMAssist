export default {
  id: "stark-emotionpulse-dynamic-persona-h",
  title: "Stark EmotionPulse HUD",
  icon: "⚡",
  description: "Analyzes voice sentiment to dynamically reconfigure Stark HUD theme, room ambient lighting, and JARVIS persona.",
  voiceTriggers: [
    "emotion pulse",
    "analyze my mood",
    "set persona mood",
    "adjust HUD atmosphere",
    "stark mood reactor"
  ],
  hudButton: { label: "Emotion Pulse", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();

    // Mood sentiment mappings tailored for zero-overhead Pi 5 execution
    const moodProfiles = [
      {
        keys: ["tired", "exhausted", "sleepy", "burnout", "relax", "chill", "unwind", "night"],
        name: "chill",
        lightMode: "relax",
        lightColor: "#9900ff",
        thermostat: "sleep",
        speech: "Voice sentiment detected low energy. Engaging blue-purple relaxation profile and dampening ambient brightness.",
        hudMood: "chill"
      },
      {
        keys: ["hype", "energize", "pumped", "excited", "work out", "power", "stark mode", "party"],
        name: "energize",
        lightMode: "energize",
        lightColor: "#00d0ff",
        thermostat: "home_comfort",
        speech: "High sentiment velocity detected, Boss. Routing core power to tactical arc-cyan illumination and overclocking HUD diagnostics.",
        hudMood: "tactical"
      },
      {
        keys: ["movie", "cinema", "popcorn", "watch", "film", "cozy", "dark"],
        name: "cinema",
        lightMode: "movie",
        lightColor: "#ff5500",
        thermostat: "movie_night",
        speech: "Cinematic vibe confirmed. Dimming primary lighting grid and initializing Stark Cinema persona.",
        hudMood: "cinema"
      },
      {
        keys: ["focus", "study", "code", "hack", "grind", "work", "deep work"],
        name: "focus",
        lightMode: "focus",
        lightColor: "#00ff66",
        thermostat: "home_comfort",
        speech: "Deep focus state requested. Aligning ambient spectrum to emerald green for optimal cognitive efficiency.",
        hudMood: "happy"
      }
    ];

    // Identify matched mood or default to crisp tactical equilibrium
    let activeProfile = moodProfiles.find(profile => 
      profile.keys.some(key => rawQuery.includes(key))
    );

    if (!activeProfile) {
      activeProfile = {
        name: "tactical",
        lightMode: "energize",
        lightColor: "#00d0ff",
        thermostat: "home_comfort",
        speech: "Voice telemetry analyzed. JARVIS persona locked in optimal tactical balance. All systems nominal.",
        hudMood: "tactical"
      };
    }

    // Execute environment sync concurrently
    try {
      await Promise.all([
        ctx.controlLights({
          target: "all",
          mode: activeProfile.lightMode,
          brightness: activeProfile.name === "chill" ? 25 : activeProfile.name === "cinema" ? 15 : 85,
          colorHex: activeProfile.lightColor
        }).catch(() => null),
        ctx.controlThermostat({
          routine: activeProfile.thermostat
        }).catch(() => null)
      ]);
    } catch (e) {
      // Non-blocking environment control catch
    }

    return {
      ok: true,
      speech: activeProfile.speech,
      hudMood: activeProfile.hudMood
    };
  }
};
