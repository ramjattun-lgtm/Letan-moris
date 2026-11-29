import { describe, expect, it } from "vitest";
import { normaliseForecast } from "@/lib/weather/providers/open-meteo.provider";
import { buildSnapshot, POST_REGIONS } from "@/lib/social/content/post-builder";
import { activeOfficial, checkReelPlan, forecastReelPlan, mmsCaption, mmsReelPlan, reelAlertLines, reelSlot } from "@/lib/social/content/reel";
import { riverAlerts } from "@/lib/community/area-alerts";
import type { Forecast } from "@/lib/weather/types";
import { fakeOpenMeteo, hoursOf } from "./fixtures";
import fs from "node:fs";

// TEST DATA ONLY.
function forecasts(date: string, rain: Record<string, Record<number, [number, number]>> = {}) {
  const out: Record<string, Forecast> = {};
  for (const r of POST_REGIONS) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const raw = fakeOpenMeteo(date, rain[r.locId] ?? {}) as Record<string, any>;
    const time = hoursOf(date, 168);
    for (const k of Object.keys(raw.hourly)) if (k !== "time") raw.hourly[k] = time.map((_: string, j: number) => raw.hourly[k][j % 24]);
    raw.hourly.time = time;
    raw.__fetchedAt = "2026-11-20T01:30:00Z";
    out[r.locId] = normaliseForecast(r.locId, raw);
  }
  return out;
}

const NOW = "2026-11-20T05:45";
const snap = () => buildSnapshot("morning", forecasts("2026-11-20", { curepipe: { 14: [80, 3], 15: [70, 2] }, "centre-de-flacq": { 10: [40, 0.3] } }), NOW);
const none = { mauritius: { status: "not-entered" as const, headline: "", sourceUrl: "", issuedAtMU: "", enteredAtMU: "" }, rodrigues: { status: "not-entered" as const, headline: "", sourceUrl: "", issuedAtMU: "", enteredAtMU: "" } };

describe("Facebook reels", () => {
  it("makes reels for the three daily slots only", () => {
    expect(["morning", "midday", "evening"].every((s) => reelSlot(s as never))).toBe(true);
    expect(reelSlot("weekend")).toBe(false);
  });

  it("shows all six areas with the same numbers as the caption and the calibrated symbols", () => {
    const s = snap();
    const p = forecastReelPlan(s, NOW);
    expect(p.rows).toHaveLength(6);
    expect(p.title).toEqual(["Today", "Aujourd'hui", "Zordi"]);
    const plateau = p.rows.find((r) => r.key === "plateau")!;
    expect(plateau.sym).toBe("likely");
    expect(plateau.window).toBe("14:00–16:00");
    expect(p.rows.find((r) => r.key === "east")!.sym).toBe("possible");
    expect(p.rows.find((r) => r.key === "west")!.sym).toBe("dry");
    expect(checkReelPlan(p, [], s.text).failures).toEqual([]);
    if (process.env.REEL_SAMPLE) fs.writeFileSync(process.env.REEL_SAMPLE, JSON.stringify({ plan: { ...p, alert: ["🌧️ Heavy-rain risk, next 24 hours: high in Central Plateau. Avoid flood-prone roads.", "🏞️ River watch: rain over the hills feeding Rivière du Pouce. Rivers can rise fast downstream. Keep away from fords and river banks."] }, title: s.title, text: s.text, snapshot: s }));
  });

  it("alerts never use the words warning or official, and include River watch and quakes", () => {
    const s = snap();
    const regions = s.sections[0].regions.map((r) => (r.key === "plateau" ? { ...r, heavyRisk: "high" as const } : r));
    const lines = reelAlertLines(regions, { rivers: [{ name: "Rivière du Pouce", level: "high" }, { name: "GRSE", level: "low" }], quakes: [{ mag: 6.4, place: "Mid-Indian Ridge" }] });
    expect(lines).toHaveLength(3);
    expect(lines.join(" ")).toContain("River watch: rain over the hills feeding Rivière du Pouce");
    expect(lines.join(" ")).not.toMatch(/\bwarning\b|\bofficial\b/i);
    expect(reelAlertLines(s.sections[0].regions, { rivers: [{ name: "X", level: "low" }] })).toEqual([]);
  });

  it("pauses forecast reels while an MMS warning is in force, and checks the MMS wording is unchanged", () => {
    const s = snap();
    const official = activeOfficial({ ...none, mauritius: { status: "warning", headline: "Cyclone warning Class II in force in Mauritius", sourceUrl: "https://metservice.intnet.mu", issuedAtMU: "2026-11-20 05:10", enteredAtMU: "2026-11-20 05:20" } });
    expect(official).toHaveLength(1);
    expect(checkReelPlan(forecastReelPlan(s, NOW), official, s.text).ok).toBe(false);
    const m = mmsReelPlan("morning", NOW, NOW, official);
    const cap = mmsCaption(official);
    expect(cap.text).toContain('"Cyclone warning Class II in force in Mauritius"');
    expect(cap.title).toBe("MMS warning in force · Mauritius 2026-11-20 05:10");
    expect(checkReelPlan(m, official, cap.text).ok).toBe(true);
    const changed = activeOfficial({ ...none, mauritius: { status: "warning", headline: "Cyclone warning Class III in force in Mauritius", sourceUrl: "x", issuedAtMU: "2026-11-20 10:10", enteredAtMU: "" } });
    expect(checkReelPlan(m, changed, cap.text).failures).toContain("The MMS warning has changed since this reel was made.");
    expect(checkReelPlan(m, [], cap.text).ok).toBe(false);
    expect(activeOfficial(none)).toEqual([]);
  });

  it("River watch HIGH sends a phone alert to the areas downstream", () => {
    const a = riverAlerts([{ id: "pouce", name: "Rivière du Pouce", level: "high", message: "Heavy rain over the Moka range.", downstream: ["port-louis"] }, { id: "x", name: "X", level: "moderate", message: "", downstream: ["port-louis"] }], NOW);
    expect(Object.keys(a)).toEqual(["portlouis"]);
    expect(a.portlouis[0].title).toBe("River watch: Rivière du Pouce could rise fast");
    expect(a.portlouis[0].body).toContain("not a river-level measurement");
  });
});

