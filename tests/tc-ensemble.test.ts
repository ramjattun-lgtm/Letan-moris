import { describe, expect, it } from "vitest";
import { analyse, collectRuns, islandOutlook, shortStormName, type RawEnsemble, type RunPoint } from "@/lib/weather/intelligence/tc-ensemble.service";

// TEST DATA ONLY: invented runs. 20 runs head straight for Rodrigues, 20 pass far to the east.
const now = Date.parse("2026-12-08T12:00Z");
const run = (endLat: number, endLon: number): RunPoint[] => Array.from({ length: 21 }, (_, i) => [i * 6, -10 + ((endLat + 10) * i) / 20, 70 + ((endLon - 70) * i) / 20, 150, 960]);
const ens: RawEnsemble = {
  generatedAt: "2026-12-08T12:00Z",
  models: [
    { model: "ECMWF ensemble", base: "2026-12-08T12:00Z", storms: [{ id: "04S", name: "TEST", named: true, tracks: Array.from({ length: 20 }, () => run(-19.7, 63.4)) }] },
    { model: "GEFS ensemble (NOAA)", base: "2026-12-08T12:00Z", storms: [{ id: "05S", name: null, named: true, tracks: Array.from({ length: 20 }, () => run(-25, 80)) }] },
  ],
};

describe("Our cyclone analysis from forecast runs", () => {
  it("matches each model's storm by position and counts the runs", () => {
    expect(collectRuns(ens, { lat: -10, lon: 70 }, now)).toHaveLength(40);
    expect(collectRuns(ens, { lat: -30, lon: 40 }, now)).toHaveLength(0); // nothing near
  });
  it("gives the share of runs passing near each island", () => {
    const runs = collectRuns(ens, { lat: -10, lon: 70 }, now);
    const r = islandOutlook(runs, "rodrigues")!;
    expect(r.within[150]).toBe(50);
    expect(r.within[300]).toBe(50);
    expect(islandOutlook(runs, "mauritius")!.within[150]).toBe(0);
  });
  it("notices when the two models disagree", () => {
    const a = analyse(ens, { name: "Test", lat: -10, lon: 70 }, now)!;
    expect(a.runs).toBe(40);
    expect(a.lines[0]).toBe("We looked at 40 computer forecast runs (20 European ECMWF, 20 American GEFS).");
    expect(a.lines.some((l) => l.startsWith("The European and American models differ"))).toBe(true);
    expect(a.agreement).not.toBe("high");
  });
  it("ignores runs that are too old", () => {
    expect(analyse(ens, { name: "Test", lat: -10, lon: 70 }, now + 3 * 86400_000)).toBeNull();
  });
  it("short storm names", () => {
    expect(shortStormName("Tropical Cyclone BERTRAND-27")).toBe("Bertrand");
    expect(shortStormName("Intense Tropical Cyclone ALICE-26")).toBe("Alice");
  });
});
