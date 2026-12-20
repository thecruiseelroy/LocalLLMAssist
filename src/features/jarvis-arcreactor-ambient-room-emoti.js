export default {
  id: "jarvis-arcreactor-ambient-room-emoti",
  title: "Arc Reactor Persona Conductor",
  icon: "⚡",
  description: "Analyzes sentiment and intent from speech to dynamically adapt room lights, therms, and HUD persona in real time.",
  voiceTriggers: [
    "arc reactor sync",
    "jarvis adapt room",
    "set arc mood",
    "calibrate ambient emotion",
    "jarvis elevate atmosphere"
  ],
  hudButton: {
    label: "Arc Reactor",
    icon: "⚡",
    color: "#00d0ff"
  },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase().trim();
    
    // Emotion lexicon for sentiment analysis
    const sentimentLexicon = {
      energize: ["hyper", "pumped", "focus", "grind", "code", "work", "power", "study", "hustle"],
      relax: ["tired", "exhausted", "stressed", "unwind", "chill", "relax", "calm", "cozy", "sleepy"],
      movie: ["movie", "film", "cinema", "show", "watch", "theater", "popcorn"],
      party: ["party", "celebrate", "hype", "game night", "music", "dance", "beat"],
      night: ["bedtime", "late", "dark", "night", "sleeping", "rest"]
    };

    let detectedMood = "energize";
    let highestScore = 0;

    // Evaluate input sentiment score
    for (const [mood, keywords] of Object.entries(sentimentLexicon)) {
      let score = 0;
      for (const kw of keywords) {
        if (rawQuery.includes(kw)) score += 1;
      }
      if (score > highestScore) {
        highestScore = score;
        detectedMood = mood;
      }
    }

    // Default configuration mappings for selected mood
    const reactorProfiles = {
      energize: {
        colorHex: "#00d0ff",
        brightness: 100,
        mode: "energize",
        thermostat: "home_comfort",
        hudMood: "tactical",
        speech: "Arc Reactor calibrated to peak tactical cyan. Room lighting and therm set for high performance."
      },
      relax: {
        colorHex: "#ff9900",
        brightness: 45,
        mode: "relax",
        thermostat: "home_comfort",
        hudMood: "chill",
        speech: "Soft amber arc resonance engaged. Dimming room lights and dampening ambient acoustics."
      },
      movie: {
        colorHex: "#7b00ff",
        brightness: 20,
        mode: "movie",
        thermostat: "movie_night",
        hudMood: "cinema",
        speech: "Deep violet cinema mode engaged. Preparing display settings and dampening light levels."
      },
      party: {
        colorHex: "#ff0055",
        brightness: 90,
        mode: "party",
        thermostat: "home_comfort",
        hudMood: "happy",
        speech: "Arc Reactor set to overdrive pulse mode. Vibrant light matrix activated."
      },
      night: {
        colorHex: "#ff3300",
        brightness: 10,
        mode: "night",
        thermostat: "sleep",
        hudMood: "chill",
        speech: "Low frequency night mode active. Minimal luminescent spectrum established for rest."
      }
    };

    const targetProfile = reactorProfiles[detectedMood] || reactorProfiles.energize;

    // Apply lighting matrix
    await ctx.controlLights({
      target: "all",
      mode: targetProfile.mode,
      brightness: targetProfile.brightness,
      colorHex: targetProfile.colorHex
    });

    // Sync environmental climate
    await ctx.controlThermostat({
      routine: targetProfile.thermostat
    });

    // Launch media auxiliary if movie mood is selected
    if (detectedMood === "movie" && ctx.tvService?.launchApp) {
      await ctx.tvService.launchApp("netflix").catch(() => {});
    }

    return {
      ok: true,
      speech: targetProfile.speech,
      hudMood: targetProfile.hudMood
    };
  }
};
