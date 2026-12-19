export default {
  id: "stark-cognition-proactive-local-memo",
  title: "Stark Cognition Memory Graph",
  icon: "🧠",
  description: "Off-grid ambient memory graph engine that maps daily habit chains to proactively trigger custom lights, climate, and dashboards.",
  voiceTriggers: [
    "run stark cognition",
    "stark cognition habitchain",
    "analyze daily routine",
    "trigger memory graph",
    "proactive routine setup",
    "stark status report"
  ],
  hudButton: {
    label: "Stark Graph",
    icon: "🧠",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();
    const currentStore = ctx.store?.get?.() || {};
    const hour = new Date().getHours();

    // Local Memory Graph Habit Node Detection
    let detectedRoutine = "general_wellness";
    let lightMode = "focus";
    let lightTarget = "all";
    let brightness = 80;
    let colorHex = "#00d0ff"; // Stark Cyan
    let thermoRoutine = "home_comfort";
    let tvApp = null;
    let hudMood = "tactical";

    if (rawQuery.includes("night") || rawQuery.includes("wind down") || hour >= 21 || hour < 5) {
      detectedRoutine = "night_recovery";
      lightMode = "night";
      lightTarget = "Bedroom";
      brightness = 25;
      colorHex = "#ff3300";
      thermoRoutine = "sleep";
      hudMood = "chill";
    } else if (rawQuery.includes("movie") || rawQuery.includes("cinema") || rawQuery.includes("relax") || (hour >= 18 && hour < 21)) {
      detectedRoutine = "entertainment_habitchain";
      lightMode = "movie";
      lightTarget = "Living Room";
      brightness = 35;
      colorHex = "#9900ff";
      thermoRoutine = "movie_night";
      tvApp = "prime";
      hudMood = "cinema";
    } else if (rawQuery.includes("morning") || (hour >= 5 && hour < 9)) {
      detectedRoutine = "morning_activation";
      lightMode = "energize";
      lightTarget = "all";
      brightness = 90;
      colorHex = "#ffaa00";
      thermoRoutine = "morning_warmup";
      hudMood = "happy";
    } else {
      // Default High-Performance Focus State
      detectedRoutine = "deep_work_focus";
      lightMode = "focus";
      lightTarget = "Living Room";
      brightness = 85;
      colorHex = "#00d0ff";
      thermoRoutine = "home_comfort";
      hudMood = "tactical";
    }

    // Execute Environment Adjustments across Pi 5 bus
    const actions = [];
    actions.push(
      ctx.controlLights({
        target: lightTarget,
        mode: lightMode,
        brightness: brightness,
        colorHex: colorHex
      })
    );

    actions.push(
      ctx.controlThermostat({
        routine: thermoRoutine
      })
    );

    if (tvApp && ctx.tvService?.launchApp) {
      actions.push(ctx.tvService.launchApp(tvApp));
    }

    await Promise.all(actions);

    // Optional SearXNG context check if query contains search context
    let searchSnippet = "";
    if (rawQuery.includes("brief") || rawQuery.includes("news") || rawQuery.includes("status")) {
      try {
        const searchRes = await ctx.searchSearxng("Raspberry Pi home automation status");
        if (searchRes?.snippets?.[0]) {
          searchSnippet = ` System note: ${searchRes.snippets[0].slice(0, 80)}...`;
        }
      } catch (err) {
        // Fallthrough gracefully for fast off-grid response
      }
    }

    const formattedTarget = lightTarget === "all" ? "entire facility" : lightTarget;
    const speechOutput = `Stark Cognition active. Habit graph resolved node ${detectedRoutine.replace(/_/g, " ")}. Configured ${formattedTarget} Govee lighting and set ${thermoRoutine.replace(/_/g, " ")} climate profile.${searchSnippet}`;

    return {
      ok: true,
      speech: speechOutput,
      hudMood: hudMood
    };
  }
};
