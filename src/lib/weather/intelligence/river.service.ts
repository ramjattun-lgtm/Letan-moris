// River watch: is heavy rain falling (or about to fall) UPSTREAM? Short, steep Mauritian rivers can rise
// within an hour of heavy rain in the hills — even when it is dry in the towns below.
// These are cautious, documented starting thresholds, not hydrological measurements.
import { addHours, hhmm, hourStart, nowMU } from "@/lib/time";
import { chancePhrase } from "./chance";

export type RiverLevel = "low" | "moderate" | "high";

export const RIVER_RULES = {
  high: { past3h: 30, next3h: 30, max1h: 20, combined: 45 },
  moderate: { past3h: 12, next3h: 15, max1h: 8, combined: 20 },
};

export interface RiverAssessment {
  level: RiverLevel | null;
  past3h: number | null;
  next3h: number | null;
  next6h: number | null;
  max1h: { mm: number; time: string } | null;
  message: string;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

/** hours: upstream-average hourly rain (mm), Mauritius local "YYYY-MM-DDTHH:mm". */
export function assessRiver(hours: { time: string; mm: number | null }[], upstreamText: string, downstreamText: string, now: string = nowMU(), factor = 1): RiverAssessment {
  const start = hourStart(now);
  const sum = (from: string, to: string) => {
    const xs = hours.filter((h) => h.time >= from && h.time < to);
    if (!xs.length || xs.some((h) => h.mm === null)) return null;
    return r1(xs.reduce((a, h) => a + (h.mm as number), 0));
  };
  const past3h = sum(addHours(start, -3), start);
  const next3h = sum(start, addHours(start, 3));
  const next6h = sum(start, addHours(start, 6));
  let max1h: RiverAssessment["max1h"] = null;
  for (const h of hours) if (h.mm !== null && h.time >= addHours(start, -3) && h.time < addHours(start, 6) && (!max1h || h.mm > max1h.mm)) max1h = { mm: r1(h.mm), time: h.time };
  if (past3h === null || next3h === null) return { level: null, past3h, next3h, next6h, max1h, message: "River watch not available right now." };
  // factor < 1 when the ground is already soaked: the same rain then sends more water into the river.
  const hit = (r: typeof RIVER_RULES.high) => past3h >= r.past3h * factor || next3h >= r.next3h * factor || (max1h?.mm ?? 0) >= r.max1h * factor || past3h + next3h >= r.combined * factor;
  const level: RiverLevel = hit(RIVER_RULES.high) ? "high" : hit(RIVER_RULES.moderate) ? "moderate" : "low";
  const when = past3h >= next3h ? `about ${past3h} mm in the last 3 hours` : `about ${next3h} mm expected in the next 3 hours${max1h && max1h.time >= start ? `, heaviest around ${hhmm(max1h.time)}` : ""}`;
  const message =
    level === "high"
      ? `Heavy rain over ${upstreamText}: ${when}. The river can rise quickly and suddenly in ${downstreamText} — even if it is dry there. Keep away from the river, bridges, fords and canals.`
      : level === "moderate"
        ? `Rain over ${upstreamText}: ${when}. Water may rise in ${downstreamText}. Avoid riverbeds and river crossings.`
        : `No heavy rain upstream in the last 3 hours or expected in the next 3.`;
  return { level, past3h, next3h, next6h, max1h, message };
}

export const RIVER_SAFETY = [
  "Never cross a flooded bridge, ford or road: about 30 cm of fast water can sweep a car away.",
  "Keep away from riverbanks, canals and drains during heavy rain — and keep children away too.",
  "At a waterfall or in a river, leave at once if the water turns brown, rises or you hear a roar upstream.",
  "Move cars away from low ground near rivers and canals when heavy rain is expected.",
];

export const RIVER_DISCLAIMER =
  "Independent estimate from forecast rain over each river's upper catchment (approximate areas), forecast runs, satellite rain and people's reports — not a river-level measurement and not an MMS warning. Always follow MMS heavy rain and torrential rain warnings and the NDRRMC.";

// ——— Extra signals (Dec 2026): wet ground, satellite rain, people's reports, forecast runs ———

/** Rain over the hills in the 3 days before the last 3 hours: soaked ground lowers the thresholds. */
export const WET_GROUND = { wetMm: 40, soakedMm: 80, wetFactor: 0.75, soakedFactor: 0.6 };
export function groundFactor(prior72h: number | null): { factor: number; note: string | null } {
  if (prior72h === null || prior72h < WET_GROUND.wetMm) return { factor: 1, note: null };
  const soaked = prior72h >= WET_GROUND.soakedMm;
  return {
    factor: soaked ? WET_GROUND.soakedFactor : WET_GROUND.wetFactor,
    note: `The ground upstream is ${soaked ? "soaked" : "already wet"} after about ${Math.round(prior72h)} mm in the past 3 days, so the river can rise with less rain than usual.`,
  };
}

export interface RiverSignals {
  satRate: number | null; // satellite rain rate over the upper hills now (mm/h), null = no image
  heavyReports: string[]; // place names upstream with "heavy rain" / "water on the road" reports in the last hour
  riverReports: { places: string[]; reporters: number }; // "river rising" reports for this river in the last 3 h
  runs: { total: number; moderate: number; high: number } | null; // forecast runs over the hills, next 3 h
}

export const SAT_RIVER_HEAVY_MM = 7.5; // satellite heavy rain (mm/h) over the hills
export const RUNS_SHARE = 0.4; // 40% of forecast runs agreeing is enough to raise the level

const RANK2: Record<RiverLevel, number> = { low: 0, moderate: 1, high: 2 };
const up = (a: RiverLevel | null, b: RiverLevel): RiverLevel => (a && RANK2[a] >= RANK2[b] ? a : b);
const list = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** Raise (never lower) a river's level from the extra signals, and say why in plain words. */
export function applySignals(a: RiverAssessment, s: RiverSignals, upstreamText: string, downstreamText: string): RiverAssessment & { evidence: string[] } {
  const evidence: string[] = [];
  let level = a.level;
  if (level === null) return { ...a, evidence };
  const before = level;
  // People: "river rising" is the strongest sign we have. Two different people = high.
  if (s.riverReports.reporters >= 2) level = up(level, "high");
  else if (s.riverReports.reporters === 1) level = up(level, "moderate");
  if (s.riverReports.reporters > 0)
    evidence.push(`${s.riverReports.reporters === 1 ? "Someone" : `${s.riverReports.reporters} people`} reported the river rising near ${list(s.riverReports.places)} in the last 3 hours.`);
  if (s.heavyReports.length) {
    level = up(level, "moderate");
    evidence.push(`Heavy rain reported upstream in the last hour: ${list(s.heavyReports)}.`);
  }
  // Satellite: rough (about 4 km), so it can raise to "moderate" but never to "high" on its own.
  if (s.satRate !== null && s.satRate >= SAT_RIVER_HEAVY_MM) {
    level = up(level, "moderate");
    evidence.push(`Satellite shows heavy rain over ${upstreamText} right now (about ${s.satRate} mm/h or more).`);
  } else if (s.satRate !== null && s.satRate >= 0.5) evidence.push(`Satellite shows rain over ${upstreamText} right now.`);
  // Forecast runs: an honest chance of heavy rain over the hills.
  if (s.runs && s.runs.total >= 10) {
    const pm = Math.round((s.runs.moderate / s.runs.total) * 100);
    const ph = Math.round((s.runs.high / s.runs.total) * 100);
    if (ph >= RUNS_SHARE * 100) level = up(level, "high");
    else if (pm >= RUNS_SHARE * 100) level = up(level, "moderate");
    // Plain words: the chance of heavy rain over the hills, as "low, about 1 in 8".
    if (s.runs.moderate > 0)
      evidence.push(`Chance of heavy rain over the hills in the next 3 hours: ${chancePhrase(pm)}.${s.runs.high > 0 ? ` Chance of very heavy rain: ${chancePhrase(ph)}.` : ""}`);
  }
  let message = a.message;
  if (level !== before)
    message =
      level === "high"
        ? `The river may be rising now in ${downstreamText}. Keep away from the river, bridges, fords and canals.`
        : `Rain over ${upstreamText} may make the river rise in ${downstreamText}. Avoid riverbeds and river crossings.`;
  return { ...a, level, message, evidence };
}
