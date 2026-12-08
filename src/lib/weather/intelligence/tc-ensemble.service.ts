// Letan Moris's own look at a cyclone's future path, from free ensemble forecasts:
// ECMWF (51 runs) and NOAA GEFS (31 runs). Each run is one possible path.
// We count how many runs bring the centre near each island, and how much the runs agree.
// This is an analysis of computer models — never a warning. MMS is the only source of warnings.

import { MAURITIUS, RODRIGUES, bearing, distanceKm } from "@/lib/weather/providers/gdacs.provider";

/** [hours after base, lat, lon, wind km/h, pressure hPa] */
export type RunPoint = [number, number, number, number | null, number | null];
export interface RawStorm { id: string; name: string | null; named: boolean; tracks: RunPoint[][] }
export interface RawModel { model: string; base: string; storms: RawStorm[] }
export interface RawEnsemble { generatedAt: string; models: RawModel[] }

export interface Pos { lat: number; lon: number; t: number } // t = ms since epoch
export interface Run { model: string; points: Pos[] }

export const NEAR_KM = [150, 300] as const;
const H = 3600_000;

const baseMs = (base: string) => Date.parse(base); // "2026-12-08T06:00Z"

/** All runs of one storm from every model, matched by where the storm is now (within 400 km). */
export function collectRuns(ens: RawEnsemble, anchor: { lat: number; lon: number }, now = Date.now()): Run[] {
  const runs: Run[] = [];
  for (const m of ens.models) {
    const b = baseMs(m.base);
    if (!Number.isFinite(b) || now - b > 36 * H) continue; // too old to use
    let best: { s: RawStorm; d: number } | null = null;
    for (const s of m.storms) {
      // Where this storm is in the runs at "now" (or the first point after it).
      const first = s.tracks.map((tr) => tr.find((p) => b + p[0] * H >= now - 3 * H)).filter((p): p is RunPoint => !!p);
      if (!first.length) continue;
      const c = { lat: first.reduce((a, p) => a + p[1], 0) / first.length, lon: first.reduce((a, p) => a + p[2], 0) / first.length };
      const d = distanceKm(c, anchor);
      if (d < 400 && (!best || d < best.d)) best = { s, d };
    }
    if (!best) continue;
    for (const tr of best.s.tracks) {
      const pts = tr.map((p) => ({ lat: p[1], lon: p[2], t: b + p[0] * H })).filter((p) => p.t >= now - 3 * H);
      if (pts.length >= 2) runs.push({ model: m.model, points: pts });
    }
  }
  return runs;
}

/** Hour-by-hour positions between the 6-hourly points (straight lines are fine at this scale). */
function hourly(points: Pos[]): Pos[] {
  const out: Pos[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    const n = Math.max(1, Math.round((b.t - a.t) / H));
    for (let k = 0; k < n; k++) {
      const f = k / n;
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, t: a.t + (b.t - a.t) * f });
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

export interface IslandOutlook {
  island: "mauritius" | "rodrigues";
  runs: number;
  within: Record<(typeof NEAR_KM)[number], number>; // % of runs whose centre comes this close
  medianKm: number; // typical closest distance
  medianTime: number | null; // typical time of the closest approach (ms)
  bearing: string; // where the storm is, seen from the island, at that moment (typical)
  stillApproaching: boolean; // most runs are still getting closer when they end: it could come closer later
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
};

export function islandOutlook(runs: Run[], island: "mauritius" | "rodrigues"): IslandOutlook | null {
  if (runs.length < 10) return null;
  const place = island === "mauritius" ? MAURITIUS : RODRIGUES;
  const closest = runs.map((r) => {
    let best = { d: Infinity, p: r.points[0], last: false };
    const hs = hourly(r.points);
    hs.forEach((p, i) => {
      const d = distanceKm(p, place);
      if (d < best.d) best = { d, p, last: i >= hs.length - 6 };
    });
    return best;
  });
  const pct = (km: number) => Math.round((closest.filter((c) => c.d <= km).length / runs.length) * 100);
  const mid = median(closest.map((c) => c.d));
  const typical = closest.reduce((a, c) => (Math.abs(c.d - mid) < Math.abs(a.d - mid) ? c : a));
  return {
    island,
    runs: runs.length,
    within: { 150: pct(150), 300: pct(300) },
    medianKm: Math.round(mid / 10) * 10,
    medianTime: Number.isFinite(typical.p.t) ? typical.p.t : null,
    bearing: bearing(place, typical.p),
    stillApproaching: closest.filter((c) => c.last).length > runs.length / 2,
  };
}

/** Average path: the mean position of all runs every 12 hours (only while most runs still have the storm). */
export function meanTrack(runs: Run[], stepH = 12): (Pos & { spreadKm: number; n: number })[] {
  if (!runs.length) return [];
  const t0 = Math.min(...runs.map((r) => r.points[0].t));
  const start = Math.ceil(t0 / (stepH * H)) * stepH * H;
  const out: (Pos & { spreadKm: number; n: number })[] = [];
  for (let t = start; ; t += stepH * H) {
    const at = runs
      .map((r) => {
        const pts = r.points;
        if (t < pts[0].t || t > pts[pts.length - 1].t) return null;
        const i = pts.findIndex((p) => p.t >= t);
        if (i <= 0) return pts[0];
        const a = pts[i - 1], b = pts[i], f = (t - a.t) / (b.t - a.t);
        return { lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f, t };
      })
      .filter((p): p is Pos => !!p);
    if (at.length < Math.max(10, runs.length * 0.5)) break;
    const m = { lat: at.reduce((a, p) => a + p.lat, 0) / at.length, lon: at.reduce((a, p) => a + p.lon, 0) / at.length, t };
    out.push({ ...m, n: at.length, spreadKm: Math.round(at.reduce((a, p) => a + distanceKm(p, m), 0) / at.length) });
  }
  return out;
}

const DIR_WORD: Record<string, string> = {
  N: "north", NNE: "north-north-east", NE: "north-east", ENE: "east-north-east", E: "east", ESE: "east-south-east", SE: "south-east", SSE: "south-south-east",
  S: "south", SSW: "south-south-west", SW: "south-west", WSW: "west-south-west", W: "west", WNW: "west-north-west", NW: "north-west", NNW: "north-north-west",
};

export interface TcAnalysis {
  name: string;
  models: { model: string; base: string; runs: number }[];
  runs: number;
  mean: (Pos & { spreadKm: number; n: number })[];
  islands: { mauritius: IslandOutlook | null; rodrigues: IslandOutlook | null };
  agreement: "high" | "medium" | "low";
  modelsDifferKm: number | null; // distance between the two models' average paths at 3 days
  lines: string[]; // plain-words summary
  /** Thin lines to draw: every run, 12-hourly, as [lon, lat] pairs. */
  paths: { model: string; coords: [number, number][] }[];
}

const fmtDay = (ms: number) => {
  const d = new Date(ms + 4 * H); // Mauritius time
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()];
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()];
  const part = d.getUTCHours() < 12 ? "morning" : d.getUTCHours() < 18 ? "afternoon" : "evening";
  return `${day} ${d.getUTCDate()} ${mon} (${part})`;
};

