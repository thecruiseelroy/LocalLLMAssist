export default {
  id: "jarvis-arcmind-proactive-graph-routi",
  title: "ArcMind Graph Routine Engine",
  icon: "⚡",
  description: "Traverses local contextual graph nodes to proactively orchestrate Sean's lights, media, climate, and web context.",
  voiceTriggers: [
    "run proactive graph",
    "activate arc mind",
    "arcmind evening routine",
    "start intelligent flow"
  ],
  hudButton: { label: "ArcMind Flow", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentState = ctx.store?.get?.() || {};

    // Static low-overhead contextual graph nodes for Pi 5 execution
    const routineGraph = {
      movie: {
        targetMode: "movie",
        targetThermostat: "movie_night",
        tvApp: "netflix",
        brightness: 25,
        colorHex: "#00d0ff",
        searchQuery: "top trending sci-fi movies streaming tonight",
        hudMood: "cinema",
        speech: "ArcMind graph target matched: Movie Night. Dimming lights to 25%, initiating Netflix, and tuning climate to movie comfort."
      },
      relax: {
        targetMode: "relax",
        targetThermostat: "home_comfort",
        tvApp: "youtube",
        brightness: 45,
        colorHex: "#ffaa00",
        searchQuery: "ambient relax music live",
        hudMood: "chill",
        speech: "ArcMind graph routing active: Evening Relax flow engaged. Lighting warmed, climate stabilized, YouTube ready."
      },
      focus: {
        targetMode: "focus",
        targetThermostat: "home_comfort",
        tvApp: null,
        brightness: 90,
        colorHex: "#ffffff",
        searchQuery: null,
        hudMood: "tactical",
        speech: "ArcMind focus node activated. Lights set to maximum daylight, climate optimized for deep work."
      }
    };

    // Determine target node based on query keywords or current light mode inference
    let nodeKey = "relax";
    if (rawQuery.includes("movie") || rawQuery.includes("film") || rawQuery.includes("cinema")) {
      nodeKey = "movie";
    } else if (rawQuery.includes("focus") || rawQuery.includes("work") || rawQuery.includes("code")) {
      nodeKey = "focus";
    } else if (rawQuery.includes("evening") || rawQuery.includes("night") || rawQuery.includes("relax")) {
      nodeKey = "relax";
    } else if (currentState.lights?.mode === "movie") {
      nodeKey = "relax"; // proactive transition
    }

    const targetNode = routineGraph[nodeKey];

    // Execution step 1: Intelligent Lighting Adjustment
    if (ctx.controlLights) {
      await ctx.controlLights({
        target: "Living Room",
        mode: targetNode.targetMode,
        brightness: targetNode.brightness,
        colorHex: targetNode.colorHex
      });
    }

    // Execution step 2: Thermostat Synchronization
    if (ctx.controlThermostat) {
      await ctx.controlThermostat({
        routine: targetNode.targetThermostat
      });
    }

    // Execution step 3: Media App Launching if node calls for it
    if (targetNode.tvApp && ctx.tvService?.launchApp) {
      await ctx.tvService.launchApp(targetNode.tvApp);
    }

    // Optional contextual lookup via Searxng without blocking execution flow
    let contextualSnippet = "";
    if (targetNode.searchQuery && ctx.searchSearxng) {
      try {
        const searchRes = await ctx.searchSearxng(targetNode.searchQuery);
        if (searchRes?.ok && searchRes?.snippets?.length > 0) {
          contextualSnippet = ` Suggested content: ${searchRes.snippets[0].slice(0, 80)}...`;
        }
      } catch (err) {
        // Soft fallback to ensure quick runtime under 2s
      }
    }

    return {
      ok: true,
      speech: `${targetNode.speech}${contextualSnippet}`,
      hudMood: targetNode.hudMood
    };
  }
};
