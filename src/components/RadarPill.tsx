"use client";

import { useState } from "react";
import { useAppState } from "./AppState";
import { tr } from "@/lib/i18n";

export interface RadarState {
  status: "live" | "satellite" | "off" | "outside";
  frameTime: number | null;
  reason: string;
}

/** Green pulsing dot = Mauritius radar in use; grey = not in use. Tap for the reason. */
export function RadarPill({ radar, offText, outsideText }: { radar: RadarState | null | undefined; offText?: string; outsideText?: string }) {
  const { t } = useAppState();
  const [why, setWhy] = useState(false);
  const live = radar?.status === "live";
  const sat = radar?.status === "satellite";
  const hhmm = radar?.frameTime ? new Date(radar.frameTime * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Indian/Mauritius" }) : "";
  return (
    <div className="my-2">
      <button
        type="button"
        onClick={() => setWhy((w) => !w)}
        aria-expanded={why}
        className={`inline-flex min-h-8 items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${live ? "bg-emerald-600/10 text-emerald-700 ring-1 ring-emerald-600/40 dark:text-emerald-300" : sat ? "bg-sky-600/10 text-sky-700 ring-1 ring-sky-600/40 dark:text-sky-300" : "bg-navy/5 text-muted ring-1 ring-navy/15 dark:bg-white/5 dark:text-slate-400"}`}
      >
        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
          {(live || sat) && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-60 ${live ? "bg-emerald-500" : "bg-sky-500"}`} />}
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${live ? "bg-emerald-500" : sat ? "bg-sky-500" : "bg-slate-400"}`} />
        </span>
        {sat ? "🛰️" : "📡"} {!radar ? t("next6.radarChecking") : live ? t("next6.radarLive", { time: hhmm }) : sat ? t("next6.satLive", { time: hhmm }) : radar.status === "outside" ? tr(outsideText ?? "No radar here · forecast only") : tr(offText ?? "Radar not in use · forecast only")}
      </button>
      {why && radar && (
        <p className="mt-1 text-[11px] text-muted dark:text-slate-400">
          {tr(radar.reason)}{" "}
          <a href={sat ? "https://view.eumetsat.int" : "https://www.rainviewer.com"} target="_blank" rel="noopener noreferrer" className="underline">
            {tr(live ? "Radar: MMS Trou aux Cerfs, via RainViewer" : sat ? "Satellite rain rate: EUMETSAT H SAF (H63)" : "Weather data by RainViewer")}
          </a>
        </p>
      )}
    </div>
  );
}
