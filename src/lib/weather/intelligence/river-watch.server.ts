import { RIVERS } from "@/data/rivers";
import { getJson } from "@/lib/weather/providers/open-meteo.provider";
import { assessRiver, type RiverAssessment, type RiverLevel } from "./river.service";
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
    past_days: "1",
    forecast_days: "1",
    timezone: "Indian/Mauritius",
  });
  const raw = await getJson(`https://api.open-meteo.com/v1/forecast?${q}`, 900);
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
    const assessed = radarBoost(assessRiver(hours, r.upstreamText, r.downstreamText), dbz, r.upstreamText);
    return { id: r.id, name: r.name, downstream: r.downstream, downstreamText: r.downstreamText, upstreamText: r.upstreamText, floodSites: r.floodSites ?? [], outings: r.outings ?? [], upstream: r.upstream, radarDbz: dbz, ...assessed };
  });
  const order = { high: 0, moderate: 1, low: 2 } as const;
  return out.sort((a, b) => (a.level === null ? 3 : order[a.level]) - (b.level === null ? 3 : order[b.level]));
}
