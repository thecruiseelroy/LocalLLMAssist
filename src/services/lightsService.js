import dgram from "node:dgram";
import crypto from "node:crypto";
import { store } from "../store.js";

const MULTICAST_ADDR = "239.255.255.250";
const PORT_SCAN_SEND = 4001;
const PORT_LISTEN = 4002;
const PORT_CONTROL = 4003;
const GOVEE_CLOUD_BASE = "https://openapi.api.govee.com/router/api/v1";

export const LIGHTING_MODES = [
  {
    id: "early_morning",
    displayName: "Early Morning",
    shortLabel: "EARLY AM",
    description: "Gentle dim warm sunrise glow (15%, 2200K)",
    spec: { label: "Early Morning", isKelvin: true, r: 0, g: 0, b: 0, kelvin: 2200, suggestedBrightness: 15 },
    badgeColorHex: "#FFB74D",
  },
  {
    id: "full_bright",
    displayName: "100% Bright",
    shortLabel: "100%",
    description: "Crisp maximum illumination (100%, 5000K)",
    spec: { label: "100% Bright", isKelvin: true, r: 0, g: 0, b: 0, kelvin: 5000, suggestedBrightness: 100 },
    badgeColorHex: "#FFFFFF",
  },
  {
    id: "mood_lighting",
    displayName: "Mood Lighting",
    shortLabel: "MOOD",
    description: "Cozy amber sunset ambience (35%)",
    spec: { label: "Mood Lighting", isKelvin: false, r: 255, g: 110, b: 25, kelvin: 0, suggestedBrightness: 35 },
    badgeColorHex: "#FF6E19",
  },
  {
    id: "movie_mode",
    displayName: "Movie Mode",
    shortLabel: "MOVIE",
    description: "Low-glare cinema indigo glow (12%)",
    spec: { label: "Movie Mode", isKelvin: false, r: 80, g: 40, b: 175, kelvin: 0, suggestedBrightness: 12 },
    badgeColorHex: "#6B3FD6",
  },
  {
    id: "cyber_cyan",
    displayName: "Jarvis Cyan",
    shortLabel: "JARVIS",
    description: "Signature Stark HUD neon cyan (75%)",
    spec: { label: "Jarvis Cyan", isKelvin: false, r: 0, g: 240, b: 255, kelvin: 0, suggestedBrightness: 75 },
    badgeColorHex: "#00F0FF",
  },
  {
    id: "warm_white",
    displayName: "Warm White",
    shortLabel: "WARM",
    description: "Relaxing evening warm white (65%, 2700K)",
    spec: { label: "Warm White", isKelvin: true, r: 0, g: 0, b: 0, kelvin: 2700, suggestedBrightness: 65 },
    badgeColorHex: "#FFD699",
  },
  {
    id: "daylight",
    displayName: "Daylight",
    shortLabel: "DAYLIGHT",
    description: "Clean neutral daylight (85%, 6500K)",
    spec: { label: "Daylight", isKelvin: true, r: 0, g: 0, b: 0, kelvin: 6500, suggestedBrightness: 85 },
    badgeColorHex: "#E3F2FD",
  },
  {
    id: "nightlight",
    displayName: "Nightlight",
    shortLabel: "NIGHT",
    description: "Ultra-dim zero-blue sleep glow (5%)",
    spec: { label: "Nightlight", isKelvin: false, r: 255, g: 55, b: 10, kelvin: 0, suggestedBrightness: 5 },
    badgeColorHex: "#FF370A",
  },
];

