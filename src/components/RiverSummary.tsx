"use client";

import Link from "next/link";
import { useAppState } from "./AppState";
import { useApi } from "@/lib/client/useApi";
import type { RiverLevel } from "@/lib/weather/intelligence/river.service";
import { tr } from "@/lib/i18n";

interface RiverLite {
  id: string;
  name: string;
  level: RiverLevel | null;
  downstream: string[];
}

const DOT: Record<RiverLevel | "none", string> = { high: "bg-[#D9480F]", moderate: "bg-coral", low: "bg-teal", none: "bg-slate-300 dark:bg-slate-600" };
const LABEL: Record<RiverLevel, string> = { high: "High", moderate: "Moderate", low: "Low" };

/** "Rivière du Pouce" → "Pouce", "Rivière des Créoles" → "Créoles". */
export const shortRiver = (name: string) => name.replace(/^Rivière (du |des |de la |de |d')?/, "").replace(/ \(Rodrigues\)$/, "");

/** River watch at a glance on Today: one coloured dot per river; tap to open River watch. */
export function RiverSummary() {
  const { island, location, ready } = useAppState();
  const api = useApi<{ island: string; rivers: RiverLite[] }>(ready ? `/api/rivers?island=${island}` : null, { refreshMin: 15 });
  const d = api.data && api.data.island === island ? api.data : null;
  const rivers = d?.rivers ?? [];
  const raised = rivers.filter((r) => r.level === "high" || r.level === "moderate");
  const high = raised.some((r) => r.level === "high");
  const mine = raised.filter((r) => r.downstream.includes(location.id));
  const headline = !d
    ? api.loading
      ? "Loading…"
      : "Rain over the hills that feed each river."
    : raised.length === 0
      ? `All ${rivers.length} rivers: low. No heavy rain over the hills.`
      : [
          `${raised.length} of ${rivers.length} rivers raised.`,
          ...(["high", "moderate"] as const).map((lv) => {
            const xs = raised.filter((r) => r.level === lv).map((r) => shortRiver(r.name));
            return xs.length ? `${LABEL[lv]}: ${xs.join(", ")}.` : "";
          }),
        ]
          .filter(Boolean)
          .join(" ");
  return (
    <Link
      href="/rivers"
      aria-label={tr("Open River watch")}
      className={`card block hover:bg-white/80 ${high ? "ring-2 ring-[#D9480F]" : raised.length ? "ring-2 ring-coral" : ""}`}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="label">🌊 {tr("River watch")}</span>
        <span aria-hidden="true" className="text-teal-ink dark:text-teal-soft">→</span>
      </span>
      <span className={`mt-1 block ${raised.length ? "font-semibold" : "text-sm"}`}>{tr(headline)}</span>
      {mine.length > 0 && (
        <span className="mt-1 block text-sm font-bold text-[#A61E1E] dark:text-[#FFB4B4]">
          {tr(`Your place is downstream of ${mine.map((r) => r.name).join(" and ")}.`)}
        </span>
      )}
      {rivers.length > 0 && (
        <span className="mt-2 flex flex-wrap gap-1.5">
          {rivers.map((r) => (
            <span key={r.id} className="inline-flex items-center gap-1.5 rounded-full bg-mist px-2 py-1 text-xs font-semibold dark:bg-white/5">
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${DOT[r.level ?? "none"]}`} />
              {tr(shortRiver(r.name))}
              <span className="sr-only">: {tr(r.level ? LABEL[r.level] : "—")}</span>
            </span>
          ))}
        </span>
      )}
      <span className="mt-2 flex gap-3 text-[11px] text-muted dark:text-slate-400">
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT.low}`} />{tr("Low")}</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT.moderate}`} />{tr("Moderate")}</span>
        <span className="inline-flex items-center gap-1"><span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT.high}`} />{tr("High")}</span>
        <span>· {tr("rain upstream, not river levels")}</span>
      </span>
    </Link>
  );
}
