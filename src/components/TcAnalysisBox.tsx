"use client";

import type { TcAnalysis } from "@/lib/weather/intelligence/tc-ensemble.service";
import { tr } from "@/lib/i18n";

/** Letan Moris's own reading of the computer forecast runs for one storm. Never a warning. */
export function TcAnalysisBox({ a, island }: { a: TcAnalysis; island: "mauritius" | "rodrigues" }) {
  const order = island === "rodrigues" ? (["rodrigues", "mauritius"] as const) : (["mauritius", "rodrigues"] as const);
  return (
    <div className="mt-3 rounded-2xl bg-sky-500/10 p-3 ring-1 ring-sky-500/40 dark:bg-sky-400/10">
      <p className="text-sm font-bold text-sky-800 dark:text-sky-200">🧭 {tr("Our own analysis of the forecast runs")}</p>
      <div className="mt-2 space-y-2">
        {order.map((k) => {
          const o = a.islands[k];
          if (!o) return null;
          const pct = o.within[300];
          return (
            <div key={k}>
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-semibold">{tr(k === "mauritius" ? "Mauritius" : "Rodrigues")}</span>
                <span className="font-bold">{tr(`${pct}% of runs within 300 km`)}</span>
              </div>
              <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-white/70 dark:bg-white/10" aria-hidden="true">
                <div className={`h-full rounded-full ${pct >= 30 ? "bg-[#D9480F]" : pct >= 10 ? "bg-coral" : "bg-teal"}`} style={{ width: `${Math.max(pct, 2)}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <ul className="mt-2 space-y-1 text-sm">
        {a.lines.map((l) => (
          <li key={l}>• {tr(l)}</li>
        ))}
      </ul>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted dark:text-slate-400">
        <span><span className="font-bold text-[#2563EB]">━</span> {tr("European runs")}</span>
        <span><span className="font-bold text-[#7C3AED]">━</span> {tr("American runs")}</span>
        <span><span className="font-bold text-[#1D4ED8]">┈</span> {tr("average of all runs")}</span>
      </p>
      <p className="mt-2 text-xs text-muted dark:text-slate-400">
        {tr("This is Letan Moris's reading of computer models (ECMWF and NOAA GEFS), not an official forecast. Only MMS issues cyclone warnings.")}
      </p>
    </div>
  );
}
