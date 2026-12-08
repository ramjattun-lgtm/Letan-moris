"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useAppState } from "./AppState";
import { Skeleton } from "./Status";
import { useApi } from "@/lib/client/useApi";
import type { CycloneStatus } from "@/lib/weather/providers/gdacs.provider";
import { dayLabel, hhmm } from "@/lib/time";
import { utcToMU } from "@/lib/weather/intelligence/storm-impact.service";
import { tr } from "@/lib/i18n";
import { TcAnalysisBox } from "./TcAnalysisBox";
import type { TcAnalysis } from "@/lib/weather/intelligence/tc-ensemble.service";

const CycloneMap = dynamic(() => import("./CycloneMap").then((m) => m.CycloneMap), { ssr: false, loading: () => <Skeleton className="h-64" /> });

const when = (iso: string | null) => (iso ? ` around ${dayLabel(utcToMU(iso).slice(0, 10))} ${hhmm(utcToMU(iso))}` : "");

/** Top of Today: when a tropical system is active in the South-West Indian Ocean, show its track. Hidden otherwise. */
export function HomeCyclone() {
  const { island, ready } = useAppState();
  const api = useApi<CycloneStatus>(ready ? "/api/cyclones" : null, { refreshMin: 15 });
  const systems = api.data?.systems ?? [];
  const tca = useApi<{ analyses: (TcAnalysis & { systemId: string })[] }>(ready && systems.length ? "/api/tc-analysis" : null, { refreshMin: 30 });
  const analyses = tca.data?.analyses ?? [];
  if (!systems.length) return null;
  const nearest = systems[0];
  const isl = island === "rodrigues" ? "rodrigues" : "mauritius";
  const name = isl === "rodrigues" ? "Rodrigues" : "Mauritius";
  const close = nearest.closest?.[isl] ?? null;
  return (
    <section className="card ring-2 ring-[#D9480F]" aria-label={tr("Active tropical system")}>
      <p className="chip bg-rain/15 text-rain dark:text-rain-soft">{tr("INTERNATIONAL MONITORING, NOT AN MMS WARNING")}</p>
      <h2 className="mt-2 text-lg font-bold">
        🌀 {tr(systems.length > 1 ? `${systems.length} active tropical systems` : "Active tropical system")}: {tr(nearest.name)}
      </h2>
      <p className="mt-1 text-sm">
        {tr(`About ${nearest.distanceKm[isl].toLocaleString()} km ${nearest.bearingFrom[isl]} of ${name}.`)}
        {nearest.maxWindKmh !== null ? ` ${tr(`Maximum winds about ${nearest.maxWindKmh} km/h.`)}` : ""}
      </p>
      {close && (
        <p className="mt-1 text-sm font-semibold">
          {tr(`Closest forecast approach to ${name}: about ${close.km.toLocaleString()} km ${close.bearing}${when(close.time)}.`)}
        </p>
      )}
      <div className="mt-3">
        <CycloneMap systems={systems} compact ensemble={analyses} />
      </div>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted dark:text-slate-400">
        <span><span className="font-bold text-navy dark:text-white">━</span> {tr("past track")}</span>
        <span><span className="font-bold text-[#D9480F]">┅</span> {tr("forecast track")}</span>
        <span><span className="inline-block h-2.5 w-3 rounded-sm bg-[#F2A541]/40 align-middle" /> {tr("uncertainty cone")}</span>
      </p>
      {analyses.find((x) => x.systemId === nearest.id) && <TcAnalysisBox a={analyses.find((x) => x.systemId === nearest.id)!} island={isl} />}
      <p className="mt-2 text-sm">
        <strong>{tr("Always check Mauritius Meteorological Services (MMS)")}</strong> {tr("for official cyclone warnings.")}
      </p>
      <Link href="/cyclone" className="mt-3 block rounded-full bg-navy px-4 py-3 text-center text-sm font-semibold text-white dark:bg-teal-soft dark:text-navy">
        {tr("Open the Cyclone page")}
      </Link>
      <p className="mt-2 text-[11px] text-muted dark:text-slate-400">{tr("Source: Global Disaster Alert and Coordination System, GDACS.")}</p>
    </section>
  );
}
