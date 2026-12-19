export default {
  id: "jarvis-synapse-proactive-personal-me",
  title: "Jarvis Synapse Engine",
  icon: "⚡",
  description: "Lightweight personal memory graph that proactively triggers adaptive lighting, climate, and media routines.",
  voiceTriggers: [
    "synapse routine",
    "activate my routine",
    "learn my habit",
    "movie night synapse",
    "focus mode synapse",
    "evening relax synapse"
  ],
  hudButton: {
    label: "Synapse",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const storeData = (typeof ctx.store?.get === "function" ? ctx.store.get() : {}) || {};
    const currentLights = storeData.lights || {};
    const currentThermostat = storeData.thermostat || {};

    // Memory parsing without heavy NLP: Intent extraction using optimized regex rules
    let intent = "general";
    if (rawQuery.includes("movie") || rawQuery.includes("cinema") || rawQuery.includes("watch")) {
      intent = "cinema";
    } else if (rawQuery.includes("focus") || rawQuery.includes("work") || rawQuery.includes("study") || rawQuery.includes("code")) {
      intent = "focus";
    } else if (rawQuery.includes("relax") || rawQuery.includes("evening") || rawQuery.includes("chill") || rawQuery.includes("wind down")) {
      intent = "relax";
    } else if (rawQuery.includes("sleep") || rawQuery.includes("bed") || rawQuery.includes("night")) {
      intent = "sleep";
    }

    // Proactive memory lookup via SearXNG when specific query context is requested
    let memoryNote = "";
    if (rawQuery.includes("search") || rawQuery.includes("lookup") || rawQuery.includes("remember")) {
      try {
        const searchRes = await ctx.searchSearxng(rawQuery.replace(/(search|lookup|remember|synapse)/gi, "").trim());
        if (searchRes?.ok && searchRes.snippets?.length > 0) {
          memoryNote = ` Verified: ${searchRes.snippets[0].slice(0, 90)}...`;
        }
      } catch (err) {
        // Fallback silently if SearXNG service is offline
      }
    }

    let speech = "";
    let hudMood = "tactical";

    // Lightweight deterministic execution matrix based on parsed synapse memory
    switch (intent) {
      case "cinema":
        await Promise.all([
          ctx.controlLights({ target: "Living Room", mode: "movie", brightness: 15, colorHex: "#ff0055" }),
          ctx.controlThermostat({ routine: "movie_night" }),
          ctx.tvService?.launchApp ? ctx.tvService.launchApp("netflix") : Promise.resolve()
        ]);
        speech = "Synapse routine engaged. Living Room set to movie mode, ambient display dimmed to 15%, and thermostat synced.";
        hudMood = "cinema";
        break;

      case "focus":
        await Promise.all([
          ctx.controlLights({ target: "all", mode: "focus", brightness: 100, colorHex: "#00d0ff" }),
          ctx.controlThermostat({ routine: "home_comfort" })
        ]);
        speech = "Synapse focus node primed. High-definition daylight activated across all zones for maximum productivity.";
        hudMood = "tactical";
        break;

      case "relax":
        await Promise.all([
          ctx.controlLights({ target: "all", mode: "relax", brightness: 40, colorHex: "#ff9000" }),
          ctx.controlThermostat({ routine: "home_comfort" })
        ]);
        speech = "Synapse relaxation flow applied. Ambient lighting tuned to warm amber and climate set to comfortable.";
        hudMood = "chill";
        break;

      case "sleep":
        await Promise.all([
          ctx.controlLights({ target: "all", mode: "off", brightness: 0 }),
          ctx.controlThermostat({ routine: "sleep" })
        ]);
        speech = "Synapse sleep protocol active. All lights powered off and night temperature configured.";
        hudMood = "chill";
        break;

      default:
        // Proactive adaptive response based on current system state snapshot
        const hour = new Date().getHours();
        const isLate = hour >= 21 || hour < 6;
        const targetMode = isLate ? "relax" : "energize";
        const targetColor = isLate ? "#ffaa33" : "#00d0ff";

        await ctx.controlLights({
          target: "all",
          mode: targetMode,
          brightness: isLate ? 35 : 85,
          colorHex: targetColor
        });

        speech = `Jarvis Synapse synced. Proactively adjusted room atmosphere to ${targetMode} mode based on real-time schedule.`;
        hudMood = isLate ? "chill" : "happy";
        break;
    }

    if (memoryNote) {
      speech += memoryNote;
    }

    return {
      ok: true,
      speech,
      hudMood
    };
  }
};