const COLOR_MAP = {
  "warm white": { label: "Warm White", isKelvin: true, kelvin: 2700, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  warm: { label: "Warm White", isKelvin: true, kelvin: 2700, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  "soft white": { label: "Soft White", isKelvin: true, kelvin: 2700, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  candlelight: { label: "Candlelight", isKelvin: true, kelvin: 2000, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  "neutral white": { label: "Neutral White", isKelvin: true, kelvin: 4000, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  white: { label: "White", isKelvin: true, kelvin: 4500, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  "cool white": { label: "Cool White", isKelvin: true, kelvin: 6000, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  daylight: { label: "Daylight", isKelvin: true, kelvin: 6500, r: 0, g: 0, b: 0, suggestedBrightness: -1 },
  red: { label: "Red", isKelvin: false, r: 255, g: 0, b: 0, kelvin: 0, suggestedBrightness: -1 },
  crimson: { label: "Crimson", isKelvin: false, r: 220, g: 20, b: 60, kelvin: 0, suggestedBrightness: -1 },
  orange: { label: "Orange", isKelvin: false, r: 255, g: 100, b: 0, kelvin: 0, suggestedBrightness: -1 },
  amber: { label: "Amber", isKelvin: false, r: 255, g: 130, b: 20, kelvin: 0, suggestedBrightness: -1 },
  gold: { label: "Gold", isKelvin: false, r: 255, g: 190, b: 25, kelvin: 0, suggestedBrightness: -1 },
  yellow: { label: "Yellow", isKelvin: false, r: 255, g: 220, b: 0, kelvin: 0, suggestedBrightness: -1 },
  green: { label: "Green", isKelvin: false, r: 0, g: 255, b: 64, kelvin: 0, suggestedBrightness: -1 },
  emerald: { label: "Emerald", isKelvin: false, r: 0, g: 200, b: 83, kelvin: 0, suggestedBrightness: -1 },
  mint: { label: "Mint", isKelvin: false, r: 64, g: 255, b: 180, kelvin: 0, suggestedBrightness: -1 },
  teal: { label: "Teal", isKelvin: false, r: 0, g: 180, b: 180, kelvin: 0, suggestedBrightness: -1 },
  cyan: { label: "Cyan", isKelvin: false, r: 0, g: 240, b: 255, kelvin: 0, suggestedBrightness: -1 },
  jarvis: { label: "Jarvis Cyan", isKelvin: false, r: 0, g: 240, b: 255, kelvin: 0, suggestedBrightness: -1 },
  blue: { label: "Blue", isKelvin: false, r: 0, g: 80, b: 255, kelvin: 0, suggestedBrightness: -1 },
  "ice blue": { label: "Ice Blue", isKelvin: false, r: 100, g: 200, b: 255, kelvin: 0, suggestedBrightness: -1 },
  indigo: { label: "Indigo", isKelvin: false, r: 75, g: 0, b: 180, kelvin: 0, suggestedBrightness: -1 },
  purple: { label: "Purple", isKelvin: false, r: 160, g: 32, b: 240, kelvin: 0, suggestedBrightness: -1 },
  magenta: { label: "Magenta", isKelvin: false, r: 255, g: 0, b: 180, kelvin: 0, suggestedBrightness: -1 },
  pink: { label: "Pink", isKelvin: false, r: 255, g: 80, b: 170, kelvin: 0, suggestedBrightness: -1 },
  "hot pink": { label: "Hot Pink", isKelvin: false, r: 255, g: 20, b: 147, kelvin: 0, suggestedBrightness: -1 },
  rose: { label: "Rose", isKelvin: false, r: 255, g: 60, b: 120, kelvin: 0, suggestedBrightness: -1 },
  coral: { label: "Coral", isKelvin: false, r: 255, g: 95, b: 80, kelvin: 0, suggestedBrightness: -1 },
  sunset: { label: "Sunset", isKelvin: false, r: 255, g: 85, b: 25, kelvin: 0, suggestedBrightness: -1 },
  lime: { label: "Lime", isKelvin: false, r: 150, g: 255, b: 0, kelvin: 0, suggestedBrightness: -1 },
  forest: { label: "Forest", isKelvin: false, r: 20, g: 160, b: 60, kelvin: 0, suggestedBrightness: -1 },
  turquoise: { label: "Turquoise", isKelvin: false, r: 48, g: 213, b: 200, kelvin: 0, suggestedBrightness: -1 },
  ocean: { label: "Ocean", isKelvin: false, r: 0, g: 130, b: 255, kelvin: 0, suggestedBrightness: -1 },
  "sky blue": { label: "Sky Blue", isKelvin: false, r: 80, g: 190, b: 255, kelvin: 0, suggestedBrightness: -1 },
  navy: { label: "Navy", isKelvin: false, r: 15, g: 35, b: 180, kelvin: 0, suggestedBrightness: -1 },
  violet: { label: "Violet", isKelvin: false, r: 140, g: 0, b: 255, kelvin: 0, suggestedBrightness: -1 },
  lavender: { label: "Lavender", isKelvin: false, r: 180, g: 130, b: 255, kelvin: 0, suggestedBrightness: -1 },
};

export function describeLightsStatus(target = "all") {
  const lights = store.get().lights || [];
  const t = String(target || "all").toLowerCase();
  const matched =
    t === "all"
      ? lights
      : lights.filter(
          (l) =>
            String(l.roomName || "").toLowerCase().includes(t) ||
            String(l.name || "").toLowerCase().includes(t)
        );
  const list = matched.length ? matched : lights;
  if (!list.length) return "No lights are configured yet.";
  const onList = list.filter((l) => l.on);
  if (!onList.length) return `${target === "all" ? "All" : target} lights are currently off.`;
  const sample = onList[0];
  const colorDesc = sample.colorName || sample.colorHex || "Warm White";
  const pct = typeof sample.brightness === "number" ? `${sample.brightness}%` : "on";
  return `${target === "all" ? "Your" : target} lights are on — ${colorDesc} at ${pct} brightness.`;
}

export function resolveMode(input) {
  if (!input) return null;
  const modes = typeof LIGHTING_MODES !== "undefined" ? LIGHTING_MODES : [];
  const norm = String(input).toLowerCase().trim().replace(/[_-]/g, " ");

  if (/early (morning|am)|sunrise|morning/.test(norm)) {
    return modes[0] || null;
  }
  if (/full bright|100%|100 percent|max bright|^bright$|^full$/.test(norm)) {
    return modes[1] || null;
  }
  if (/mood|cozy|chill|ambient|romantic/.test(norm)) {
    return modes[2] || null;
  }
  if (/movie|cinema|theater|theatre/.test(norm)) {
    return modes[3] || null;
  }
  if (/cyber|jarvis|stark|arc reactor/.test(norm)) {
    return modes[4] || null;
  }
  if (/nightlight|night light|night mode|bedtime/.test(norm)) {
    return modes[7] || null;
  }
  if (norm === "warm white" || norm === "warm mode") return modes[5] || null;
  if (norm === "daylight" || norm === "daylight mode" || norm === "focus") return modes[6] || null;

  return modes.find((m) => m && (m.id === input || (m.displayName && String(m.displayName).toLowerCase() === norm))) || null;
}

export function resolveColorOrMode(input) {
  if (!input) return null;
  const trimmed = String(input).trim();
  if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
    const hex = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
    return {
      label: `#${hex.toUpperCase()}`,
      isKelvin: false,
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      kelvin: 0,
      suggestedBrightness: -1,
    };
  }
  const mode = resolveMode(trimmed);
  if (mode) return mode.spec;
  const lower = trimmed.toLowerCase();
  if (COLOR_MAP[lower]) return COLOR_MAP[lower];
  for (const [key, spec] of Object.entries(COLOR_MAP)) {
    if (lower.includes(key)) return spec;
  }
  return null;
}

function sendUdpJson(ip, payloadObj) {
  return new Promise((resolve) => {
    if (!ip) return resolve(false);
    const sock = dgram.createSocket("udp4");
    const buf = Buffer.from(JSON.stringify(payloadObj));
    sock.send(buf, 0, buf.length, PORT_CONTROL, ip, (err) => {
      try {
        sock.close();
      } catch {}
      resolve(!err);
    });
  });
}

async function sendCloudCapability(apiKey, light, type, instance, value) {
  if (!apiKey) return false;
  try {
    const resp = await fetch(`${GOVEE_CLOUD_BASE}/device/control`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Govee-API-Key": apiKey.trim(),
      },
      body: JSON.stringify({
        requestId: crypto.randomUUID(),
        payload: {
          sku: light.sku || "H6008",
          device: light.deviceId,
          capability: { type, instance, value },
        },
      }),
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function findTargetLights(target = "all") {
  const lights = store.get().lights;
  const norm = String(target || "all").toLowerCase().trim();
  if (!norm || norm === "all") return lights;
  if (norm.includes("living") || norm.includes("hall")) {
    return lights.filter((l) => l.roomName.toLowerCase().includes("living") || l.name.toLowerCase().includes("hall"));
  }
  if (norm.includes("bed")) {
    return lights.filter((l) => l.roomName.toLowerCase().includes("bed") || l.name.toLowerCase().includes("bed"));
  }
  const exact = lights.filter(
    (l) => l.name.toLowerCase().includes(norm) || l.roomName.toLowerCase().includes(norm)
  );
  return exact.length ? exact : lights;
}

export async function scanLanLights(timeoutMs = 2000) {
  const discovered = [];
  const listener = dgram.createSocket({ type: "udp4", reuseAddr: true });
  try {
    await new Promise((resolve) => listener.bind(PORT_LISTEN, resolve));
    listener.on("message", (msg, rinfo) => {
      try {
        const json = JSON.parse(msg.toString("utf8"));
        const data = json?.msg?.data;
        if (data?.device) {
          discovered.push({
            ip: data.ip || rinfo.address,
            deviceId: data.device,
            sku: data.sku || "H6008",
          });
        }
      } catch {}
    });

    const sender = dgram.createSocket("udp4");
    const scanPayload = Buffer.from(JSON.stringify({ msg: { cmd: "scan", data: { account_topic: "reserve" } } }));
    sender.send(scanPayload, 0, scanPayload.length, PORT_SCAN_SEND, MULTICAST_ADDR, () => {
      try {
        sender.close();
      } catch {}
    });

    await new Promise((r) => setTimeout(r, timeoutMs));
  } catch {
    // Port 4002 might already be bound on host; ignore gracefully
  } finally {
    try {
      listener.close();
    } catch {}
  }

  if (discovered.length > 0) {
    const lights = store.get().lights;
    for (const d of discovered) {
      const existing = lights.find(
        (l) => l.deviceId.toLowerCase() === d.deviceId.toLowerCase() || l.mac.toLowerCase() === d.deviceId.toLowerCase()
      );
      if (existing) {
        existing.ipAddress = d.ip;
      } else {
        lights.push({
          deviceId: d.deviceId,
          mac: d.deviceId,
          sku: d.sku,
          name: `Govee ${d.sku}`,
          roomName: "Living Room",
          ipAddress: d.ip,
          on: false,
          brightness: 100,
          colorHex: "#FFFFFF",
        });
      }
    }
    store.save();
  }
  return { discoveredCount: discovered.length, lights: store.get().lights };
}

function rgbToHex(r, g, b) {
  const clamp = (n) => Math.max(0, Math.min(255, Math.round(n) | 0));
  return "#" + ((1 << 24) + (clamp(r) << 16) + (clamp(g) << 8) + clamp(b)).toString(16).slice(1).toUpperCase();
}

export async function controlLights({ target = "all", power, brightness, color, colorTemp, mode }) {
  const targets = findTargetLights(target);
  const apiKey = store.get().settings.goveeApiKey;
  let summary = "";

  const applyToBulb = async (light, op) => {
    let ok = false;
    if (light.ipAddress) {
      ok = await sendUdpJson(light.ipAddress, op.lanPayload);
    }
    if (!ok && apiKey) {
      ok = await sendCloudCapability(apiKey, light, op.cloudType, op.cloudInstance, op.cloudValue);
    }
    return ok;
  };

  if (power === "off") {
    await Promise.all(
      targets.map(async (light) => {
        light.on = false;
        await applyToBulb(light, {
          lanPayload: { msg: { cmd: "turn", data: { value: 0 } } },
          cloudType: "devices.capabilities.on_off",
          cloudInstance: "powerSwitch",
          cloudValue: 0,
        });
      })
    );
    summary = `${target} Lights OFF`;
    store.save();
    return { success: true, summary, lights: store.get().lights };
  }

  let spec = null;
  if (mode) {
    const resolved = resolveMode(mode);
    if (resolved) {
      spec = resolved.spec;
      summary = `${target} // ${resolved.displayName}`;
    }
  } else if (color) {
    spec = resolveColorOrMode(color);
    if (spec) summary = `${target} // ${spec.label}`;
  } else if (colorTemp >= 2000 && colorTemp <= 9000) {
    spec = { label: `${colorTemp}K`, isKelvin: true, kelvin: colorTemp, r: 0, g: 0, b: 0, suggestedBrightness: -1 };
    summary = `${target} // ${colorTemp}K`;
  }

  const targetBrightness =
    brightness >= 1 && brightness <= 100
      ? Math.round(brightness)
      : spec && spec.suggestedBrightness > 0
      ? spec.suggestedBrightness
      : null;

  await Promise.all(
    targets.map(async (light) => {
      light.on = true;
      await applyToBulb(light, {
        lanPayload: { msg: { cmd: "turn", data: { value: 1 } } },
        cloudType: "devices.capabilities.on_off",
        cloudInstance: "powerSwitch",
        cloudValue: 1,
      });

      if (spec) {
        light.colorName = spec.label;
        if (spec.isKelvin) {
          light.colorHex = spec.kelvin >= 5500 ? "#E3F2FD" : "#FFD699";
          await applyToBulb(light, {
            lanPayload: { msg: { cmd: "colorwc", data: { color: { r: 0, g: 0, b: 0 }, colorTemInKelvin: spec.kelvin } } },
            cloudType: "devices.capabilities.color_setting",
            cloudInstance: "colorTemperatureK",
            cloudValue: spec.kelvin,
          });
        } else {
          light.colorHex = rgbToHex(spec.r, spec.g, spec.b);
          const rgbInt = ((spec.r & 0xff) << 16) | ((spec.g & 0xff) << 8) | (spec.b & 0xff);
          await applyToBulb(light, {
            lanPayload: {
              msg: { cmd: "colorwc", data: { color: { r: spec.r, g: spec.g, b: spec.b }, colorTemInKelvin: 0 } },
            },
            cloudType: "devices.capabilities.color_setting",
            cloudInstance: "colorRgb",
            cloudValue: rgbInt,
          });
        }
      }

      if (targetBrightness !== null) {
        light.brightness = targetBrightness;
        await applyToBulb(light, {
          lanPayload: { msg: { cmd: "brightness", data: { value: targetBrightness } } },
          cloudType: "devices.capabilities.range",
          cloudInstance: "brightness",
          cloudValue: targetBrightness,
        });
      }
    })
  );

  if (!summary) {
    summary = targetBrightness !== null ? `${target} // ${targetBrightness}%` : `${target} Lights ON`;
  }
  store.save();
  return { success: true, summary, lights: store.get().lights };
}
