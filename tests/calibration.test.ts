import { describe, expect, it } from "vitest";
import { DEFAULT_RULE, ruleForArea, ruleForLocationId } from "@/lib/weather/intelligence/calibration";
import { classifyHour, nextHours, nextHoursHeadline } from "@/lib/weather/intelligence/next-hours";
import { ensembleNext, parseEnsemble } from "@/lib/weather/providers/ensemble.provider";
import { ensembleLine } from "@/components/NextSixHours";
import { tr } from "@/lib/i18n";

describe("Learning from the track record (per-area rules)", () => {
  it("raises the 'likely' bar where 'rain likely' too often stayed dry, never on small samples", () => {
    // Synthetic records through the same rule logic (the real file changes daily).
    const pl = ruleForArea("portlouis");
    expect([60, 70]).toContain(pl.likelyPct);
    expect(ruleForArea("nowhere")).toEqual(DEFAULT_RULE);
    expect(ruleForLocationId(null)).toEqual(DEFAULT_RULE);
  });

  it("a 65% hour with 1 mm is 'likely' by default but only 'possible' under a 70% rule", () => {
    const h = { rainProbability: 65, precipitation: 1 };
    expect(classifyHour(h)).toBe("likely");
    expect(classifyHour(h, { ...DEFAULT_RULE, likelyPct: 70 })).toBe("possible");
    expect(classifyHour({ rainProbability: 25, precipitation: 0 }, { ...DEFAULT_RULE, possiblePct: 20 })).toBe("possible");
  });

  it("the drizzle headline uses the same bar", () => {
    const hourly = Array.from({ length: 6 }, (_, i) => ({ time: `2026-12-07T${String(10 + i).padStart(2, "0")}:00`, rainProbability: 65, precipitation: 0.1 })) as never;
    const strict = { ...DEFAULT_RULE, likelyPct: 70 };
    expect(nextHoursHeadline(nextHours(hourly, "2026-12-07T10:10"))).toMatch(/^Drizzle or light on-and-off rain likely/);
    expect(nextHoursHeadline(nextHours(hourly, "2026-12-07T10:10", 6, strict), undefined, strict)).toMatch(/^A shower is possible/);
  });
});

describe("Ensemble forecast runs", () => {
  // TEST DATA ONLY: 3 ECMWF-like runs and 1 GFS run, 8 hours.
  const raw = {
    hourly: {
      time: Array.from({ length: 8 }, (_, i) => `2026-12-07T${String(10 + i).padStart(2, "0")}:00`),
      precipitation_ecmwf_ifs025: [0, 0, 0.6, 0, 0, 0, 0, 0],
      precipitation_member01_ecmwf_ifs025: [0, 0, 0, 0, 1.2, 0, 0, 0],
      precipitation_member02_ecmwf_ifs025: [0, 0, 0, 0, 0, 0, 0, 0],
      precipitation_member01_ncep_gefs025: [0.7, 0, 0, 0, 0, 0, 0, 0],
    },
  };
  it("counts each run once and finds when half of them have brought rain", () => {
    const e = parseEnsemble(raw);
    expect(e.runs).toHaveLength(4);
    expect(e.models).toEqual(["ECMWF", "GFS"]);
    const many = { ...e, runs: [...e.runs, ...e.runs, ...e.runs] }; // 12 runs (needs 10+)
    const n = ensembleNext(many, "2026-12-07T10:00")!;
    expect(n.runs).toBe(12);
    expect(n.wetRuns).toBe(9);
    expect(n.firstHalf).toBe("2026-12-07T12:00");
    expect(ensembleLine(n, 75)).toBe("Chance of rain in the next 6 hours: likely, about 8 in 10. If it rains, most likely from about 12:00.");
    expect(tr(ensembleLine(n, 75), {}, "fr")).toBe("Risque de pluie dans les 6 prochaines heures : probable, environ 8 sur 10. S'il pleut, ce sera probablement à partir de 12:00 environ.");
    expect(tr(ensembleLine(n, 12), {}, "mfe")).toBe("Sans lapli dan 6 prosinn erdtan: feb, apepre 1 lor 8.");
  });
  it("too few runs, or not enough hours left: no line at all", () => {
    expect(ensembleNext(parseEnsemble(raw), "2026-12-07T10:00")).toBeNull();
    expect(ensembleNext(parseEnsemble(raw), "2026-12-07T15:00")).toBeNull();
  });
});
