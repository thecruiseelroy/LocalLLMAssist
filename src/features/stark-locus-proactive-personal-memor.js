export default {
  id: "stark-locus-proactive-personal-memor",
  title: "Stark-Locus Routine Engine",
  icon: "⚡",
  description: "Predictive, low-overhead memory routine engine coordinating Govee lights, therms, and media for Sean.",
  voiceTriggers: [
    "stark locus routine",
    "activate memory routine",
    "run stark routine",
    "stark focus mode",
    "stark relax mode"
  ],
  hudButton: { label: "Stark Locus", icon: "⚡", color: "#00d0ff" },
  
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentState = ctx.store?.get?.() || {};
    const hour = new Date().getHours();

    let targetRoutine = "auto";
    if (rawQuery.includes("focus") || rawQuery.includes("work")) {
      targetRoutine = "focus";
    } else if (rawQuery.includes("relax") || rawQuery.includes("chill") || rawQuery.includes("night")) {
      targetRoutine = "relax";
    } else if (rawQuery.includes("movie") || rawQuery.includes("cinema")) {
      targetRoutine = "movie";
    } else if (rawQuery.includes("morning") || rawQuery.includes("wake")) {
      targetRoutine = "morning";
    }

    // Auto-predict routine based on local time if no explicit mode requested
    if (targetRoutine === "auto") {
      if (hour >= 6 && hour < 11) targetRoutine = "morning";
      else if (hour >= 11 && hour < 18) targetRoutine = "focus";
      else if (hour >= 18 && hour < 22) targetRoutine = "movie";
      else targetRoutine = "relax";
    }

    let speech = "";
    let hudMood = "tactical";

    switch (targetRoutine) {
      case "focus":
        await ctx.controlLights({ target: "all", mode: "focus", brightness: 90, colorHex: "#00d0ff" });
        await ctx.controlThermostat({ routine: "home_comfort" });
        speech = "Stark-Locus active. Memory routine set to high-focus environment with cool ambient lighting.";
        hudMood = "tactical";
        break;

      case "movie":
        await ctx.controlLights({ target: "Living Room", mode: "movie", brightness: 20, colorHex: "#ff0055" });
        await ctx.controlThermostat({ routine: "movie_night" });
        if (ctx.tvService?.launchApp) {
          await ctx.tvService.launchApp("netflix");
        }
        speech = "Stark Cinema routine deployed. Dimmable lights engaged and media panel ready.";
        hudMood = "cinema";
        break;

      case "morning":
        await ctx.controlLights({ target: "all", mode: "energize", brightness: 80, colorHex: "#ffaa00" });
        await ctx.controlThermostat({ routine: "morning_warmup" });
        speech = "Good morning Sean. Stark-Locus has primed the climate control and energizing lighting state.";
        hudMood = "happy";
        break;

      case "relax":
      default:
        await ctx.controlLights({ target: "all", mode: "relax", brightness: 40, colorHex: "#9900ff" });
        await ctx.controlThermostat({ routine: "sleep" });
        speech = "Stark-Locus relaxation profile enabled. Warm ambient backlight engaged for optimal unwind.";
        hudMood = "chill";
        break;
    }

    // Quick enrichment check via Searxng if query contains specific research request
    if (rawQuery.includes("search") || rawQuery.includes("lookup")) {
      const searchRes = await ctx.searchSearxng(rawQuery);
      if (searchRes?.ok && searchRes?.snippets?.length > 0) {
        speech += ` Memory sync complete. Relevant insight: ${searchRes.snippets[0].slice(0, 100)}`;
      }
    }

    return {
      ok: true,
      speech,
      hudMood,
      routineExecuted: targetRoutine,
      timestamp: new Date().toISOString()
    };
  }
};
