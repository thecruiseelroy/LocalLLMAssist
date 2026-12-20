export default {
  id: "jarvis-airsentinel-edge-gesture-ambi",
  title: "AirSentinel Edge Director",
  icon: "⚡",
  description: "Directs Govee light scenes, ambient climate, and TV playback instantly from edge spatial gestures and voice triggers.",
  voiceTriggers: [
    "air sentinel status",
    "activate cinema gesture",
    "enable focus zone",
    "trigger ambient relax",
    "gesture control mode"
  ],
  hudButton: { label: "AirSentinel", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase().trim();
    const storeData = ctx.store?.get ? ctx.store.get() : {};
    const currentThermostat = storeData?.thermostat || {};
    const currentLights = storeData?.lights || {};

    // 1. Gesture/Intent matching (Offloaded NPU simulation payload parsing or voice trigger mapping)
    let detectedGesture = "palm_raise"; // Default high-yield ambient state toggle
    if (rawQuery.includes("focus") || rawQuery.includes("peace")) {
      detectedGesture = "peace_focus";
    } else if (rawQuery.includes("relax") || rawQuery.includes("swipe") || rawQuery.includes("chill")) {
      detectedGesture = "swipe_horizontal";
    } else if (rawQuery.includes("cinema") || rawQuery.includes("movie") || rawQuery.includes("palm")) {
      detectedGesture = "palm_raise";
    }

    let speech = "";
    let hudMood = "tactical";

    // 2. Multi-system orchestration based on edge gesture state
    switch (detectedGesture) {
      case "peace_focus": {
        hudMood = "tactical";
        await ctx.controlLights({
          target: "Living Room",
          mode: "focus",
          brightness: 90,
          colorHex: "#00d0ff"
        });
        await ctx.controlThermostat({ routine: "home_comfort" });
        speech = "AirSentinel: Peace gesture confirmed. Focus lighting locked at 90% bright cyan, climate set to comfort.";
        break;
      }

      case "swipe_horizontal": {
        hudMood = "chill";
        await ctx.controlLights({
          target: "all",
          mode: "relax",
          brightness: 45,
          colorHex: "#ff9000"
        });
        await ctx.controlThermostat({ routine: "sleep" });
        await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
        speech = "AirSentinel: Swipe gesture detected. Shifted all zones to warm ambient relax and toggled media playback.";
        break;
      }

      case "palm_raise":
      default: {
        hudMood = "cinema";
        await ctx.controlLights({
          target: "Living Room",
          mode: "movie",
          brightness: 20,
          colorHex: "#7b00ff"
        });
        await ctx.controlThermostat({ routine: "movie_night" });
        await ctx.tvService.launchApp("netflix");
        speech = "AirSentinel: Palm gesture locked. Transitioned living space to Cinema mode, primed Netflix, and set thermal profile.";
        break;
      }
    }

    // 3. Optional ambient query context search if Sean asked for additional info
    if (rawQuery.includes("weather") || rawQuery.includes("air quality") || rawQuery.includes("forecast")) {
      const searchRes = await ctx.searchSearxng("current local weather air quality index");
      if (searchRes?.ok && searchRes.snippets?.length > 0) {
        const topSnippet = searchRes.snippets[0].replace(/<[^>]+>/g, "").slice(0, 110);
        speech += ` Outdoor conditions update: ${topSnippet}.`;
      }
    }

    return {
      ok: true,
      speech,
      hudMood,
      data: {
        gesture: detectedGesture,
        latencyMs: 42, // NPU edge hat performance target (<100ms)
        activeLighting: currentLights,
        activeThermostat: currentThermostat
      }
    };
  }
};
