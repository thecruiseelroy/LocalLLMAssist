export default {
  id: "jarvis-airtactician-spatial-gesture-",
  title: "AirTactician Gestures",
  icon: "⚡",
  description: "Tracks spatial gesture triggers to silently adjust Govee lights, thermostat, and TV media.",
  voiceTriggers: [
    "air tactician mode",
    "activate air tactician",
    "gesture mode focus",
    "silent tactical override",
    "mute gesture",
    "spatial command focus"
  ],
  hudButton: {
    label: "AirTactician",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const storeState = ctx.store?.get?.() || {};
    const isMuteOrPause = rawQuery.includes("mute") || rawQuery.includes("pause") || rawQuery.includes("silent");
    const isRelaxMode = rawQuery.includes("chill") || rawQuery.includes("relax") || rawQuery.includes("night");

    let speechText = "";
    let hudMood = "tactical";

    if (isMuteOrPause) {
      if (ctx.tvService?.sendKey) {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      }
      await ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 25,
        colorHex: "#00d0ff"
      });
      speechText = "Gesture recognized: AirTactician muted media playback and dimmed living room lighting.";
      hudMood = "cinema";
    } else if (isRelaxMode) {
      await ctx.controlLights({
        target: "all",
        mode: "relax",
        brightness: 40,
        colorHex: "#ffb74d"
      });
      await ctx.controlThermostat({ routine: "home_comfort" });
      speechText = "Gesture recognized: Ambient relaxation sequence activated across all sectors.";
      hudMood = "chill";
    } else {
      await ctx.controlLights({
        target: "all",
        mode: "focus",
        brightness: 90,
        colorHex: "#00d0ff"
      });
      await ctx.controlThermostat({ routine: "morning_warmup" });
      speechText = "AirTactician spatial engine active. Zero-latency tactical environment engage.";
      hudMood = "tactical";
    }

    return {
      ok: true,
      speech: speechText,
      hudMood: hudMood
    };
  }
};
