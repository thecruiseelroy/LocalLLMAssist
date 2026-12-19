export default {
  id: "jarvis-cinesync-context-aware-smart-",
  title: "CineSync Autopilot",
  icon: "🎬",
  description: "Zero-touch cinema autopilot that orchestrates ambient lighting, thermostat, and TV playback states.",
  voiceTriggers: [
    "cinesync movie mode",
    "start movie night",
    "pause cinema",
    "resume movie",
    "stop cinema"
  ],
  hudButton: {
    label: "CineSync",
    icon: "🎬",
    color: "#e50914"
  },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentLights = ctx.store?.get("lights") || {};

    // Determine target state based on voice triggers or context
    const isPause = rawQuery.includes("pause");
    const isStop = rawQuery.includes("stop") || rawQuery.includes("end") || rawQuery.includes("exit");
    const isStart = !isPause && !isStop;

    if (isStop) {
      // Revert home to comfortable ambient state
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 70,
        colorHex: "#ffb74d"
      });

      await ctx.controlThermostat({ routine: "home_comfort" });
      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");

      return {
        ok: true,
        speech: "CineSync deactivated. Returning lights to relaxing warm ambiance and resetting thermostat.",
        hudMood: "chill"
      };
    }

    if (isPause) {
      // Soft intermission lighting for bathroom/snack breaks
      await ctx.controlLights({
        target: "Living Room",
        mode: "relax",
        brightness: 30,
        colorHex: "#ff8c00"
      });

      await ctx.tvService.sendKey("KEY_PLAY_PAUSE");

      return {
        ok: true,
        speech: "Movie paused. Intermission lighting activated at thirty percent brightness.",
        hudMood: "chill"
      };
    }

    // Default or explicit start: Full theater initialization
    let selectedApp = "netflix";
    let matchedTitle = "";

    if (rawQuery.includes("youtube")) {
      selectedApp = "youtube";
    } else if (rawQuery.includes("prime") || rawQuery.includes("amazon")) {
      selectedApp = "prime";
    }

    // Optional quick search check to enrich confirmation speech
    try {
      const searchRes = await ctx.searchSearxng("popular movie releases 2026");
      if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
        matchedTitle = searchRes.snippets[0].substring(0, 45) + "...";
      }
    } catch {
      // Graceful fallback if offline
    }

    // Orchestrate theater environment concurrently
    await Promise.all([
      ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 10,
        colorHex: "#0a0a23"
      }),
      ctx.controlThermostat({ routine: "movie_night" }),
      ctx.tvService.launchApp(selectedApp)
    ]);

    const titleDetail = matchedTitle ? ` Feature ready: ${matchedTitle}` : "";

    return {
      ok: true,
      speech: `CineSync online. Dimming Living Room to movie mode, adjusting climate for movie night, and launching ${selectedApp.toUpperCase()}.${titleDetail}`,
      hudMood: "cinema"
    };
  }
};
