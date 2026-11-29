"use client";

import { useState } from "react";
import { useAppState } from "./AppState";
import { tr } from "@/lib/i18n";

export interface RadarState {
  status: "live" | "off" | "outside";
  frameTime: number | null;
  reason: string;
}

/** Green pulsing dot = Mauritius radar in use; grey = not in use. Tap for the reason. */
export function RadarPill({ radar, offText }: { radar: RadarState | null | undefined; offText?: string }) {
  const { t } = useAppState();
  const [why, setWhy] = useState(false);
  const live = radar?.status === "live";
  const hhmm = radar?.frameTime ? new Date(radar.frameTime * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Indian/Mauritius" }) : "";
  return (
    <div className="my-2">
      <button
        type="button"
        onClick={() => setWhy((w) => !w)}
        aria-expanded={why}
        className={`inline-flex min-h-8 items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${live ? "bg-emerald-600/10 text-emerald-700 ring-1 ring-emerald-600/40 dark:text-emerald-300" : "bg-navy/5 text-muted ring-1 ring-navy/15 dark:bg-white/5 dark:text-slate-400"}`}
      >
        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
          {live && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-60" />}
          <span className={`relative inline-flex h-2.5 w-2.5 rounded-full ${live ? "bg-emerald-500" : "bg-slate-400"}`} />
        </span>
        📡 {!radar ? t("next6.radarChecking") : live ? t("next6.radarLive", { time: hhmm }) : radar.status === "outside" ? tr("No radar here · forecast only") : tr(offText ?? "Radar not in use · forecast only")}
      </button>
      {why && radar && (
        <p className="mt-1 text-[11px] text-muted dark:text-slate-400">
          {tr(radar.reason)}{" "}
          <a href="https://www.rainviewer.com" target="_blank" rel="noopener noreferrer" className="underline">
            {tr("Radar: MMS Trou aux Cerfs, via RainViewer")}
          </a>
        </p>
      )}
    </div>
  );
}
