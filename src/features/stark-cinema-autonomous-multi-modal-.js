export default {
  id: "stark-cinema-autonomous-multi-modal-",
  title: "Stark Cinema Autopilot",
  icon: "🎬",
  description: "Transforms the room into an immersive theater environment with lights, climate, and media orchestration.",
  voiceTriggers: [
    "movie night",
    "stark cinema autopilot",
    "start movie mode",
    "cinema autopilot",
    "set the mood for a movie"
  ],
  hudButton: {
    label: "Stark Cinema",
    icon: "🎬",
    color: "#00d0ff"
  },
  async execute(ctx) {
    // 1. Parallelize room environment control for ultra-fast response (<500ms target)
    const envPromises = [
      ctx.controlLights({
        target: "Living Room",
        mode: "movie",
        brightness: 15,
        colorHex: "#00d0ff"
      }),
      ctx.controlThermostat({
        routine: "movie_night"
      })
    ];

    // 2. Parse request for media target or launch default streaming app
    const query = (ctx.query || "").toLowerCase();
    let selectedApp = "prime";
    let mediaSubject = "";

    if (query.includes("youtube")) {
      selectedApp = "youtube";
    } else if (query.includes("netflix")) {
      selectedApp = "netflix";
    }

    // Extract potential movie/show title if user phrased it as "watch [title]"
    const watchMatch = query.match(/(?:watch|play|put on)\s+(.+)/i);
    if (watchMatch && watchMatch[1]) {
      mediaSubject = watchMatch[1].replace(/(?:on|in)\s+(?:prime|youtube|netflix)/i, "").trim();
    }

    // 3. Launch media app on TV
    const tvPromise = ctx.tvService ? ctx.tvService.launchApp(selectedApp) : Promise.resolve();

    // 4. If a specific title was requested, check SearXNG in parallel for context/info
    let infoSnippet = "";
    if (mediaSubject) {
      try {
        const searchRes = await ctx.searchSearxng(`${mediaSubject} movie release runtime rating`);
        if (searchRes && searchRes.ok && searchRes.snippets && searchRes.snippets.length > 0) {
          infoSnippet = searchRes.snippets[0].slice(0, 120);
        }
      } catch (e) {
        // Fall back gracefully if search is unavailable
      }
    }

    // Await environment and TV setup
    await Promise.allSettled([...envPromises, tvPromise]);

    // Construct spoken confirmation
    let speechText = `Stark Cinema activated. Living room dimmed, climate tuned for movie night, and ${selectedApp.toUpperCase()} launched.`;
    if (mediaSubject) {
      speechText = `Stark Cinema ready for ${mediaSubject}. Environment configured and ${selectedApp.toUpperCase()} launched.`;
    }

    return {
      ok: true,
      speech: speechText,
      hudMood: "cinema"
    };
  }
};
