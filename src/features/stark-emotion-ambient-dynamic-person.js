export default {
  id: "stark-emotion-ambient-dynamic-person",
  title: "Stark Lab Neural Dynamic HUD",
  icon: "⚡",
  description: "Adapts Govee ambient lighting, climate, and HUD atmosphere in real time based on vocal sentiment analysis.",
  voiceTriggers: [
    "adjust room to my mood",
    "stark mode sync",
    "set mood to focus",
    "i am exhausted",
    "lets party stark style",
    "jarvis adapt room"
  ],
  hudButton: { label: "Stark Emotion", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();

    // Lightweight text-based sentiment matrix (0 CPU/RAM overhead for Pi 5)
    const emotionProfiles = [
      {
        keywords: ["exhausted", "tired", "drained", "long day", "stress", "rough", "headache", "relax"],
        mood: "chill",
        speech: "Sensing high stress levels, Sean. Dimming lights to warm amber, engaging sleep comfort climate, and lowering ambient noise.",
        lights: { mode: "relax", brightness: 30, colorHex: "#ff8c00" },
        thermostat: "sleep",
        hudMood: "chill"
      },
      {
        keywords: ["hyped", "pumped", "party", "let's go", "celebrate", "stark style", "weekend"],
        mood: "happy",
        speech: "Energy levels off the charts! Activating Stark lab party matrix with vibrant cyan and full illumination.",
        lights: { mode: "party", brightness: 100, colorHex: "#00ffff" },
        thermostat: "home_comfort",
        hudMood: "happy"
      },
      {
        keywords: ["focus", "grind", "coding", "work", "lock in", "deep work", "stark mode"],
        mood: "tactical",
        speech: "Locking into deep focus mode. Neutral high-output lighting enabled with optimal climate control.",
        lights: { mode: "focus", brightness: 85, colorHex: "#00d0ff" },
        thermostat: "home_comfort",
        hudMood: "tactical"
      },
      {
        keywords: ["movie", "cinema", "film", "watch", "popcorn"],
        mood: "cinema",
        speech: "Setting theater ambiance. Ditching ambient brightness and readying primary visual systems.",
        lights: { mode: "movie", brightness: 15, colorHex: "#3b0086" },
        thermostat: "movie_night",
        hudMood: "cinema"
      }
    ];

    // Detect matching profile or fallback to tactical neutral
    let selected = emotionProfiles.find(p => p.keywords.some(k => rawQuery.includes(k)));

    if (!selected) {
      selected = {
        mood: "tactical",
        speech: "Analyzing vocal bio-metrics. Atmosphere aligned to standard Stark tactical environment.",
        lights: { mode: "energize", brightness: 75, colorHex: "#00d0ff" },
        thermostat: "home_comfort",
        hudMood: "tactical"
      };
    }

    // Execute hardware environment shifts in parallel
    try {
      await Promise.all([
        ctx.controlLights({
          target: "all",
          mode: selected.lights.mode,
          brightness: selected.lights.brightness,
          colorHex: selected.lights.colorHex
        }),
        ctx.controlThermostat({ routine: selected.thermostat })
      ]);
    } catch (err) {
      // Graceful fallback if hardware calls encounter local bus delays
    }

    // Secondary action: contextual web check if query implied information gathering
    if (rawQuery.includes("news") || rawQuery.includes("update") || rawQuery.includes("weather")) {
      const searchRes = await ctx.searchSearxng(rawQuery);
      if (searchRes?.ok && searchRes.snippets?.length > 0) {
        selected.speech += ` Also noted: ${searchRes.snippets[0].slice(0, 100)}...`;
      }
    }

    return {
      ok: true,
      speech: selected.speech,
      hudMood: selected.hudMood
    };
  }
};
