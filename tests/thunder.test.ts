import { describe, expect, it } from "vitest";
import { normaliseMapPoint } from "@/lib/weather/providers/open-meteo.provider";
import { hazardAlerts, thunderForecastAlerts } from "@/lib/community/area-alerts";
import { isValidKind, KINDS, type Report } from "@/lib/community/lapli";
import { labelFor } from "@/components/WeatherMap";

// TEST DATA ONLY.
const hours = (codes: number[]) => ({
  hourly: {
    time: codes.map((_, i) => `2026-11-29T${String(13 + i).padStart(2, "0")}:00`),
    precipitation_probability: codes.map(() => 50),
    precipitation: codes.map(() => 1),
    weather_code: codes,
  },
  current: {},
});

describe("Thunder and lightning", () => {
  it("map points carry forecast thunderstorms in the next 6 hours", () => {
    const p = normaliseMapPoint("curepipe", hours([3, 61, 95, 95, 80, 3, 95]), "2026-11-29T13:20");
    expect(p.thunder).toEqual({ at: "15:00", hours: 2 }); // the 7th hour (19:00) is outside the 6-hour window
    expect(normaliseMapPoint("x", hours([3, 61, 80, 3, 3, 3]), "2026-11-29T13:20").thunder).toBeNull();
    expect(labelFor("thunder", p).text).toBe("⚡ 15:00");
  });

  it("forecast thunder alerts need 2+ storm hours, once per area per 6 hours", () => {
    const a = thunderForecastAlerts([{ key: "plateau", thunder: { at: "15:00", hours: 3 } }, { key: "north", thunder: { at: "16:00", hours: 1 } }, { key: "west", thunder: null }], "2026-11-29T13:20");
    expect(Object.keys(a)).toEqual(["plateau"]);
    expect(a.plateau[0].key).toBe("thunder-fc-plateau-2026-11-29-2");
    expect(a.plateau[0].title).toBe("⚡ Thunderstorms possible from about 15:00: Central Plateau");
    expect(a.plateau[0].body).toContain("Forecast, not an official warning.");
  });

  it("'Thunder heard' is a report people can send; 2 phones within 5 km in the last hour alert the area", () => {
    expect(isValidKind("thunder")).toBe(true);
    expect(KINDS.find((k) => k.id === "thunder")?.kreol).toBe("Mo tann loraz");
    const now = 1_800_000_000;
    const r = (id: string, dev: string, loc: string, min: number): Report => ({ id, dev, loc, kind: "thunder", time: now - min * 60 }) as Report;
    const two = hazardAlerts([r("a", "p1", "curepipe", 5), r("b", "p2", "vacoas-phoenix", 12)], now);
    const all = Object.values(two).flat();
    expect(all).toHaveLength(1);
    expect(all[0].title).toMatch(/^⚡ Thunder heard near /);
    expect(all[0].body).toContain("wait 30 minutes after the last rumble");
    expect(Object.values(hazardAlerts([r("a", "p1", "curepipe", 5)], now)).flat()).toHaveLength(0); // one phone is not enough
    expect(Object.values(hazardAlerts([r("a", "p1", "curepipe", 70), r("b", "p2", "vacoas-phoenix", 75)], now)).flat()).toHaveLength(0); // over an hour old
  });
});

import { nowSky } from "@/lib/weather/weather-codes";
describe("Now: sky picture follows this hour's rain (screenshot 29 Nov 13:46: sun + cloud with 100% rain)", () => {
  it("rain in this hour wins over a dry-looking model sky", () => {
    expect(nowSky(2, { pct: 100, mm: 0.1 })).toEqual({ label: "Drizzle or light rain likely this hour", icon: "drizzle" });
    expect(nowSky(2, { pct: 80, mm: 1.2 })).toEqual({ label: "Rain likely this hour", icon: "rain" });
    expect(nowSky(2, { pct: 40, mm: 0 })).toEqual({ label: "Partly cloudy, showers possible", icon: "showers" });
    expect(nowSky(2, { pct: 10, mm: 0 })).toEqual({ label: "Partly cloudy", icon: "partly" });
    expect(nowSky(1, { pct: 0, mm: 0 }, 0.6)).toEqual({ label: "Light rain", icon: "rain" });
    expect(nowSky(63, { pct: 0, mm: 0 })).toEqual({ label: "Rain", icon: "rain" });
  });
});

import { assessDay } from "@/lib/weather/intelligence/decision-engine.service";
describe("Today's plan never recommends hours that have passed (coherence check 29 Nov)", () => {
  it("at 14:00 with drizzle all afternoon, no 'best time 07:00–13:00'", () => {
    const date = "2026-11-30"; // a Monday
    const hourly = Array.from({ length: 24 }, (_, i) => ({
      time: `${date}T${String(i).padStart(2, "0")}:00`, rainProbability: i >= 13 ? 100 : 5, precipitation: i >= 13 ? 0.1 : 0,
      temperature: 27, windGusts: 20, windSpeed: 12, windDirection: 90, humidity: 70, cloudCover: 50, uvIndex: 5, weatherCode: 2,
    })) as never;
    const daily = [{ date, tempMin: 22, tempMax: 29, rainProbabilityMax: 100, precipitationSum: 1.1 }] as never;
    const later = assessDay(hourly, daily, date, 0, 14);
    const outdoor = later.find((a) => a.id === "outdoor")!;
    expect(outdoor.summary).toBe("No dry 2-hour window between 14:00 and 18:00. Plan indoor alternatives.");
    expect(later.find((a) => a.id === "commute")!.summary).not.toContain("Morning");
    expect(later.find((a) => a.id === "school")!.summary).not.toContain("Morning");
    const morning = assessDay(hourly, daily, date, 0, 7);
    expect(morning.find((a) => a.id === "outdoor")!.summary).toMatch(/^Best time: 07:00–13:00/);
  });
});

import { stormLabel } from "@/lib/weather/intelligence/memory.service";
describe("Storm names in Weather memory", () => {
  it("no 'cyclone UNNAMED'; strength from the wind; renamed storms use the last name", () => {
    expect(stormLabel("UNNAMED", 46)).toBe("an unnamed tropical depression");
    expect(stormLabel("CHANTELLE:DANIELLA", 120)).toBe("cyclone Daniella");
    expect(stormLabel("BEMANY", 115)).toBe("tropical storm Bemany");
  });
});
