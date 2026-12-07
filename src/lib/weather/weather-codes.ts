// WMO weather interpretation codes, as used by Open-Meteo.

export type IconKind = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "showers" | "storm" | "unknown";

export function describeCode(code: number | null): { label: string; icon: IconKind } {
  if (code === null) return { label: "Not available", icon: "unknown" };
  if (code === 0) return { label: "Clear sky", icon: "clear" };
  if (code === 1) return { label: "Mainly clear", icon: "clear" };
  if (code === 2) return { label: "Partly cloudy", icon: "partly" };
  if (code === 3) return { label: "Cloudy", icon: "cloudy" };
  if (code === 45 || code === 48) return { label: "Fog / low cloud", icon: "fog" };
  if (code >= 51 && code <= 57) return { label: code === 55 ? "Heavy drizzle" : "Drizzle", icon: "drizzle" };
  if (code === 61) return { label: "Light rain", icon: "rain" };
  if (code === 63) return { label: "Rain", icon: "rain" };
  if (code === 65) return { label: "Heavy rain", icon: "rain" };
  if (code === 66 || code === 67) return { label: "Rain", icon: "rain" };
  if (code === 80) return { label: "Light showers", icon: "showers" };
  if (code === 81) return { label: "Showers", icon: "showers" };
  if (code === 82) return { label: "Heavy showers", icon: "showers" };
  if (code === 95) return { label: "Thunderstorms", icon: "storm" };
  if (code === 96 || code === 99) return { label: "Thunderstorms", icon: "storm" };
  return { label: "Mixed conditions", icon: "cloudy" };
}

const WET: IconKind[] = ["drizzle", "rain", "showers", "storm"];

/**
 * What to show for "now": the model's current sky can say "Partly cloudy" while the same model gives
 * this hour a 100% chance of rain. Rain in this hour (chance or amount) wins over a dry-looking sky.
 */
export function nowSky(code: number | null, hour: { pct: number | null; mm: number | null } | null, currentMm: number | null = null, likelyPct = 60, possiblePct = 30): { label: string; icon: IconKind } {
  const d = describeCode(code);
  if (WET.includes(d.icon)) return d;
  const pct = hour?.pct ?? 0;
  const mm = hour?.mm ?? 0;
  if ((currentMm ?? 0) >= 0.1) return (currentMm ?? 0) >= 0.5 ? { label: "Light rain", icon: "rain" } : { label: "Drizzle", icon: "drizzle" };
  if (pct >= likelyPct) return mm >= 0.5 ? { label: "Rain likely this hour", icon: "rain" } : { label: "Drizzle or light rain likely this hour", icon: "drizzle" };
  if (pct >= possiblePct || mm >= 0.2) return { label: `${d.label}, showers possible`, icon: "showers" };
  return d;
}

/**
 * Icon for a whole day. Open-Meteo's daily code is the most severe of the day, so one drizzly hour
 * can put a rain cloud on a mostly dry day. Use the same day rule as the accuracy check:
 * under 0.5 mm = dry day; 2 mm+ with 60%+ = rain likely; anything between = showers possible.
 */
export function daySky(code: number | null, pct: number | null, mm: number | null): { label: string; icon: IconKind } {
  const d = describeCode(code);
  if (d.icon === "storm") return d;
  if (mm === null) return d;
  if (mm >= 2 && (pct ?? 0) >= 60) return d.icon === "rain" || d.icon === "showers" ? d : { label: "Rain likely", icon: "rain" };
  if (mm >= 0.5 || (pct ?? 0) >= 60) return { label: "Showers possible", icon: "showers" };
  if (WET.includes(d.icon)) return { label: (pct ?? 0) >= 30 ? "Mostly dry, a shower possible" : "Mostly dry", icon: "partly" };
  return d;
}

const DIRS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

/** Compass direction the wind blows FROM. */
export function compass(deg: number | null): string {
  if (deg === null) return "—";
  return DIRS[Math.round(((deg % 360) + 360) % 360 / 22.5) % 16];
}

export function uvLabel(uv: number | null): string {
  if (uv === null) return "Not available";
  if (uv < 3) return "Low";
  if (uv < 6) return "Moderate";
  if (uv < 8) return "High";
  if (uv < 11) return "Very high";
  return "Extreme";
}

export function fmt(v: number | null, unit = "", digits = 0): string {
  if (v === null || v === undefined) return "—";
  return `${v.toFixed(digits)}${unit}`;
}
