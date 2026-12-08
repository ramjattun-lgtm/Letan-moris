import { RIVERS } from "@/data/rivers";
import { getJson } from "@/lib/weather/providers/open-meteo.provider";
import { applySignals, assessRiver, groundFactor, RIVER_RULES, type RiverAssessment, type RiverLevel, type RiverSignals } from "./river.service";
import { h63Field } from "@/lib/weather/providers/eumetsat.provider";
import { getEnsembleMany, runsAtLeast } from "@/lib/weather/providers/ensemble.provider";
import { communityReports } from "@/lib/community/reports.server";
import type { Report } from "@/lib/community/lapli";
import { LOCALITIES, getLocality } from "@/data/localities";
import { distanceKm } from "@/lib/weather/providers/gdacs.provider";
import { addHours, hourStart, nowMU } from "@/lib/time";
import { dbzNear, latestRadar, type RadarFrame } from "@/lib/weather/providers/radar.provider";

type Raw = { hourly?: { time?: string[]; precipitation?: (number | null)[] } };

export interface RiverStatus extends RiverAssessment {
  id: string;
  name: string;
  downstream: string[];
  downstreamText: string;
  upstreamText: string;
  floodSites: string[];
  outings: string[];
  upstream: { lat: number; lon: number }[];
  /** Strongest rain on the live radar over the upper hills right now (dBZ), or null (no echo / radar not in use). */
  radarDbz: number | null;
  /** Rain over the hills in the 3 days before the last 3 hours (mm): wet ground makes rivers rise faster. */
  prior72h: number | null;
  /** Plain-words reasons beyond the forecast: satellite, people's reports, forecast runs, wet ground. */
  evidence: string[];
}

const UPSTREAM_KM = 6; // a report this close to an upstream point counts as "upstream"
const DOWNSTREAM_KM = 4;
const MU_BOX: [number, number, number, number] = [-20.55, 57.28, -19.95, 57.83];

/** Upstream places (named localities near the upper hills) and downstream places for a river. */
function placesNear(points: { lat: number; lon: number }[], km: number, island: string) {
  return LOCALITIES.filter((l) => l.island === island && points.some((p) => distanceKm(l, p) <= km)).map((l) => l.id);
}

/** People's reports that matter to this river. */
export function riverReports(reports: Report[], upstreamIds: string[], downstreamIds: string[], nowSec = Math.floor(Date.now() / 1000)): Pick<RiverSignals, "heavyReports" | "riverReports"> {
  const name = (id: string) => getLocality(id)?.name ?? id;
  const heavy = reports.filter((r) => (r.kind === "heavy" || r.kind === "flooding") && upstreamIds.includes(r.loc) && nowSec - r.time <= 3600);
  const rising = reports.filter((r) => r.kind === "river" && (upstreamIds.includes(r.loc) || downstreamIds.includes(r.loc)) && nowSec - r.time <= 3 * 3600);
  return {
    heavyReports: [...new Set(heavy.map((r) => name(r.loc)))],
    riverReports: { places: [...new Set(rising.map((r) => name(r.loc)))], reporters: new Set(rising.map((r) => r.dev ?? `r:${r.id}`)).size },
  };
}

// Radar over the upper catchment right now: 40 dBZ ≈ heavy rain (≈12 mm/h), 30 dBZ ≈ moderate rain (≈3 mm/h).
export const RIVER_RADAR_HIGH_DBZ = 40;
export const RIVER_RADAR_MODERATE_DBZ = 30;
const RANK: Record<RiverLevel, number> = { low: 0, moderate: 1, high: 2 };

/** Raise (never lower) a river's level when the live radar shows rain over its upper hills now. */
export function radarBoost(a: RiverAssessment, dbz: number | null, upstreamText: string): RiverAssessment {
  if (dbz === null || dbz < RIVER_RADAR_MODERATE_DBZ) return a;
  const want: RiverLevel = dbz >= RIVER_RADAR_HIGH_DBZ ? "high" : "moderate";
  const level = a.level && RANK[a.level] >= RANK[want] ? a.level : want;
  const lead = want === "high" ? `Heavy rain on the radar over ${upstreamText} right now.` : `Rain on the radar over ${upstreamText} right now.`;
  return { ...a, level, message: `${lead} ${a.message}`.trim() };
}

