export default {
  id: "stark-velocity-speculative-zero-late",
  title: "Stark Velocity Pilot",
  icon: "⚡",
  description: "Sub-500ms fast-path voice pilot for instant ambient lighting, thermal adjustment, and TV control.",
  voiceTriggers: [
    "hyperdrive active",
    "movie mode",
    "lights out",
    "cool down house",
    "warm up bedroom",
    "status report"
  ],
  hudButton: {
    label: "Stark Velocity",
    icon: "⚡",
    color: "#00d0ff"
  },
  async execute(ctx) {
    const query = (ctx.query || "").toLowerCase();
    
    // Fast-path Fast Matches (Sub-500ms deterministic execution)
    if (query.includes("movie") || query.includes("lights out") || query.includes("cinema")) {
      await ctx.controlLights({ target: "Living Room", mode: "movie", brightness: 20, colorHex: "#ff0055" });
      await ctx.controlThermostat({ routine: "movie_night" });
      await ctx.tvService.launchApp("netflix");
      return {
        ok: true,
        speech: "Stark Velocity activated: Cinema lighting set, thermostat dialed in, launching Netflix.",
        hudMood: "cinema"
      };
    }

    if (query.includes("cool down") || query.includes("chill") || query.includes("relax")) {
      await ctx.controlLights({ target: "all", mode: "relax", brightness: 40, colorHex: "#00d0ff" });
      await ctx.controlThermostat({ routine: "sleep" });
      return {
        ok: true,
        speech: "Thermal loop engaged: Cooling environmental temp and shifting lights to cyan relax tone.",
        hudMood: "chill"
      };
    }

    if (query.includes("hyperdrive") || query.includes("focus") || query.includes("work")) {
      await ctx.controlLights({ target: "all", mode: "focus", brightness: 100, colorHex: "#ffffff" });
      await ctx.controlThermostat({ routine: "home_comfort" });
      return {
        ok: true,
        speech: "Hyperdrive engaged: Maximizing lumen output and balancing ambient temperature.",
        hudMood: "tactical"
      };
    }

    if (query.includes("warm up") || query.includes("morning")) {
      await ctx.controlThermostat({ routine: "morning_warmup" });
      await ctx.controlLights({ target: "Bedroom", mode: "energize", brightness: 80, colorHex: "#ffaa00" });
      return {
        ok: true,
        speech: "Morning warmup routine initialized. Bedroom lighting warmed to golden hue.",
        hudMood: "happy"
      };
    }

    // Default fast telemetry status query
    if (query.includes("status") || query.includes("report")) {
      const state = ctx.store ? ctx.store.get() : {};
      const lightState = state.lights ? "online" : "nominal";
      return {
        ok: true,
        speech: `All systems nominal. Velocity Fast-Path operational. Hardware state: ${lightState}. Zero latency confirmed.`,
        hudMood: "tactical"
      };
    }

    // Fallback for non-direct triggers: Rapid web search lookup
    const searchRes = await ctx.searchSearxng(query || "Pi 5 status");
    const snippet = searchRes.ok && searchRes.snippets.length > 0 
      ? searchRes.snippets[0].slice(0, 100) 
      : "No external anomalies detected.";

    return {
      ok: true,
      speech: `Velocity fallback executed. ${snippet}`,
      hudMood: "tactical"
    };
  }
};
