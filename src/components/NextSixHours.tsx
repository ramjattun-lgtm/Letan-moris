"use client";

import type { Forecast } from "@/lib/weather/types";
import { nextHours, nextHoursHeadline, rainNowHeadline, type HourRain } from "@/lib/weather/intelligence/next-hours";
import { useRainNow } from "@/lib/client/useRainNow";
import { useApi } from "@/lib/client/useApi";
import type { EnsembleNext } from "@/lib/weather/providers/ensemble.provider";
import { chancePhrase, RUNS_EXPLAINED } from "@/lib/weather/intelligence/chance";
import { hhmm } from "@/lib/time";
import { ruleForLocationId } from "@/lib/weather/intelligence/calibration";
import { useAppState } from "./AppState";
import { trackRecord } from "./AccuracyCard";
import { tr } from "@/lib/i18n";
import { RadarPill } from "./RadarPill";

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
  const rule = ruleForLocationId(location.id);
  const hours = nextHours(f.hourly, undefined, undefined, rule);
  const record = trackRecord(location);
  const ens = useApi<{ next: EnsembleNext | null }>(`/api/ensemble?loc=${location.id}`, { refreshMin: 30 });
  const en = ens.data?.next ?? null;
  const enPct = en ? Math.round((100 * en.wetRuns) / en.runs) : null;
  const { now, radar } = useRainNow(f, location);
  if (!hours.length) return null;
  const radarLive = radar?.status === "live";
  const wet = !!now || hours.some((h) => h.rain === "likely");
  return (
    <section className={`card ${wet ? "ring-1 ring-rain/40" : ""}`} aria-labelledby="next6-title">
      <h2 id="next6-title" className="label">
        {t("next6.title")}
      </h2>
      <RadarPill radar={radar} offText="Radar not in use · reports and forecast" outsideText="No radar here · reports and forecast" />
      {now && <p className="mt-1 font-bold text-rain dark:text-rain-soft">☔ {tr(rainNowHeadline(now, t))}</p>}
      {!now && (radarLive || radar?.status === "satellite") && radar?.nearestKm != null && (
        <p className="mt-1 text-sm font-semibold text-rain dark:text-rain-soft">
          {radarLive ? "📡" : "🛰️"} {t(radarLive ? "next6.radarNear" : "next6.satNear", { km: Math.max(1, Math.round(radar.nearestKm)) })}
        </p>
      )}
      <p className={now ? "mt-0.5 text-sm" : "mt-1 font-semibold"}>{tr(now && !hours.slice(1).some((h) => h.rain !== "dry" && h.rain !== "unknown") ? t("next6.afterNowDry") : nextHoursHeadline(hours, t, rule))}</p>
      {en && enPct !== null && (
        <p className="mt-2 rounded-xl bg-sky-500/10 px-3 py-2 text-sm font-semibold text-sky-700 ring-1 ring-sky-500/40 dark:bg-sky-400/15 dark:text-sky-200">
          🎲 {tr(ensembleLine(en, enPct))}
          {/* The runs and the single forecast disagree: say so plainly. */}
          {hours.some((h) => h.rain === "likely") && enPct <= 25 ? ` ${tr("Most of the other forecast runs stay dry, so treat the rain as possible rather than likely.")}` : ""}
          {!hours.some((h) => h.rain !== "dry" && h.rain !== "unknown") && enPct >= 50 ? ` ${tr("Many of the other forecast runs bring rain even though the main forecast looks dry: keep an umbrella handy.")}` : ""}
          <span className="mt-1 block text-xs font-normal opacity-80">{tr(RUNS_EXPLAINED)}</span>
        </p>
      )}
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
            <span className="text-[10px] text-muted dark:text-slate-400">{raining ? t(now.source === "radar" ? "next6.radarShort" : now.source === "satellite" ? "next6.satShort" : now.source === "reports" ? "next6.reported" : "next6.modelShort") : tr(h.mm === null ? "—" : h.mm >= 0.1 ? `${h.mm} mm` : (h.pct ?? 0) >= 30 ? t("next6.trace") : t("next6.dryShort"))}</span>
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
        {tr(`% = chance of rain in that hour; mm = expected amount. "Likely" needs at least ${rule.likelyPct}% and 0.5 mm.`)}{rule.why ? ` ${tr(rule.why)}` : ""} {t("next6.note")}{" "}
        <a href="https://www.rainviewer.com" target="_blank" rel="noopener noreferrer" className="underline">
          {tr("Weather data by RainViewer")}
        </a>
      </p>
    </section>
  );
}

/** "Chance of rain in the next 6 hours: likely, about 7 in 10. If it rains, most likely from about 15:00." */
export function ensembleLine(en: EnsembleNext, pct: number): string {
  const by = en.firstHalf && pct >= 50 ? ` If it rains, most likely from about ${hhmm(en.firstHalf)}.` : "";
  return `Chance of rain in the next 6 hours: ${chancePhrase(pct)}.${by}`;
}