/** River watch for one island: rain over each river's upper catchment, last 3 h and next 3–6 h. Highest first. */
export async function getRiverWatch(island: "mauritius" | "rodrigues", radar?: RadarFrame | null): Promise<RiverStatus[]> {
  const frame = island === "mauritius" ? (radar !== undefined ? radar : await latestRadar().catch(() => null)) : null;
  const rivers = RIVERS.filter((r) => r.island === island);
  const pts = rivers.flatMap((r) => r.upstream);
  const q = new URLSearchParams({
    latitude: pts.map((p) => p.lat.toFixed(3)).join(","),
    longitude: pts.map((p) => p.lon.toFixed(3)).join(","),
    hourly: "precipitation",
    past_days: "4",
    forecast_days: "1",
    timezone: "Indian/Mauritius",
  });
  const firsts = rivers.map((r) => r.upstream[0]);
  const [raw, sat, reports, ens] = await Promise.all([
    getJson(`https://api.open-meteo.com/v1/forecast?${q}`, 900),
    island === "mauritius" ? h63Field(MU_BOX).catch(() => null) : Promise.resolve(null),
    communityReports(),
    getEnsembleMany(firsts).catch(() => []),
  ]);
  const start = hourStart(nowMU());
  const list = (Array.isArray(raw) ? raw : [raw]) as Raw[];
  let k = 0;
  const out: RiverStatus[] = rivers.map((r) => {
    const series = r.upstream.map(() => list[k++]?.hourly);
    const times = series[0]?.time ?? [];
    const hours = times.map((t, i) => {
      const vs = series.map((s) => s?.precipitation?.[i] ?? null);
      return { time: t, mm: vs.some((v) => v === null) ? null : (vs as number[]).reduce((a, b) => a + b, 0) / vs.length };
    });
    const radarDbz = frame?.status === "live" ? Math.max(-99, ...r.upstream.map((p) => dbzNear(frame, p, 3) ?? -99)) : -99;
    const dbz = radarDbz > -99 ? radarDbz : null;
    // Wet ground: rain in the 72 hours before the last 3 hours.
    const prior = hours.filter((h) => h.time >= addHours(start, -75) && h.time < addHours(start, -3));
    const prior72h = prior.length >= 60 && prior.every((h) => h.mm !== null) ? Math.round(prior.reduce((a, h) => a + (h.mm as number), 0)) : null;
    const ground = groundFactor(prior72h);
    const base = radarBoost(assessRiver(hours, r.upstreamText, r.downstreamText, undefined, ground.factor), dbz, r.upstreamText);
    const ups = placesNear(r.upstream, UPSTREAM_KM, island);
    const downs = [...new Set([...r.downstream, ...r.downstream.flatMap((id) => { const l = getLocality(id); return l ? placesNear([l], DOWNSTREAM_KM, island) : []; })])];
    const counts = ens[rivers.indexOf(r)] ? runsAtLeast(ens[rivers.indexOf(r)], start, 3, [RIVER_RULES.moderate.next3h, RIVER_RULES.high.next3h]) : null;
    const satRate = sat ? Math.max(...r.upstream.map((p) => sat.rateAt(p) ?? 0)) : null;
    const assessed = applySignals(base, { satRate, ...riverReports(reports, ups, downs), runs: counts ? { total: counts.total, moderate: counts.counts[0], high: counts.counts[1] } : null }, r.upstreamText, r.downstreamText);
    if (ground.note && assessed.level !== null && assessed.level !== "low") assessed.evidence.push(ground.note);
    else if (ground.note) assessed.evidence.push(ground.note.replace(", so the river can rise with less rain than usual.", ": heavy rain would make the river rise faster than usual."));
    return { id: r.id, name: r.name, downstream: r.downstream, downstreamText: r.downstreamText, upstreamText: r.upstreamText, floodSites: r.floodSites ?? [], outings: r.outings ?? [], upstream: r.upstream, radarDbz: dbz, prior72h, ...assessed };
  });
  const order = { high: 0, moderate: 1, low: 2 } as const;
  return out.sort((a, b) => (a.level === null ? 3 : order[a.level]) - (b.level === null ? 3 : order[b.level]));
}
