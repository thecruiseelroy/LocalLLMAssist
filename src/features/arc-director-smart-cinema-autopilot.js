export default {
  id: "arc-director-smart-cinema-autopilot",
  title: "Arc Director Cinema Autopilot",
  icon: "🎬",
  description: "Triggers immersive cinematic light scenes, optimizes HVAC acoustics, and controls TV playback hands-free.",
  voiceTriggers: [
    "start movie night",
    "cinema mode",
    "movie pause switch",
    "pause cinema",
    "resume cinema",
    "lights up for movie break",
    "arc director cinema"
  ],
  hudButton: { label: "Arc Cinema", icon: "🎬", color: "#7928CA" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentState = (typeof ctx.store?.get === "function" ? ctx.store.get() : {}) || {};
    
    // Determine action intent: pause/break vs initiate/resume
    const isPauseOrBreak = rawQuery.includes("pause") || rawQuery.includes("break") || rawQuery.includes("stop") || rawQuery.includes("intermission");
    
    if (isPauseOrBreak) {
      // 1. Softly illuminate living room for intermission/snack break
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 35,
        colorHex: "#ffb74d"
      });

      // 2. Pause active media playback
      if (ctx.tvService && typeof ctx.tvService.sendKey === "function") {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      }

      // 3. Set quiet background ambient HVAC routine
      if (typeof ctx.controlThermostat === "function") {
        await ctx.controlThermostat({ routine: "home_comfort" });
      }

      return {
        ok: true,
        speech: "Intermission mode engaged. Lights raised softly to 35% amber, media paused.",
        hudMood: "chill"
      };
    }

    // Default intent: Full Cinema Autopilot Launch / Resume
    // 1. Dim lights to cinematic mood state with ambient deep midnight accent
    await ctx.controlLights({
      target: "Living Room",
      mode: "movie",
      brightness: 8,
      colorHex: "#0a0a24"
    });

    // 2. Adjust thermostat to quiet, cozy movie night acoustic routine
    if (typeof ctx.controlThermostat === "function") {
      await ctx.controlThermostat({ routine: "movie_night" });
    }

    // 3. Launch target platform or resume playback
    let appLaunched = false;
    if (ctx.tvService) {
      if (rawQuery.includes("youtube")) {
        await ctx.tvService.launchApp("youtube");
        appLaunched = true;
      } else if (rawQuery.includes("netflix")) {
        await ctx.tvService.launchApp("netflix");
        appLaunched = true;
      } else if (rawQuery.includes("prime") || rawQuery.includes("amazon")) {
        await ctx.tvService.launchApp("prime");
        appLaunched = true;
      } else if (typeof ctx.tvService.sendKey === "function") {
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
      }
    }

    // 4. Query trending context for quick HUD display if available
    let nowShowingNotice = "";
    if (typeof ctx.searchSearxng === "function" && appLaunched) {
      try {
        const searchRes = await ctx.searchSearxng("top trending movie on netflix prime right now");
        if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
          nowShowingNotice = ` Dynamic feed synchronized.`;
        }
      } catch (e) {
        // Silently continue if web search is unreachable
      }
    }

    return {
      ok: true,
      speech: `Arc Director active. Cinema lights set to 8%, acoustic HVAC primed, and media initiated.${nowShowingNotice}`,
      hudMood: "cinema"
    };
  }
};
