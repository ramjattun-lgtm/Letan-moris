import type { HourlyPoint } from "../types";
import { hhmm, hourStart, nowMU } from "@/lib/time";
import { translate, type Key } from "@/lib/i18n";
import { DEFAULT_RULE, type RainRule } from "./calibration";

type T = (key: Key, vars?: Record<string, string | number>) => string;
const EN: T = (k, v) => translate("en", k, v);

// Rain in the next 6 hours, from the hourly model forecast. Forecast guidance — not radar.
export const NEXT_HOURS = 6;
// Calibrated against the accuracy check (Nov 2026): the models often forecast light rain that
// does not come (many false alarms at Plaisance airport), so "likely" needs a solid signal.
export const RAIN_LIKELY_PCT = 60; // and at least 0.5 mm in the hour
export const LIKELY_MM = 0.5;
export const RAIN_POSSIBLE_PCT = 30;
export const WET_MM = 0.2;

export type HourRain = "likely" | "possible" | "dry" | "unknown";

export interface NextHour {
  time: string;
  label: string; // "Now" or "14:00"
  pct: number | null;
  mm: number | null;
  rain: HourRain;
}

/** rule: per-area thresholds learned from the track record (see calibration.ts). */
export function classifyHour(h: Pick<HourlyPoint, "rainProbability" | "precipitation">, rule: RainRule = DEFAULT_RULE): HourRain {
  const p = h.rainProbability;
  const mm = h.precipitation;
  if (p === null && mm === null) return "unknown";
  if ((p ?? 0) >= rule.likelyPct && (mm ?? 0) >= LIKELY_MM) return "likely";
  if ((p ?? 0) >= rule.possiblePct || (mm ?? 0) >= WET_MM) return "possible";
  return "dry";
}

export function nextHours(hourly: HourlyPoint[], now: string = nowMU(), n = NEXT_HOURS, rule: RainRule = DEFAULT_RULE): NextHour[] {
  const start = hourStart(now);
  return hourly
    .filter((h) => h.time >= start)
    .slice(0, n)
    .map((h, i) => ({ time: h.time, label: i === 0 ? "Now" : hhmm(h.time), pct: h.rainProbability, mm: h.precipitation, rain: classifyHour(h, rule) }));
}

/** One plain sentence for the strip. */
export function nextHoursHeadline(hours: NextHour[], t: T = EN, rule: RainRule = DEFAULT_RULE): string {
  if (!hours.length || hours.every((h) => h.rain === "unknown")) return t("next6.na");
  const total = hours.reduce((s, h) => s + (h.mm ?? 0), 0);
  const first = hours.findIndex((h) => h.rain === "likely");
  const maybe = hours.findIndex((h) => h.rain === "possible");
  const when = (i: number) => (i === 0 ? t("next6.whenNow") : t("next6.whenFrom", { time: hours[i].label }));
  if (first >= 0) return t("next6.likely", { when: when(first), pct: hours[first].pct ?? "—", mm: round1(total) });
  // High chance but tiny amounts (e.g. 100% and 0.1 mm an hour) is drizzle, not "a shower is possible".
  const drizzle = hours.filter((h) => h.rain !== "unknown" && (h.pct ?? 0) >= rule.likelyPct);
  if (maybe >= 0 && drizzle.length >= 2 && total < 2) {
    const i = hours.findIndex((h) => (h.pct ?? 0) >= rule.likelyPct);
    return t("next6.drizzle", { when: when(i), pct: Math.max(...drizzle.map((h) => h.pct ?? 0)), mm: round1(total) });
  }
  if (maybe >= 0) return t("next6.possible", { when: when(maybe), pct: hours[maybe].pct ?? "—" });
  return t("next6.dry");
}

const round1 = (x: number) => (x < 1 ? "<1" : String(Math.round(x * 10) / 10));

// ——— Rain right now ———
// The hourly % is a forecast for a grid square; a local shower can be falling while the hour shows 43%.
// When people nearby report rain (or the model's latest value shows rain falling), say so plainly.
export const NOW_RADIUS_KM = 5;
// Showers here are often short and people rarely report the end, so a rain report counts for 30 minutes only.
// Each new report restarts the clock; a "rain has stopped" report ends it at once.
export const NOW_WINDOW_MIN = 30;

export interface RainNow {
  source: "radar" | "satellite" | "reports" | "model";
  reports: number; // independent phones that reported rain nearby in the window
  heavy: boolean;
  lastMin: number; // minutes since the most recent rain report (0 for the model)
}

type NearReport = { kind: string; time: number; km: number; dev?: string; id: string };

export interface RadarInput {
  status: "live" | "satellite" | "off" | "outside";
  raining: boolean;
  heavy: boolean;
}

/**
 * Evidence that it is raining now near the place, best first:
 * 1. the radar (when live) shows rain here; 2. people nearby reported rain (a later "stopped" report cancels);
 * 3. the satellite estimate shows rain here; 4. the radar is live and dry → nothing; 5. the model's latest value.
 * A dry satellite estimate proves nothing (it misses short trade-wind showers), so it never cancels anything.
 */
export function rainNow(opts: { currentMm: number | null; reports: NearReport[]; nowSec?: number; radar?: RadarInput | null }): RainNow | null {
  if (opts.radar?.status === "live" && opts.radar.raining) return { source: "radar", reports: 0, heavy: opts.radar.heavy, lastMin: 0 };
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const near = opts.reports.filter((r) => r.km <= NOW_RADIUS_KM && now - r.time <= NOW_WINDOW_MIN * 60 && r.time <= now + 60);
  const lastStop = Math.max(0, ...near.filter((r) => r.kind === "stopped").map((r) => r.time));
  const wet = near.filter((r) => ["light", "heavy", "flooding"].includes(r.kind) && r.time > lastStop);
  if (wet.length) {
    const phones = new Set(wet.map((r) => r.dev ?? r.id)).size;
    const lastMin = Math.max(0, Math.round((now - Math.max(...wet.map((r) => r.time))) / 60));
    return { source: "reports", reports: phones, heavy: wet.some((r) => r.kind !== "light"), lastMin };
  }
  if (lastStop) return null;
  if (opts.radar?.status === "satellite" && opts.radar.raining) return { source: "satellite", reports: 0, heavy: opts.radar.heavy, lastMin: 0 };
  if (opts.radar?.status === "live") return null;
  if ((opts.currentMm ?? 0) >= 0.1) return { source: "model", reports: 0, heavy: (opts.currentMm ?? 0) >= 2, lastMin: 0 };
  return null;
}

export function rainNowHeadline(r: RainNow, t: T = EN): string {
  if (r.source === "reports") {
    const lang = t("next6.now") === "Now" ? "en" : t("next6.now") === "Maint." ? "fr" : "mfe";
    const people = lang === "en" ? (r.reports === 1 ? "1 person" : `${r.reports} people`) : lang === "fr" ? (r.reports === 1 ? "1 personne" : `${r.reports} personnes`) : r.reports === 1 ? "1 dimounn" : `${r.reports} dimounn`;
    return t(r.heavy ? "next6.nowHeavyReported" : "next6.nowReported", { people, km: NOW_RADIUS_KM, min: r.lastMin });
  }
  if (r.source === "radar") return t(r.heavy ? "next6.nowRadarHeavy" : "next6.nowRadar");
  if (r.source === "satellite") return t(r.heavy ? "next6.nowSatHeavy" : "next6.nowSat");
  return t("next6.nowModel");
}
