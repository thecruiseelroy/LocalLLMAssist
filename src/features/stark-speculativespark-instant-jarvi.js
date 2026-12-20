export default {
  id: "stark-speculativespark-instant-jarvi",
  title: "JARVIS Voice Director",
  icon: "⚡",
  description: "Sub-second speculative IoT orchestration that shifts Govee lights, thermostat, and TV to match Sean's voice context instantly.",
  voiceTriggers: [
    "jarvis initiate movie mode",
    "jarvis set focus mode",
    "jarvis initiate chill vibe",
    "jarvis high energy party",
    "jarvis night protocol",
    "speculative spark check"
  ],
  hudButton: {
    label: "Instant JARVIS",
    icon: "⚡",
    color: "#00d0ff"
  },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase().trim();

    // Speculative Intent Parser Matrix (Low Latency Pattern Matching)
    const INTENT_PATTERNS = {
      cinema: ["movie", "cinema", "film", "theater", "tv", "netflix", "prime", "watch"],
      focus: ["focus", "work", "code", "hacking", "stark", "lab", "study", "deep work"],
      relax: ["chill", "relax", "unwind", "cozy", "evening", "reading", "night"],
      party: ["party", "hype", "energize", "music", "celebrate", "jam", "dance"],
      sleep: ["sleep", "bed", "goodnight", "shutdown", "away", "turn off"]
    };

    let matchedIntent = "focus"; // Default to Stark Lab high-efficiency mode

    for (const [intent, keywords] of Object.entries(INTENT_PATTERNS)) {
      if (keywords.some(kw => rawQuery.includes(kw))) {
        matchedIntent = intent;
        break;
      }
    }

    let speech = "";
    let hudMood = "tactical";

    switch (matchedIntent) {
      case "cinema":
        // Immediate physical response
        await ctx.controlLights({
          target: "Living Room",
          mode: "movie",
          brightness: 15,
          colorHex: "#00d0ff"
        });
        await ctx.controlThermostat({ routine: "movie_night" });
        if (ctx.tvService?.launchApp) {
          await ctx.tvService.launchApp("prime");
        }
        speech = "JARVIS Director active. Lights dimmed to fifteen percent cyan, theater climate set, launching Prime Video.";
        hudMood = "cinema";
        break;

      case "relax":
        await ctx.controlLights({
          target: "all",
          mode: "relax",
          brightness: 35,
          colorHex: "#ff8c00"
        });
        await ctx.controlThermostat({ routine: "home_comfort" });
        speech = "Unwinding context engaged. Warm amber lighting deployed and climate normalized.";
        hudMood = "chill";
        break;

      case "party":
        await ctx.controlLights({
          target: "all",
          mode: "party",
          brightness: 100,
          colorHex: "#ff007f"
        });
        await ctx.controlThermostat({ routine: "home_comfort" });
        if (ctx.tvService?.launchApp) {
          await ctx.tvService.launchApp("youtube");
        }
        speech = "High energy protocol online! Full spectrum lighting engaged, audio-visual suite ready.";
        hudMood = "happy";
        break;

      case "sleep":
        await ctx.controlLights({
          target: "all",
          mode: "off",
          brightness: 0
        });
        await ctx.controlThermostat({ routine: "sleep" });
        speech = "Securing the facility. All lights deactivated, sleep routine engaged. Goodnight, Sean.";
        hudMood = "chill";
        break;

      case "focus":
      default:
        await ctx.controlLights({
          target: "all",
          mode: "focus",
          brightness: 90,
          colorHex: "#00e5ff"
        });
        await ctx.controlThermostat({ routine: "home_comfort" });
        speech = "Tactical Stark mode online. Crisp cool daylight lighting primed for maximum productivity.";
        hudMood = "tactical";
        break;
    }

    return {
      ok: true,
      speech,
      hudMood
    };
  }
};
