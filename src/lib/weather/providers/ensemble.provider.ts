// Ensemble forecasts (Open-Meteo Ensemble API, free for non-commercial use): many slightly different
// runs of the same models. The share of runs that bring rain is an honest chance — "78 of 122 runs".
// Models: ECMWF IFS (51 runs), NOAA GFS (31 runs), DWD ICON (40 runs). Updated every 6–12 hours.
import { getJson } from "./open-meteo.provider";

export const ENSEMBLE_MODELS = ["ecmwf_ifs025", "gfs025", "icon_seamless"] as const;
export const ENSEMBLE_NAMES: Record<string, string> = { ecmwf_ifs025: "ECMWF", gfs025: "GFS", icon_seamless: "ICON" };
export const RUN_WET_MM = 0.5; // a run "brings rain" in an hour with 0.5 mm or more

export interface EnsembleRuns {
  models: string[];
  times: string[];
  runs: (number | null)[][]; // one array of hourly mm per run
}

type Raw = { hourly?: Record<string, (number | null)[] | string[]> };

/** Every precipitation series (control and members, all models) is one run. */
export function parseEnsemble(raw: Raw): EnsembleRuns {
  const h = raw.hourly ?? {};
  const times = (h.time as string[]) ?? [];
  const series = Object.entries(h).filter(([k]) => k.startsWith("precipitation")) as [string, (number | null)[]][];
  // Open-Meteo names GFS runs "ncep_gefs025" and ICON runs "icon_seamless_eps" in the reply.
  const tag: Record<string, string> = { gfs025: "gefs025" };
  const models = ENSEMBLE_MODELS.filter((m) => series.some(([k]) => k.includes(tag[m] ?? m)));
  return { models: models.map((m) => ENSEMBLE_NAMES[m]), times, runs: series.map(([, v]) => v) };
}

export async function getEnsemble(p: { lat: number; lon: number }): Promise<EnsembleRuns> {
  const q = new URLSearchParams({
    latitude: p.lat.toFixed(3),
    longitude: p.lon.toFixed(3),
    hourly: "precipitation",
    models: ENSEMBLE_MODELS.join(","),
    timezone: "Indian/Mauritius",
    forecast_days: "3",
  });
  return parseEnsemble((await getJson(`https://ensemble-api.open-meteo.com/v1/ensemble?${q}`, 3600)) as Raw);
}

export interface EnsembleNext {
  models: string[];
  runs: number; // runs with data for the whole window
  wetRuns: number; // runs that bring rain (0.5 mm in an hour) at some point in the window
  byHour: { time: string; rainedBy: number }[]; // % of runs that have brought rain by the end of each hour
  firstHalf: string | null; // first hour by which half the runs have brought rain
}

/** "78 of 122 runs bring rain in the next 6 hours; half of them by 15:00." */
export function ensembleNext(e: EnsembleRuns, fromHour: string, n = 6): EnsembleNext | null {
  const i0 = e.times.findIndex((t) => t >= fromHour);
  if (i0 < 0 || i0 + n > e.times.length) return null;
  const runs = e.runs.filter((r) => r.slice(i0, i0 + n).every((x) => x !== null && x !== undefined));
  if (runs.length < 10) return null;
  const firstWet = runs.map((r) => r.slice(i0, i0 + n).findIndex((x) => (x ?? 0) >= RUN_WET_MM));
  const byHour = e.times.slice(i0, i0 + n).map((time, k) => ({ time, rainedBy: Math.round((100 * firstWet.filter((f) => f >= 0 && f <= k).length) / runs.length) }));
  const half = byHour.find((h) => h.rainedBy >= 50);
  return { models: e.models, runs: runs.length, wetRuns: firstWet.filter((f) => f >= 0).length, byHour, firstHalf: half?.time ?? null };
}

/** Several places in one request (River watch: one point per river's upper hills). */
export async function getEnsembleMany(points: { lat: number; lon: number }[]): Promise<EnsembleRuns[]> {
  if (!points.length) return [];
  const q = new URLSearchParams({
    latitude: points.map((p) => p.lat.toFixed(3)).join(","),
    longitude: points.map((p) => p.lon.toFixed(3)).join(","),
    hourly: "precipitation",
    models: ENSEMBLE_MODELS.join(","),
    timezone: "Indian/Mauritius",
    forecast_days: "2",
  });
  const raw = await getJson(`https://ensemble-api.open-meteo.com/v1/ensemble?${q}`, 3600);
  return (Array.isArray(raw) ? raw : [raw]).map((r) => parseEnsemble(r as Raw));
}

/** How many runs bring at least each amount over the next n hours (runs with missing hours are skipped). */
export function runsAtLeast(e: EnsembleRuns, fromHour: string, n: number, amounts: number[]): { total: number; counts: number[] } | null {
  const i0 = e.times.indexOf(fromHour);
  if (i0 < 0 || i0 + n > e.times.length) return null;
  const sums: number[] = [];
  for (const run of e.runs) {
    const xs = run.slice(i0, i0 + n);
    if (xs.length < n || xs.some((v) => v === null)) continue;
    sums.push((xs as number[]).reduce((a, b) => a + b, 0));
  }
  if (sums.length < 10) return null;
  return { total: sums.length, counts: amounts.map((a) => sums.filter((x) => x >= a).length) };
}
