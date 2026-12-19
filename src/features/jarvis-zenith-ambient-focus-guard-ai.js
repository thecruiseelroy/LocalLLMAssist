export default {
  id: "jarvis-zenith-ambient-focus-guard-ai",
  title: "Zenith Focus & Air Autopilot",
  icon: "⚡",
  description: "Engages ambient focus control, dims workspace lights, silences media, and optimizes climate without thermal overhead.",
  voiceTriggers: [
    "engage focus guard",
    "activate zenith mode",
    "air command mute",
    "zenith focus guard",
    "deep focus autopilot"
  ],
  hudButton: { label: "Zenith Focus", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const isMuteOrDismiss = rawQuery.includes("mute") || rawQuery.includes("dismiss") || rawQuery.includes("air command");
    
    let currentStore = {};
    if (ctx.store && typeof ctx.store.get === "function") {
      currentStore = ctx.store.get() || {};
    }

    if (isMuteOrDismiss) {
      // Air Command Quick Dismiss Routine (Lightweight, instant media silencer)
      if (ctx.tvService && typeof ctx.tvService.sendKey === "function") {
        await ctx.tvService.sendKey("KEY_MUTE");
      }

      return {
        ok: true,
        speech: "Air command received. Ambient media muted, workspace clear.",
        hudMood: "tactical"
      };
    }

    // Full Zenith Ambient Focus Guard Activation
    // 1. Set lights to focused, high-productivity cool blue tone
    if (typeof ctx.controlLights === "function") {
      await ctx.controlLights({
        target: "all",
        mode: "focus",
        brightness: 75,
        colorHex: "#00d0ff"
      });
    }

    // 2. Adjust climate control to optimal home comfort focus state
    if (typeof ctx.controlThermostat === "function") {
      await ctx.controlThermostat({
        routine: "home_comfort"
      });
    }

    // 3. Pause media if playing to ensure zero distractions
    if (ctx.tvService && typeof ctx.tvService.sendKey === "function") {
      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
    }

    // 4. Optionally fetch quick news or focus topic context if query specified a subject
    let extraContextSnippet = "";
    if (rawQuery.includes("about") || rawQuery.includes("on")) {
      const topic = rawQuery.replace(/.*(about|on)\s+/, "").trim();
      if (topic && typeof ctx.searchSearxng === "function") {
        try {
          const searchRes = await ctx.searchSearxng(topic);
          if (searchRes && searchRes.ok && Array.isArray(searchRes.snippets) && searchRes.snippets.length > 0) {
            extraContextSnippet = ` Reference data for ${topic} loaded.`;
          }
        } catch (e) {
          // Non-blocking resilience
        }
      }
    }

    const modeState = currentStore.focusActive ? "refreshed" : "activated";

    return {
      ok: true,
      speech: `Zenith Focus Guard ${modeState}. Workspace lighting tuned to 75% focus cyan, media paused, climate optimized.${extraContextSnippet}`,
      hudMood: "tactical"
    };
  }
};
