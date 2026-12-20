export default {
  id: "stark-flashvoice-speculative-zero-la",
  title: "Stark FlashVoice Interrupter",
  icon: "⚡",
  description: "Instant sub-second visual and audio ambient cues paired with low-latency smart home execution.",
  voiceTriggers: [
    "flash voice",
    "zero latency mode",
    "quick interrupt",
    "instant response",
    "stark flash voice"
  ],
  hudButton: {
    label: "FlashVoice",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase().trim();

    // 1. Instant latency mask: flash ambient lights green/cyan right away
    await ctx.controlLights({
      target: "all",
      mode: "energize",
      brightness: 90,
      colorHex: "#00d0ff"
    });

    // 2. Intent recognition for ultra-fast local routing
    if (rawQuery.includes("movie") || rawQuery.includes("cinema") || rawQuery.includes("tv")) {
      await ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 25,
        colorHex: "#ff0055"
      });
      await ctx.controlThermostat({ routine: "movie_night" });
      await ctx.tvService.launchApp("youtube");

      return {
        ok: true,
        speech: "FlashVoice engaged. Cinema environment ready on your TV.",
        hudMood: "cinema"
      };
    }

    if (rawQuery.includes("relax") || rawQuery.includes("bed") || rawQuery.includes("sleep") || rawQuery.includes("night")) {
      await ctx.controlLights({
        target: "Bedroom",
        mode: "relax",
        brightness: 15,
        colorHex: "#ffaa00"
      });
      await ctx.controlThermostat({ routine: "sleep" });

      return {
        ok: true,
        speech: "Night profile active. Zero delay bedtime routine set.",
        hudMood: "chill"
      };
    }

    if (rawQuery.includes("search") || rawQuery.includes("who") || rawQuery.includes("what") || rawQuery.includes("news")) {
      const cleanQuery = rawQuery
        .replace(/flash voice|zero latency mode|quick interrupt|instant response|stark flash voice|search|find|tell me/gi, "")
        .trim() || "Raspberry Pi 5 home automation latest";

      const searchRes = await ctx.searchSearxng(cleanQuery);
      let summary = "I found recent updates for your query.";
      if (searchRes && searchRes.snippets && searchRes.snippets.length > 0) {
        summary = searchRes.snippets[0].substring(0, 140) + "...";
      }

      return {
        ok: true,
        speech: `Flash Voice quick retrieve: ${summary}`,
        hudMood: "tactical"
      };
    }

    // Default fast-path execution: Energize space & report status
    const state = ctx.store ? ctx.store.get() : null;
    const currentTemp = state?.thermostat?.currentTemp || 70;

    return {
      ok: true,
      speech: `FlashVoice active. All systems primed at ${currentTemp} degrees with zero perceptual latency.`,
      hudMood: "happy"
    };
  }
};
