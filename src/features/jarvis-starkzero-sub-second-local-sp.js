export default {
  id: "jarvis-starkzero-sub-second-local-sp",
  title: "Jarvis StarkZero Director",
  icon: "⚡",
  description: "Sub-second speculative voice director delivering instant Stark-HUD light pulses and low-latency TV control on Pi 5.",
  voiceTriggers: [
    "jarvis initiate stark zero",
    "stark zero mode",
    "jarvis fast response",
    "sub second director"
  ],
  hudButton: { label: "StarkZero Director", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    
    // 1. Speculative Action Intent Pipeline
    let lightMode = "focus";
    let targetArea = "all";
    let hexColor = "#00d0ff";
    let brightness = 90;
    let tvAction = null;
    let tvApp = null;
    let thermoRoutine = "home_comfort";
    let hudMood = "tactical";
    let speechReply = "StarkZero director engaged. Systems operating at peak sub-second latency.";

    if (rawQuery.includes("cinema") || rawQuery.includes("movie") || rawQuery.includes("film")) {
      lightMode = "movie";
      targetArea = "Living Room";
      hexColor = "#1a0b36";
      brightness = 20;
      tvApp = "netflix";
      thermoRoutine = "movie_night";
      hudMood = "cinema";
      speechReply = "Initiating StarkZero Cinema Protocol. Dimming ambient lighting and launching media console.";
    } else if (rawQuery.includes("party") || rawQuery.includes("hype") || rawQuery.includes("music")) {
      lightMode = "party";
      targetArea = "all";
      hexColor = "#ff0055";
      brightness = 100;
      tvApp = "youtube";
      hudMood = "happy";
      speechReply = "StarkZero Party Protocol online. Lighting synced to high-energy visual spectra.";
    } else if (rawQuery.includes("relax") || rawQuery.includes("chill") || rawQuery.includes("sleep")) {
      lightMode = "relax";
      targetArea = "Bedroom";
      hexColor = "#ffaa44";
      brightness = 35;
      thermoRoutine = "sleep";
      hudMood = "chill";
      speechReply = "StarkZero relaxed environment engaged. Thermal and lighting parameters calibrated for rest.";
    } else if (rawQuery.includes("search") || rawQuery.includes("lookup") || rawQuery.includes("who is")) {
      const cleanQuery = rawQuery.replace(/jarvis|starkzero|search|lookup|who is/gi, "").trim();
      if (cleanQuery && ctx.searchSearxng) {
        const searchRes = await ctx.searchSearxng(cleanQuery);
        if (searchRes && searchRes.ok && searchRes.snippets?.length > 0) {
          speechReply = `StarkZero telemetry telemetry: ${searchRes.snippets[0].slice(0, 140)}`;
        } else {
          speechReply = `Searched telemetry for ${cleanQuery}, zero speculative matches returned.`;
        }
      }
    }

    // 2. Parallel Hardware Dispatch (Zero-latency execution on Pi 5)
    const hardwarePromises = [
      ctx.controlLights({
        target: targetArea,
        mode: lightMode,
        brightness: brightness,
        colorHex: hexColor
      }),
      ctx.controlThermostat({
        routine: thermoRoutine
      })
    ];

    if (tvApp && ctx.tvService?.launchApp) {
      hardwarePromises.push(ctx.tvService.launchApp(tvApp));
    } else if (tvAction && ctx.tvService?.sendKey) {
      hardwarePromises.push(ctx.tvService.sendKey(tvAction));
    }

    // Execute concurrently for true sub-second response
    await Promise.allSettled(hardwarePromises);

    // 3. Return Instant Feedback Payload
    return {
      ok: true,
      speech: speechReply,
      hudMood: hudMood
    };
  }
};
