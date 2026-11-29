"use client";

// One "is it raining now?" answer, shared by the Now card and the 6-hour rain card,
// so they can never disagree. Radar / satellite and nearby reports are fetched once per place
// (cached for 5 minutes across components).
import { useEffect, useState } from "react";
import type { Forecast } from "@/lib/weather/types";
import { rainNow, type RainNow } from "@/lib/weather/intelligence/next-hours";
import { fetchReports, type Report } from "@/lib/community/lapli";
import { getLocality } from "@/data/localities";

export interface RadarView {
  status: "live" | "satellite" | "off" | "outside";
  reason: string;
  raining: boolean;
  heavy: boolean;
  nearestKm: number | null;
  frameTime: number | null;
}

const TTL = 5 * 60 * 1000;
const radarCache = new Map<string, { at: number; p: Promise<RadarView> }>();
let reportsCache: { at: number; p: Promise<Report[]> } | null = null;

function loadRadar(loc: string): Promise<RadarView> {
  const c = radarCache.get(loc);
  if (c && Date.now() - c.at < TTL) return c.p;
  const p = fetch(`/api/radar-now?loc=${encodeURIComponent(loc)}`, { cache: "no-store" })
    .then((r) => r.json() as Promise<RadarView>)
    .catch((): RadarView => ({ status: "off", reason: "Radar check failed.", raining: false, heavy: false, nearestKm: null, frameTime: null }));
  radarCache.set(loc, { at: Date.now(), p });
  return p;
}

function loadReports(): Promise<Report[]> {
  if (reportsCache && Date.now() - reportsCache.at < TTL) return reportsCache.p;
  const p = fetchReports()
    .then((r) => r.reports)
    .catch(() => [] as Report[]);
  reportsCache = { at: Date.now(), p };
  return p;
}

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

export function useRainNow(f: Forecast, location: { id: string; lat: number; lon: number }): { now: RainNow | null; radar: RadarView | null } {
  const [radarFor, setRadarFor] = useState<{ loc: string; r: RadarView } | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  useEffect(() => {
    let live = true;
    const loc = location.id;
    const load = () => {
      loadRadar(loc).then((r) => live && setRadarFor({ loc, r }));
      loadReports().then((r) => live && setReports(r));
    };
    load();
    const id = setInterval(load, TTL);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [location.id]);
  const radar = radarFor?.loc === location.id ? radarFor.r : null;
  const near = reports.flatMap((r) => {
    const l = getLocality(r.loc);
    return l ? [{ ...r, km: km(l, location) }] : [];
  });
  return { now: rainNow({ currentMm: f.current.precipitation, reports: near, radar }), radar };
}