import { rainNow, rainNowHeadline } from "@/lib/weather/intelligence/next-hours";
describe("Raining now (Triolet, 29 Nov 2026: raining while the hour showed 43%)", () => {
  it("a report fades after 30 minutes when nobody says the rain stopped", () => {
    expect(rainNow({ currentMm: 0, nowSec: 1_800_000_000, reports: [{ id: "a", kind: "light", time: 1_800_000_000 - 29 * 60, km: 1 }] })?.lastMin).toBe(29);
    expect(rainNow({ currentMm: 0, nowSec: 1_800_000_000, reports: [{ id: "a", kind: "light", time: 1_800_000_000 - 31 * 60, km: 1 }] })).toBeNull();
  });
  const now = 1_800_000_000;
  it("uses nearby reports from the last 45 minutes, counting phones once", () => {
    const r = rainNow({ currentMm: 0, nowSec: now, reports: [
      { id: "a", dev: "p1", kind: "light", time: now - 600, km: 1.2 },
      { id: "b", dev: "p1", kind: "light", time: now - 300, km: 1.2 },
      { id: "c", dev: "p2", kind: "heavy", time: now - 1200, km: 3.9 },
      { id: "f", dev: "p5", kind: "heavy", time: now - 2000, km: 1 },
      { id: "d", dev: "p3", kind: "light", time: now - 4000, km: 1 },
      { id: "e", dev: "p4", kind: "light", time: now - 100, km: 9 },
    ] });
    expect(r).toEqual({ source: "reports", reports: 2, heavy: true, lastMin: 5 });
    expect(rainNowHeadline(r!)).toBe("Heavy rain now nearby: reported by 2 people within 5 km, latest 5 min ago.");
  });
  it("a newer 'rain has stopped' report cancels older rain reports and the model", () => {
    expect(rainNow({ currentMm: 0.4, nowSec: now, reports: [{ id: "a", kind: "light", time: now - 900, km: 1 }, { id: "b", kind: "stopped", time: now - 200, km: 2 }] })).toBeNull();
  });
  it("falls back to the model's latest rain value, else nothing", () => {
    expect(rainNow({ currentMm: 0.3, nowSec: now, reports: [] })).toEqual({ source: "model", reports: 0, heavy: false, lastMin: 0 });
    expect(rainNow({ currentMm: 0, nowSec: now, reports: [] })).toBeNull();
  });
});

describe("Thunder in reels", () => {
  it("adds a ⚡ line for areas with 2+ storm hours, never the words warning/official", () => {
    const s = snap();
    const regions = s.sections[0].regions.map((r) => (r.key === "plateau" ? { ...r, thunder: { at: "15:00", hours: 3 } } : r.key === "north" ? { ...r, thunder: { at: "16:00", hours: 1 } } : r));
    const lines = reelAlertLines(regions);
    expect(lines).toEqual(["⚡ Thunderstorms possible in Central Plateau from about 15:00. If you hear thunder, go indoors and wait 30 minutes after the last rumble."]);
    expect(lines.join(" ")).not.toMatch(/\bwarning\b|\bofficial\b/i);
  });
});
