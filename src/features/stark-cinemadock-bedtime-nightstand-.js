export default {
  id: "stark-cinemadock-bedtime-nightstand-",
  title: "Stark CinemaDock",
  icon: "🌙",
  description: "Triggers nightstand cinema mode, sets sleep climate, and dims Govee bedroom lights upon night docking.",
  voiceTriggers: [
    "dock phone bedtime",
    "stark cinema dock",
    "activate nightstand mode",
    "bedtime cinema dock"
  ],
  hudButton: {
    label: "CinemaDock",
    icon: "🌙",
    color: "#ff8c00"
  },
  async execute(ctx) {
    // 1. Control Govee lights: warm night glow, dimmed to minimal level
    await ctx.controlLights({
      target: "Bedroom",
      mode: "night",
      brightness: 12,
      colorHex: "#ff8c00"
    });

    // 2. Set Nest Thermostat sleep climate routine
    await ctx.controlThermostat({
      routine: "sleep"
    });

    // 3. Launch evening relaxation streaming on Prime Video
    await ctx.tvService.launchApp("prime");

    // 4. Fetch low-key relaxing evening bedtime news/trivia overview
    let newsSnippet = "";
    try {
      const searchRes = await ctx.searchSearxng("quiet evening relaxing sleep headlines");
      if (searchRes && searchRes.snippets && searchRes.snippets.length > 0) {
        newsSnippet = searchRes.snippets[0].slice(0, 80) + "...";
      }
    } catch (e) {
      // Graceful fallback if search fails
    }

    const speechText = newsSnippet
      ? `CinemaDock engaged, Sean. Bedroom lights dimmed, Nest set to sleep, and Prime Video ready. Evening briefing: ${newsSnippet}`
      : "CinemaDock engaged, Sean. Bedroom lights dimmed to warm amber, Nest sleep routine active, and Prime Video launched.";

    return {
      ok: true,
      speech: speechText,
      hudMood: "cinema"
    };
  }
};
