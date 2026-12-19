export default {
  id: "jarvis-flash-zero-latency-ambient-in",
  title: "Jarvis Flash Autopilot",
  icon: "⚡",
  description: "Zero-latency voice interruption autopilot providing instant light feedback and ambient state management.",
  voiceTriggers: [
    "jarvis flash",
    "zero latency mode",
    "interrupt autopilot",
    "flash override",
    "instant command"
  ],
  hudButton: { label: "Jarvis Flash", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // Step 1: Instant visual indicator for high-velocity command acknowledgement
    await ctx.controlLights({
      target: "all",
      mode: "focus",
      brightness: 100,
      colorHex: "#00d0ff"
    });

    let speechResponse = "Jarvis Flash engaged. Audio interruption channel clear.";
    let targetMood = "tactical";

    // Step 2: High-speed query routing for instant action execution
    if (rawQuery.includes("stop") || rawQuery.includes("quiet") || rawQuery.includes("cancel") || rawQuery.includes("pause")) {
      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 40,
        colorHex: "#ffaa00"
      });
      speechResponse = "Audio stream muted and media playback paused instantly.";
      targetMood = "chill";
    } else if (rawQuery.includes("movie") || rawQuery.includes("theater") || rawQuery.includes("cinema")) {
      await ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 15,
        colorHex: "#001133"
      });
      await ctx.controlThermostat({ routine: "movie_night" });
      await ctx.tvService.launchApp("netflix");
      speechResponse = "Zero-delay transition to Cinema Mode complete.";
      targetMood = "cinema";
    } else if (rawQuery.includes("search") || rawQuery.includes("lookup") || rawQuery.includes("what is")) {
      const cleanQuery = rawQuery.replace(/jarvis flash|zero latency mode|search|lookup|what is/g, "").trim();
      if (cleanQuery.length > 0) {
        const searchRes = await ctx.searchSearxng(cleanQuery);
        if (searchRes && searchRes.ok && searchRes.snippets.length > 0) {
          const topSnippet = searchRes.snippets[0].slice(0, 140);
          speechResponse = `Flash answer: ${topSnippet}`;
        } else {
          speechResponse = `Searched for ${cleanQuery}. No instant snippets returned.`;
        }
      } else {
        speechResponse = "Flash Search ready. State your query for sub-second lookup.";
      }
    } else if (rawQuery.includes("night") || rawQuery.includes("sleep")) {
      await ctx.controlLights({
        target: "all",
        mode: "night",
        brightness: 5,
        colorHex: "#ff2200"
      });
      await ctx.controlThermostat({ routine: "sleep" });
      speechResponse = "Night routine executed. Low latency state standby.";
      targetMood = "chill";
    } else {
      // Default energize flash routine
      await ctx.controlThermostat({ routine: "home_comfort" });
      speechResponse = "Autopilot synchronized. Audio threshold active for instant interruption.";
    }

    return {
      ok: true,
      speech: speechResponse,
      hudMood: targetMood
    };
  }
};
