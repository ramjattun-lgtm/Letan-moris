import { describe, expect, it } from "vitest";
import { applySignals, assessRiver, groundFactor, type RiverAssessment } from "@/lib/weather/intelligence/river.service";
import { riverReports } from "@/lib/weather/intelligence/river-watch.server";
import { runsAtLeast } from "@/lib/weather/providers/ensemble.provider";
import { tr } from "@/lib/i18n";

// TEST DATA ONLY.
const low: RiverAssessment = { level: "low", past3h: 1, next3h: 2, next6h: 3, max1h: null, message: "No heavy rain upstream in the last 3 hours or expected in the next 3." };
const none = { satRate: null, heavyReports: [], riverReports: { places: [], reporters: 0 }, runs: null };
const U = "the Moka range", D = "Port Louis";

describe("River watch: extra signals", () => {
  it("wet ground lowers the thresholds", () => {
    expect(groundFactor(null).factor).toBe(1);
    expect(groundFactor(50).factor).toBe(0.75);
    expect(groundFactor(90).factor).toBe(0.6);
    const hours = ["10", "11", "12", "13", "14", "15"].map((h) => ({ time: `2026-12-08T${h}:00`, mm: 3 })); // 9 mm past, 9 mm next
    expect(assessRiver(hours, U, D, "2026-12-08T13:10").level).toBe("low");
    expect(assessRiver(hours, U, D, "2026-12-08T13:10", 0.6).level).toBe("moderate"); // 18 ≥ 20×0.6
  });
  it("satellite heavy rain raises to moderate, never to high", () => {
    const a = applySignals(low, { ...none, satRate: 20 }, U, D);
    expect(a.level).toBe("moderate");
    expect(a.evidence[0]).toMatch(/^Satellite shows heavy rain over the Moka range/);
    expect(applySignals(low, { ...none, satRate: 1 }, U, D).level).toBe("low");
  });
  it("one 'river rising' report = moderate, two people = high", () => {
    expect(applySignals(low, { ...none, riverReports: { places: ["Port Louis"], reporters: 1 } }, U, D).level).toBe("moderate");
    const h = applySignals(low, { ...none, riverReports: { places: ["Port Louis", "Plaine Verte"], reporters: 2 } }, U, D);
    expect(h.level).toBe("high");
    expect(h.message).toMatch(/^The river may be rising now in Port Louis/);
  });
  it("forecast runs raise the level when 40% or more agree", () => {
    expect(applySignals(low, { ...none, runs: { total: 100, moderate: 45, high: 10 } }, U, D).level).toBe("moderate");
    expect(applySignals(low, { ...none, runs: { total: 100, moderate: 60, high: 41 } }, U, D).level).toBe("high");
    expect(applySignals(low, { ...none, runs: { total: 100, moderate: 20, high: 0 } }, U, D).level).toBe("low");
  });
  it("never lowers a level", () => {
    expect(applySignals({ ...low, level: "high" }, none, U, D).level).toBe("high");
  });
  it("only counts reports near the river and recent", () => {
    const now = 1_800_000_000;
    const reps = [
      { id: "1", loc: "curepipe", kind: "heavy" as const, time: now - 600, dev: "a" },
      { id: "2", loc: "curepipe", kind: "heavy" as const, time: now - 5000, dev: "b" }, // over an hour old
      { id: "3", loc: "port-louis", kind: "river" as const, time: now - 3000, dev: "c" },
      { id: "4", loc: "port-louis", kind: "river" as const, time: now - 2000, dev: "c" }, // same phone
      { id: "5", loc: "mahebourg", kind: "river" as const, time: now - 100, dev: "d" }, // elsewhere
    ];
    const s = riverReports(reps, ["curepipe"], ["port-louis"], now);
    expect(s.heavyReports).toEqual(["Curepipe"]);
    expect(s.riverReports).toEqual({ places: ["Port Louis"], reporters: 1 });
  });
  it("counts runs reaching each amount", () => {
    const times = ["2026-12-08T13:00", "2026-12-08T14:00", "2026-12-08T15:00", "2026-12-08T16:00"];
    const runs = Array.from({ length: 12 }, (_, i) => [i, i, i, 0]); // run i: 3i mm in 3 h
    const c = runsAtLeast({ models: [], times, runs }, "2026-12-08T13:00", 3, [15, 30])!;
    expect(c).toEqual({ total: 12, counts: [7, 2] });
    expect(runsAtLeast({ models: [], times, runs: runs.slice(0, 5) }, "2026-12-08T13:00", 3, [15])).toBeNull();
  });
  it("reasons read in French", () => {
    const a = applySignals(low, { ...none, runs: { total: 122, moderate: 15, high: 1 } }, U, D);
    expect(a.evidence[0]).toBe("Chance of heavy rain over the hills in the next 3 hours: low, about 1 in 8. Chance of very heavy rain: very low, less than 1 in 30.");
    expect(tr(a.evidence[0], {}, "fr")).toBe("Risque de fortes pluies sur les hauteurs dans les 3 prochaines heures : faible, environ 1 sur 8. Risque de pluies très fortes : très faible, moins de 1 sur 30.");
    expect(tr("Heavy rain reported upstream in the last hour: Curepipe.", {}, "fr")).toBe("Fortes pluies signalées en amont dans la dernière heure : Curepipe.");
  });
});
