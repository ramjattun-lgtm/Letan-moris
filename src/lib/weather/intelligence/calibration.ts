// Learning from our own track record (src/data/accuracy.json, rebuilt every day for the last 30 days).
// Where "rain likely" has too often stayed dry in an area, that area needs a stronger signal before we
// say "likely"; where "dry" has too often been rained on, a weaker signal is enough for "possible".
// Small samples never move the rules.
import accuracy from "@/data/accuracy.json";
import { getLocality } from "@/data/localities";
import { climateKeyFor } from "./climate.service";

export interface RainRule {
  likelyPct: number; // hour: "rain likely" needs this chance (and 0.5 mm+)
  possiblePct: number; // hour: "showers possible" from this chance (or 0.2 mm+)
  area: string | null;
  why: string | null; // plain words when the rule differs from the default
}

export const DEFAULT_RULE: RainRule = { likelyPct: 60, possiblePct: 30, area: null, why: null };

type Said = { days: number; rained?: number; stayedDry?: number };
type AreaRecord = { days: number; said: { likely: Said; possible: Said; dry: Said }; falseAlarms: number; missed: number };

const MIN_CASES = 10; // at least this many "likely" (or "dry") days in 30 before we adjust
const regions = (accuracy as unknown as { regions: Record<string, { rain: AreaRecord }> }).regions;

export function ruleForArea(area: string | null | undefined): RainRule {
  const r = area ? regions?.[area]?.rain : undefined;
  if (!r) return DEFAULT_RULE;
  const L = r.said.likely;
  const D = r.said.dry;
  let likelyPct = DEFAULT_RULE.likelyPct;
  let possiblePct = DEFAULT_RULE.possiblePct;
  const notes: string[] = [];
  if (L.days >= MIN_CASES && (L.rained ?? 0) / L.days < 0.75) {
    likelyPct = 70;
    notes.push(`"Rain likely" stayed dry on ${L.days - (L.rained ?? 0)} of ${L.days} days here in the last 30 days, so we now need a 70% chance before saying it`);
  }
  if (D.days >= MIN_CASES && (D.days - (D.stayedDry ?? 0)) / D.days > 0.2) {
    possiblePct = 20;
    notes.push(`"Dry" was rained on ${D.days - (D.stayedDry ?? 0)} of ${D.days} days here, so showers count as possible from 20%`);
  }
  return { likelyPct, possiblePct, area: area ?? null, why: notes.length ? `${notes.join("; ")}.` : null };
}

export function ruleForLocationId(id: string | null | undefined): RainRule {
  const loc = id ? getLocality(id) : undefined;
  return loc ? ruleForArea(climateKeyFor(loc)) : DEFAULT_RULE;
}

/** "When we said rain likely here, it rained on 10 of 14 days" — for the 6-hour card. */
export function likelyRecord(area: string | null | undefined): { days: number; rained: number } | null {
  const r = area ? regions?.[area]?.rain : undefined;
  return r && r.said.likely.days >= 5 ? { days: r.said.likely.days, rained: r.said.likely.rained ?? 0 } : null;
}
