"use client";

import { useEffect, useState } from "react";

import { ago, formatUtcAsMU } from "@/lib/time";
import type { DataProvenance } from "@/lib/weather/types";
import { tr } from "@/lib/i18n";

/** Freshness + source line shown under every block of forecast data. */
export function DataFreshness({ provenance, savedAt, stale }: { provenance?: DataProvenance | null; savedAt?: string | null; stale?: boolean }) {
  const when = provenance?.retrievedAt ?? savedAt;
  return (
    <p className="mt-3 text-[11px] text-muted dark:text-slate-400">
      {when ? <>{tr("Updated")} {tr(formatUtcAsMU(when))} ({tr(ago(when))}). </> : null}
      {tr("Model forecast")}{tr(provenance?.gridElevation !== null && provenance?.gridElevation !== undefined ? ` · model ground height ${Math.round(provenance.gridElevation)} m` : "")}.{" "}
      <a className="underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        {tr("Open-Meteo")}
      </a>
      {stale ? <strong className="ml-1 text-coral-ink dark:text-coral">{tr("Showing saved data.")}</strong> : null}
    </p>
  );
}

/** Clear banner when live data failed. */
export function ErrorBanner({ error, hasData, savedAt }: { error: string | null; hasData: boolean; savedAt: string | null }) {
  if (!error) return null;
  return (
    <div role="status" className="mb-4 rounded-2xl bg-coral/15 px-4 py-3 text-sm text-navy dark:text-slate-100">
      <strong>{tr("Live forecast unavailable right now.")}</strong>{" "}
      {tr(hasData && savedAt ? `Showing the last forecast saved on this device (${ago(savedAt)}). It may be out of date.` : tr("Please try again in a few minutes. No forecast is shown rather than guessing."))}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-3xl bg-navy/5 dark:bg-white/5 ${className}`} />;
}

export function ConfidenceChip({ level }: { level: "high" | "medium" | "low" }) {
  const cls = level === "high" ? "bg-teal/15 text-teal-ink dark:text-teal-soft" : level === "medium" ? "bg-coral/20 text-coral-ink dark:text-coral" : "bg-navy/10 text-muted dark:bg-white/10 dark:text-slate-300";
  return <span className={`chip ${cls}`}>{tr(level === "high" ? "High" : level === "medium" ? "Medium" : "Low")} {tr("confidence")}</span>;
}

/**
 * A forecast that is hours or days old must never look current. Shown whenever the data itself is old,
 * whatever the reason (no signal, the app left open in the background, a saved copy).
 */
export function StaleBanner({ dataAt, loading, onRefresh, maxHours = 3 }: { dataAt: string | null | undefined; loading: boolean; onRefresh: () => void; maxHours?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    const onShow = () => setNow(Date.now());
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, []);
  if (!dataAt || now - Date.parse(dataAt) < maxHours * 3600e3) return null;
  return (
    <div role="alert" className="mb-4 rounded-2xl border-2 border-coral bg-coral/15 px-4 py-3 text-sm text-navy dark:text-slate-100">
      <strong>
        {tr("This forecast is old")} ({tr(ago(dataAt))}).
      </strong>{" "}
      {tr("Past days are hidden. Connect to the internet and refresh for the latest forecast.")}
      <button type="button" onClick={onRefresh} disabled={loading} className="mt-2 block min-h-11 rounded-xl bg-coral px-4 py-2 font-bold text-white disabled:opacity-60">
        {tr(loading ? "Refreshing…" : "Refresh now")}
      </button>
    </div>
  );
}
