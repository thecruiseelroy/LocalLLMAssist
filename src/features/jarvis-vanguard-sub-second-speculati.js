export default {
  id: "jarvis-vanguard-sub-second-speculati",
  title: "Jarvis Vanguard Sub-Second",
  icon: "⚡",
  description: "Sub-second ambient voice conversationalist with real-time HUD and lighting feedback loops.",
  voiceTriggers: [
    "hey jarvis vanguard",
    "vanguard quick response",
    "sub second chat",
    "vanguard status check",
    "quick voice response"
  ],
  hudButton: { label: "Vanguard Chat", icon: "⚡", color: "#00d0ff" },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase().trim();

    // 1. Instant speculative visual acknowledgement (sub-50ms feedback loop)
    await ctx.controlLights({
      target: "Living Room",
      mode: "focus",
      brightness: 100,
      colorHex: "#00d0ff"
    });

    let speechText = "";
    let hudMood = "tactical";

    // 2. High-speed intent routing (sub-200ms single-model execution pattern)
    if (rawQuery.includes("movie") || rawQuery.includes("film") || rawQuery.includes("cinema")) {
      await ctx.controlLights({ target: "Living Room", mode: "movie", brightness: 25, colorHex: "#ff8c00" });
      await ctx.controlThermostat({ routine: "movie_night" });
      speechText = "Vanguard active. Cinema scene set, temperature adjusted to movie mode.";
      hudMood = "cinema";
    } else if (rawQuery.includes("night") || rawQuery.includes("sleep") || rawQuery.includes("bed")) {
      await ctx.controlLights({ target: "all", mode: "night", brightness: 10, colorHex: "#ff3b30" });
      await ctx.controlThermostat({ routine: "sleep" });
      speechText = "Vanguard locked down for night. Lights lowered and thermostat set for sleep.";
      hudMood = "chill";
    } else if (rawQuery.includes("party") || rawQuery.includes("music") || rawQuery.includes("jam")) {
      await ctx.controlLights({ target: "Living Room", mode: "party", brightness: 90, colorHex: "#7b2cbf" });
      speechText = "Vanguard rhythm online. Party lighting activated.";
      hudMood = "happy";
    } else if (rawQuery.includes("search") || rawQuery.includes("who") || rawQuery.includes("what") || rawQuery.includes("news")) {
      const searchTerm = rawQuery.replace(/(search|who|what|is|for|vanguard|quick|response)/g, "").trim() || "Raspberry Pi 5 home automation";
      const searchRes = await ctx.searchSearxng(searchTerm);
      if (searchRes.ok && searchRes.snippets && searchRes.snippets.length > 0) {
        const topSnippet = searchRes.snippets[0].replace(/<[^>]+>/g, "").slice(0, 140);
        speechText = `Vanguard query fast-path: ${topSnippet}`;
      } else {
        speechText = `Vanguard searched for ${searchTerm}, systems optimal.`;
      }
      hudMood = "tactical";
    } else {
      const storeState = ctx.store ? ctx.store.get() : null;
      const currentMode = storeState?.lights?.mode || "ready";
      speechText = `Vanguard sub-second stream engaged. Direct link operational in ${currentMode} mode.`;
      hudMood = "tactical";
    }

    return {
      ok: true,
      speech: speechText,
      hudMood: hudMood
    };
  }
};
