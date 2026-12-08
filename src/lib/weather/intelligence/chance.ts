// Plain words for a chance: "12% (low)" instead of "15 of 122 runs".

export function chanceWord(pct: number): string {
  if (pct >= 90) return "very likely";
  if (pct >= 60) return "likely";
  if (pct >= 30) return "possible";
  if (pct >= 10) return "low";
  return "very low";
}

/** "12% (low)" */
export const chancePhrase = (pct: number) => `${pct}% (${chanceWord(pct)})`;

export const RUNS_EXPLAINED =
  "How we know: weather centres run their forecast many times with tiny changes (122 runs here). The share of runs that bring rain is the chance.";