export function analyse(ens: RawEnsemble, storm: { name: string; lat: number; lon: number }, now = Date.now()): TcAnalysis | null {
  const runs = collectRuns(ens, storm, now);
  if (runs.length < 10) return null;
  const byModel = [...new Set(runs.map((r) => r.model))].map((model) => ({ model, base: ens.models.find((m) => m.model === model)?.base ?? "", runs: runs.filter((r) => r.model === model).length }));
  const mean = meanTrack(runs);
  const at72 = mean.find((p) => p.t >= now + 72 * H) ?? mean[mean.length - 1];
  const spread = at72?.spreadKm ?? 0;
  const agreement = spread < 250 ? "high" : spread < 500 ? "medium" : "low";
  // Do the two models tell the same story? Compare their own average paths at 3 days.
  let modelsDifferKm: number | null = null;
  if (byModel.length === 2) {
    const [a, b] = byModel.map((m) => meanTrack(runs.filter((r) => r.model === m.model)));
    const pa = a.find((p) => p.t >= now + 72 * H), pb = b.find((p) => p.t >= now + 72 * H);
    if (pa && pb) modelsDifferKm = Math.round(distanceKm(pa, pb) / 10) * 10;
  }
  const islands = { mauritius: islandOutlook(runs, "mauritius"), rodrigues: islandOutlook(runs, "rodrigues") };
  const name = storm.name;
  const lines: string[] = [];
  lines.push(`We looked at ${runs.length} computer forecast runs (${byModel.map((m) => `${m.runs} ${m.model.startsWith("ECMWF") ? "European ECMWF" : "American GEFS"}`).join(", ")}).`);
  if (mean.length >= 3) {
    const first = mean[0], mid = mean[Math.min(4, mean.length - 1)];
    lines.push(`Most runs move ${name} towards the ${DIR_WORD[bearing(first, mid)] ?? bearing(first, mid)} over the next ${Math.round((mid.t - first.t) / (24 * H))} days.`);
  }
  for (const o of [islands.mauritius, islands.rodrigues]) {
    if (!o) continue;
    const isl = o.island === "mauritius" ? "Mauritius" : "Rodrigues";
    const when = o.medianTime ? `${o.stillApproaching ? " by" : ", around"} ${fmtDay(o.medianTime)}` : "";
    const later = o.stillApproaching ? " Most runs are still getting closer when they end, so it could come closer after that." : "";
    if (o.within[300] === 0) lines.push(`${isl}: none of the runs bring the centre within 300 km. Typical closest distance about ${o.medianKm.toLocaleString("en-US")} km${when}.${later}`);
    else lines.push(`${isl}: ${o.within[300]}% of runs bring the centre within 300 km, ${o.within[150]}% within 150 km. Typical closest distance about ${o.medianKm.toLocaleString("en-US")} km${when}.${later}`);
  }
  lines.push(
    agreement === "high"
      ? "The runs agree well on the path for the next 3 days."
      : agreement === "medium"
        ? "The runs partly disagree on the path after 2 to 3 days: keep checking."
        : "The runs disagree a lot on the path: the forecast is uncertain, keep checking.",
  );
  if (modelsDifferKm !== null) lines.push(modelsDifferKm <= 250 ? "The European and American models tell the same story." : `The European and American models differ: their average paths are about ${modelsDifferKm.toLocaleString("en-US")} km apart in 3 days.`);
  const paths = runs.map((r) => ({ model: r.model, coords: r.points.filter((_, i) => i % 2 === 0 || i === r.points.length - 1).map((p) => [Math.round(p.lon * 10) / 10, Math.round(p.lat * 10) / 10] as [number, number]) }));
  return { name, models: byModel, runs: runs.length, mean, islands, agreement, modelsDifferKm, lines, paths };
}

/** "Tropical Cyclone BERTRAND-27" → "Bertrand" */
export const shortStormName = (n: string) =>
  n.replace(/^(Intense |Very Intense |Moderate )?Tropical (Cyclone|Storm|Depression)\s+/i, "").replace(/-\d+$/, "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
