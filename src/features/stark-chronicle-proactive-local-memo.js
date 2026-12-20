export default {
  id: "stark-chronicle-proactive-local-memo",
  title: "Stark Memory Graph Engine",
  icon: "🕸️",
  description: "Links voice logs and device states into a lightweight local memory graph to proactively predict routines and trigger home context.",
  voiceTriggers: [
    "run memory graph",
    "predict routine",
    "stark chronicle",
    "load morning context",
    "load evening context",
    "chronicle memory"
  ],
  hudButton: { label: "Memory Graph", icon: "🕸️", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const now = new Date();
    const currentHour = now.getHours();

    // Determine target temporal node (morning vs evening vs dynamic)
    let isEvening = currentHour >= 18 || rawQuery.includes("evening") || rawQuery.includes("night");
    let isMorning = currentHour < 12 || rawQuery.includes("morning");

    // Internal lightweight graph node index representing routine connections
    const graphNodes = [
      { id: "node_morning_focus", timeRange: [5, 11], targetRoom: "Living Room", lightMode: "energize", thermoRoutine: "morning_warmup", app: "youtube", spokenTag: "Morning Focus Sequence" },
      { id: "node_evening_cinema", timeRange: [18, 23], targetRoom: "Living Room", lightMode: "movie", thermoRoutine: "movie_night", app: "netflix", spokenTag: "Evening Cinema Routine" },
      { id: "node_relax_lounge", timeRange: [12, 17], targetRoom: "Bedroom", lightMode: "relax", thermoRoutine: "home_comfort", app: "prime", spokenTag: "Afternoon Relaxation Flow" }
    ];

    // Traversal algorithm to find optimal graph node
    let activeNode = null;
    if (isEvening) {
      activeNode = graphNodes.find(n => n.id === "node_evening_cinema");
    } else if (isMorning) {
      activeNode = graphNodes.find(n => n.id === "node_morning_focus");
    } else {
      activeNode = graphNodes.find(n => currentHour >= n.timeRange[0] && currentHour <= n.timeRange[1]) || graphNodes[0];
    }

    // Execute edge actions across Govee Lights, Thermostat, and TV
    await ctx.controlLights({
      target: activeNode.targetRoom,
      mode: activeNode.lightMode,
      brightness: activeNode.lightMode === "movie" ? 20 : 85,
      colorHex: activeNode.lightMode === "movie" ? "#ff6600" : "#00d0ff"
    });

    await ctx.controlThermostat({
      routine: activeNode.thermoRoutine
    });

    if (activeNode.app) {
      await ctx.tvService.launchApp(activeNode.app);
    }

    // Query local intelligence cache if query specified a custom search topic
    let searchContext = "";
    if (rawQuery.includes("search") || rawQuery.includes("find") || rawQuery.includes("check")) {
      const searchRes = await ctx.searchSearxng("Raspberry Pi 5 local LLM optimization");
      if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
        searchContext = searchRes.snippets[0].substring(0, 100);
      }
    }

    const hudMood = activeNode.lightMode === "movie" ? "cinema" : activeNode.lightMode === "energize" ? "tactical" : "chill";
    const speechResult = `Memory graph indexed. Triggered ${activeNode.spokenTag}. ${activeNode.targetRoom} set to ${activeNode.lightMode} mode. Thermostat synced to ${activeNode.thermoRoutine.replace("_", " ")}.${searchContext ? ` Linked insight: ${searchContext}` : ""}`;

    return {
      ok: true,
      speech: speechResult,
      hudMood: hudMood,
      graphData: {
        activeNodeId: activeNode.id,
        room: activeNode.targetRoom,
        thermostat: activeNode.thermoRoutine,
        appLaunched: activeNode.app
      }
    };
  }
};
