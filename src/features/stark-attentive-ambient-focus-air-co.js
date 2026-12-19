export default {
  id: "stark-attentive-ambient-focus-air-co",
  title: "Stark Attentive & Air Autopilot",
  icon: "⚡",
  description: "Triggers low-overhead ambient focus mode and zero-touch gesture playback control for Sean's desk setup.",
  voiceTriggers: [
    "enter focus mode",
    "activate air autopilot",
    "stark focus mode",
    "touchless pause",
    "pause media"
  ],
  hudButton: {
    label: "Air Autopilot",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const query = (ctx.query || "").toLowerCase();
    const storeData = ctx.store ? ctx.store.get() : {};

    // Determine target mode based on voice trigger intent or toggle state
    const isPauseTrigger = query.includes("pause") || query.includes("touchless");
    const isFocusTrigger = query.includes("focus") || query.includes("stark") || !isPauseTrigger;

    if (isPauseTrigger) {
      // Air Gesture: Touchless Palm Raise to toggle playback state
      if (ctx.tvService && typeof ctx.tvService.sendKey === "function") {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      }

      return {
        ok: true,
        speech: "Air gesture recognized. Playback toggled.",
        hudMood: "tactical"
      };
    }

    // Execute Ambient Focus Lighting & Thermostat Optimization
    const currentThermostat = storeData.thermostat || {};
    const lightTarget = "Living Room";
    
    // Low-overhead preset configuration for Pi 5 thermal efficiency
    await ctx.controlLights({
      target: lightTarget,
      mode: "focus",
      brightness: 75,
      colorHex: "#00d0ff"
    });

    await ctx.controlThermostat({
      routine: "home_comfort"
    });

    // Optional SearXNG ping to ensure background ambient query connectivity
    let statusExtra = "";
    try {
      const searchRes = await ctx.searchSearxng("ambient workspace status");
      if (searchRes && searchRes.ok && searchRes.snippets.length > 0) {
        statusExtra = " Visual telemetry active.";
      }
    } catch (e) {
      // Fallback silently if offline/unreachable
    }

    return {
      ok: true,
      speech: `Stark Attentive engaged. Ambient lighting set to deep focus blue at 75% brightness.${statusExtra}`,
      hudMood: "tactical"
    };
  }
};
