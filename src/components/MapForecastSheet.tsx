"use client";

import Link from "next/link";
import { useAppState } from "./AppState";
import { NextSixHours } from "./NextSixHours";
import { WeatherIcon } from "./WeatherIcon";
import { getLocality } from "@/data/localities";
import { useApi } from "@/lib/client/useApi";
import type { Forecast } from "@/lib/weather/types";
import { daySky, fmt } from "@/lib/weather/weather-codes";
import { shortDay, todayMU } from "@/lib/time";
import { tr } from "@/lib/i18n";

/** Tap a number on the map: this place's forecast pops up over the map. */
export function MapForecastSheet({ id, onClose }: { id: string; onClose: () => void }) {
  const { setLocation } = useAppState();
  const loc = getLocality(id);
  const api = useApi<Forecast>(loc ? `/api/forecast?loc=${id}` : null, { refreshMin: 15 });
  if (!loc) return null;
  const f = api.data;
  const today = todayMU();
  const days = f ? f.daily.filter((d) => d.date >= today).slice(0, 3) : [];
  return (
    <div
      role="dialog"
      aria-label={tr(loc.name)}
      className="fixed inset-x-0 bottom-16 z-50 mx-auto max-h-[62vh] max-w-xl overflow-y-auto rounded-t-3xl border-t border-navy/10 bg-white p-4 shadow-2xl lg:bottom-4 lg:rounded-3xl dark:border-white/10 dark:bg-night"
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <p className="text-lg font-bold">
            {tr(loc.name)} {f && <span className="font-normal">· {fmt(f.current.temperature, "°C")}</span>}
          </p>
          <p className="text-sm text-muted dark:text-slate-400">{tr(loc.district)}</p>
        </div>
        <button type="button" onClick={onClose} aria-label={tr("Close")} className="min-h-10 min-w-10 rounded-full bg-mist text-lg font-bold dark:bg-white/10">
          ✕
        </button>
      </div>
      {!f ? (
        <p className="py-4 text-sm">{api.error ? tr("Forecast unavailable") : tr("Loading…")}</p>
      ) : (
        <>
          <NextSixHours f={f} />
          <ul className="mt-3 grid grid-cols-3 gap-2">
            {days.map((d) => {
              const sky = daySky(d.weatherCode, d.rainProbabilityMax, d.precipitationSum);
              return (
                <li key={d.date} className="rounded-2xl bg-mist p-2 text-center text-sm dark:bg-white/5">
                  <p className="font-bold">{shortDay(d.date)}</p>
                  <div className="my-1 flex justify-center">
                    <WeatherIcon kind={sky.icon} size={32} />
                  </div>
                  <p className="text-xs">{tr(sky.label)}</p>
                  <p className="font-semibold">
                    {fmt(d.tempMax, "°")} / {fmt(d.tempMin, "°")}
                  </p>
                  <p className="text-xs text-rain dark:text-rain-soft">💧 {d.rainProbabilityMax ?? "—"}%</p>
                </li>
              );
            })}
          </ul>
        </>
      )}
      <Link
        href="/"
        onClick={() => setLocation(loc.id)}
        className="mt-3 block rounded-full bg-navy px-4 py-3 text-center text-sm font-semibold text-white dark:bg-teal-soft dark:text-navy"
      >
        {tr("Open full forecast")}
      </Link>
    </div>
  );
}
