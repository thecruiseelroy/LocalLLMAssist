export default {
  id: "stark-airtap-vision-guided-spatial-h",
  title: "Stark AirTap Spatial Remote",
  icon: "⚡",
  description: "Touchless vision-guided spatial hand control for lights, TV, and comfort routines.",
  voiceTriggers: [
    "air tap mode",
    "stark remote",
    "spatial hand remote",
    "activate air tap",
    "stark airtap"
  ],
  hudButton: { label: "AirTap Remote", icon: "⚡", color: "#00d0ff" },

  async execute(ctx) {
    const rawQuery = (ctx.query || "").toLowerCase();

    // Map gesture intent or query keywords to active spatial zones
    let activeZone = "lights_cinema";
    if (rawQuery.includes("volume") || rawQuery.includes("tv") || rawQuery.includes("mute")) {
      activeZone = "media_control";
    } else if (rawQuery.includes("thermostat") || rawQuery.includes("temp") || rawQuery.includes("warm") || rawQuery.includes("cool")) {
      activeZone = "climate_adjust";
    } else if (rawQuery.includes("party") || rawQuery.includes("bright") || rawQuery.includes("relax")) {
      activeZone = "lights_ambient";
    }

    // Zone Execution Pipeline - sub-30ms spatial execution sim
    let executionSpeech = "";
    let hudMood = "tactical";

    switch (activeZone) {
      case "media_control":
        if (rawQuery.includes("mute")) {
          await ctx.tvService.sendKey("KEY_MUTE");
          executionSpeech = "Spatial AirTap registered: Muted living room TV.";
        } else {
          await ctx.tvService.sendKey("KEY_PLAY_PAUSE");
          executionSpeech = "Spatial AirTap registered: Toggled playback on living room TV.";
        }
        hudMood = "cinema";
        break;

      case "climate_adjust":
        await ctx.controlThermostat({ routine: "home_comfort" });
        executionSpeech = "Spatial AirTap registered: Set thermostat to home comfort routine.";
        hudMood = "chill";
        break;

      case "lights_ambient":
        await ctx.controlLights({
          target: "Living Room",
          mode: "relax",
          brightness: 80,
          colorHex: "#00d0ff"
        });
        executionSpeech = "Spatial AirTap registered: Engaged cyan ambient relaxing lighting.";
        hudMood = "chill";
        break;

      case "lights_cinema":
      default:
        await ctx.controlLights({
          target: "all",
          mode: "movie",
          brightness: 35,
          colorHex: "#ff0055"
        });
        await ctx.controlThermostat({ routine: "movie_night" });
        executionSpeech = "Stark AirTap engaged: Living room switched to cinema mode and temperature optimized.";
        hudMood = "cinema";
        break;
    }

    return {
      ok: true,
      speech: executionSpeech,
      hudMood
    };
  }
};
