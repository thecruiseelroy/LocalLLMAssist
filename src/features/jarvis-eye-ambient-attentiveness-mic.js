export default {
  id: "jarvis-eye-ambient-attentiveness-mic",
  title: "Jarvis-Eye Focus Engine",
  icon: "👁️",
  description: "Triggers ambient focus or relaxation flow scenes with quick room adaptation and zero thermal overhead.",
  voiceTriggers: [
    "engage focus mode",
    "jarvis eye focus",
    "ambient attentiveness",
    "enter deep flow",
    "pause media focus"
  ],
  hudButton: {
    label: "Jarvis-Eye Flow",
    icon: "👁️",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentState = ctx.store?.get?.() || {};
    const isRelaxing = rawQuery.includes("relax") || rawQuery.includes("chill") || rawQuery.includes("off");

    if (isRelaxing) {
      // Transition to chill mode
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 40,
        colorHex: "#ff9933"
      });
      await ctx.controlThermostat({ routine: "home_comfort" });
      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");

      return {
        ok: true,
        speech: "Ambient eye switched to relax mode. Lighting softened and climate set for comfort.",
        hudMood: "chill"
      };
    }

    // Default: Deep Flow Attentiveness Mode
    await ctx.controlLights({
      target: "all",
      mode: "focus",
      brightness: 85,
      colorHex: "#00d0ff"
    });
    await ctx.controlThermostat({ routine: "home_comfort" });
    await ctx.tvService.sendKey("KEY_MUTE");

    return {
      ok: true,
      speech: "Jarvis-Eye activated. Deep flow lighting set, audio muted, and focus atmosphere engaged.",
      hudMood: "tactical"
    };
  }
};
