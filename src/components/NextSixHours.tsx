"use client";

import type { Forecast } from "@/lib/weather/types";
import { useEffect, useState } from "react";
import { nextHours, nextHoursHeadline, rainNow, rainNowHeadline, type HourRain } from "@/lib/weather/intelligence/next-hours";
import { fetchReports, type Report } from "@/lib/community/lapli";
import { getLocality } from "@/data/localities";
import { useAppState } from "./AppState";
import { trackRecord } from "./AccuracyCard";
import { tr } from "@/lib/i18n";

const COLOUR: Record<HourRain, string> = {
  likely: "bg-rain",
  possible: "bg-rain-soft/60",
  dry: "bg-teal/25",
  unknown: "bg-navy/10 dark:bg-white/10",
};
const WORD: Record<HourRain, string> = { likely: "Rain likely", possible: "Possible", dry: "Dry", unknown: "No data" };

/** Will it rain while I'm out? Hour by hour for the next 6 hours. */
export function NextSixHours({ f }: { f: Forecast }) {
  const { location, t } = useAppState();
  const hours = nextHours(f.hourly);
  const record = trackRecord(location);
  const [reports, setReports] = useState<Report[]>([]);
  const [radarFor, setRadarFor] = useState<{ loc: string; r: RadarView } | null>(null);
  const radar = radarFor?.loc === location.id ? radarFor.r : null;
  const [why, setWhy] = useState(false);
  useEffect(() => {
    let live = true;
    const loc = location.id;
    const load = () =>
      fetch(`/api/radar-now?loc=${encodeURIComponent(location.id)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j: RadarView) => live && setRadarFor({ loc, r: j }))
        .catch(() => live && setRadarFor({ loc, r: { status: "off", reason: "Radar check failed.", raining: false, heavy: false, nearestKm: null, frameTime: null } }));
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [location.id]);
  useEffect(() => {
    let live = true;
    const load = () => fetchReports().then((r) => live && setReports(r.reports)).catch(() => {});
    load();
    const id = setInterval(load, 5 * 60 * 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, []);
  if (!hours.length) return null;
  const near = reports.flatMap((r) => {
    const l = getLocality(r.loc);
    return l ? [{ ...r, km: km(l, location) }] : [];
  });
  const now = rainNow({ currentMm: f.current.precipitation, reports: near, radar });
  const radarLive = radar?.status === "live";
  const frameHHMM = radar?.frameTime ? new Date(radar.frameTime * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Indian/Mauritius" }) : "";
  const wet = !!now || hours.some((h) => h.rain === "likely");
  return (
    <section className={`card ${wet ? "ring-1 ring-rain/40" : ""}`} aria-labelledby="next6-title">
      <h2 id="next6-title" className="label">
        {t("next6.title")}
      </h2>
      <button
        type="button"
        onClick={() => setWhy((w) => !w)}
        aria-expanded={why}
        className={`mt-2 inline-flex min-h-8 items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${radarLive ? "bg-emerald-600/10 text-emerald-700 ring-1 ring-emerald-600/40 dark:text-emerald-300" : "bg-navy/5 text-muted ring-1 ring-navy/15 dark:bg-white/5 dark:text-slate-400"}`}
      >
        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
          {radarLive && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />}
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${radarLive ? "bg-emerald-500" : "bg-slate-400"}`} />
        </span>
        📡 {!radar ? t("next6.radarChecking") : radarLive ? t("next6.radarLive", { time: frameHHMM }) : radar.status === "outside" ? t("next6.radarOutside") : t("next6.radarOff")}
      </button>
      {why && radar && (
        <p className="mt-1 text-[11px] text-muted dark:text-slate-400">
          {tr(radar.reason)}{" "}
          <a href="https://www.rainviewer.com" target="_blank" rel="noopener noreferrer" className="underline">
            {tr("Radar: MMS Trou aux Cerfs, via RainViewer")}
          </a>
        </p>
      )}
      {now && <p className="mt-1 font-bold text-rain dark:text-rain-soft">☔ {tr(rainNowHeadline(now, t))}</p>}
      {!now && radarLive && radar.nearestKm !== null && <p className="mt-1 text-sm font-semibold text-rain dark:text-rain-soft">📡 {t("next6.radarNear", { km: Math.max(1, Math.round(radar.nearestKm)) })}</p>}
      <p className={now ? "mt-0.5 text-sm" : "mt-1 font-semibold"}>{tr(now && !hours.slice(1).some((h) => h.rain !== "dry" && h.rain !== "unknown") ? t("next6.afterNowDry") : nextHoursHeadline(hours, t))}</p>
      <ol className="mt-3 grid grid-cols-6 gap-1.5" aria-label={tr("Chance of rain each hour")}>
        {hours.map((h, i) => {
          const raining = i === 0 && !!now;
          return (
          <li key={h.time} className="flex flex-col items-center gap-1 text-center">
            <div className="flex h-16 w-full items-end overflow-hidden rounded-xl bg-mist dark:bg-white/5" aria-hidden="true">
              <div className={`w-full rounded-xl ${raining ? COLOUR.likely : COLOUR[h.rain]}`} style={{ height: `${raining ? 100 : Math.max(8, h.pct ?? 0)}%` }} />
            </div>
            <span className="text-[11px] font-semibold text-muted dark:text-slate-400">{tr(h.label === "Now" ? t("next6.now") : h.label)}</span>
            <span className="text-xs font-bold text-rain dark:text-rain-soft">{raining ? `☔ ${t("next6.raining")}` : tr(h.pct === null ? "—" : `${h.pct}%`)}</span>
            <span className="text-[10px] text-muted dark:text-slate-400">{raining ? t(now.source === "radar" ? "next6.radarShort" : now.source === "reports" ? "next6.reported" : "next6.modelShort") : tr(h.mm === null ? "—" : h.mm >= 0.1 ? `${h.mm} mm` : t("next6.dryShort"))}</span>
            <span className="sr-only">{tr(raining ? "Raining now" : WORD[h.rain])}</span>
          </li>
          );
        })}
      </ol>
      <button type="button" onClick={() => window.dispatchEvent(new Event("lapli:open"))} className="mt-3 min-h-11 w-full rounded-xl border border-rain/30 px-3 py-2 text-sm font-semibold text-rain dark:text-rain-soft">
        ☔ {t("next6.reportAsk")}
      </button>
      <p className="mt-2 text-[11px] text-muted dark:text-slate-400">
        {record && (
          <>
            {tr(record)}{" "}
          </>
        )}
        {tr("% = chance of rain in that hour; mm = expected amount. \"Likely\" needs at least 60% and 0.5 mm.")} {t("next6.note")}{" "}
        <a href="https://www.rainviewer.com" target="_blank" rel="noopener noreferrer" className="underline">
          {tr("Weather data by RainViewer")}
        </a>
      </p>
    </section>
  );
}

function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

interface RadarView {
  status: "live" | "off" | "outside";
  reason: string;
  raining: boolean;
  heavy: boolean;
  nearestKm: number | null;
  frameTime: number | null;
}
