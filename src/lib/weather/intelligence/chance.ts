// Plain words for a chance: "low, about 1 in 8" instead of "15 of 122 (12%)".

export function chanceWord(pct: number): string {
  if (pct >= 90) return "very likely";
  if (pct >= 60) return "likely";
  if (pct >= 30) return "possible";
  if (pct >= 10) return "low";
  return "very low";
}

export function chanceOdds(pct: number): string {
  if (pct >= 95) return "almost certain";
  if (pct >= 50) return `about ${Math.round(pct / 10)} in 10`;
  if (pct < 3) return "less than 1 in 30";
  return `about 1 in ${Math.round(100 / pct)}`;
}

/** "low, about 1 in 8" */
export const chancePhrase = (pct: number) => `${chanceWord(pct)}, ${chanceOdds(pct)}`;

export const RUNS_EXPLAINED =
  "How we know: weather centres run their forecast many times with tiny changes (122 runs here). The share of runs that bring rain is the chance.";
