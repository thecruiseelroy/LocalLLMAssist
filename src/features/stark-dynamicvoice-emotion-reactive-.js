export default {
  id: "stark-dynamicvoice-emotion-reactive-",
  title: "Stark DynamicVoice Persona",
  icon: "⚡",
  description: "Adapts Jarvis HUD theme, home lighting, and climate real-time based on sentiment analysis of Sean's speech.",
  voiceTriggers: [
    "jarvis adapt to my mood",
    "jarvis match my energy",
    "emotion reactive mode",
    "read my room mood",
    "adjust environment for my stress"
  ],
  hudButton: { label: "Dynamic Persona", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Emotion sentiment categories
    const emotionProfiles = {
      stressed: {
        keywords: ["stressed", "exhausted", "tired", "rough day", "overwhelmed", "headache", "burnout", "drain"],
        lightMode: "relax",
        lightColor: "#9370db", // Deep Lavender/Violet
        brightness: 35,
        thermostat: "home_comfort",
        hudMood: "chill",
        personaTitle: "Tactical Recovery Protocol",
        speech: "I've detected elevated stress levels, Sean. Softening ambient lights to deep lavender and tuning climate for optimal relaxation."
      },
      hyped: {
        keywords: ["hyped", "excited", "pumped", "let's go", "party", "winning", "stoked", "great news"],
        lightMode: "party",
        lightColor: "#ff007f", // Neon Magenta/Cyan shift
        brightness: 90,
        thermostat: "home_comfort",
        hudMood: "happy",
        personaTitle: "Overdrive Energy State",
        speech: "Energy levels are off the charts! Dynamic pulse lighting activated. Let's keep this momentum going, boss."
      },
      focused: {
        keywords: ["focus", "coding", "work", "grind", "deep work", "study", "building", "lock in"],
        lightMode: "focus",
        lightColor: "#00d0ff", // Stark Arc Reactor Cyan
        brightness: 85,
        thermostat: "home_comfort",
        hudMood: "tactical",
        personaTitle: "Stark Deep-Work Matrix",
        speech: "Locking into deep-work mode. High-contrast arc blue focus lighting engaged and environmental distraction minimized."
      },
      relaxed: {
        keywords: ["chill", "unwind", "movie", "rest", "cozy", "evening", "relax"],
        lightMode: "relax",
        lightColor: "#ffaa00", // Warm Amber
        brightness: 50,
        thermostat: "movie_night",
        hudMood: "cinema",
        personaTitle: "Ambient Lounge State",
        speech: "Setting ambient lounge conditions. Dimming lights to warm amber and priming thermostat for maximum comfort."
      }
    };

    // Determine target emotion profile based on query keywords, defaulting to focused/tactical
    let selectedEmotion = "focused";
    for (const [emotionKey, profile] of Object.entries(emotionProfiles)) {
      if (profile.keywords.some(kw => rawQuery.includes(kw))) {
        selectedEmotion = emotionKey;
        break;
      }
    }

    const activeProfile = emotionProfiles[selectedEmotion];

    // Execute environment sync concurrently
    await Promise.allSettled([
      ctx.controlLights({
        target: "all",
        mode: activeProfile.lightMode,
        brightness: activeProfile.brightness,
        colorHex: activeProfile.lightColor
      }),
      ctx.controlThermostat({
        routine: activeProfile.thermostat
      })
    ]);

    return {
      ok: true,
      speech: activeProfile.speech,
      hudMood: activeProfile.hudMood,
      data: {
        emotion: selectedEmotion,
        persona: activeProfile.personaTitle,
        color: activeProfile.lightColor
      }
    };
  }
};
