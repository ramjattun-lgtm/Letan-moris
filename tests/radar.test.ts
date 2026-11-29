import { describe, expect, it } from "vitest";
import { pixelDbz, sampleTile, tileOf, RAIN_DBZ, radarNow } from "@/lib/weather/providers/radar.provider";
import { rainNow, rainNowHeadline } from "@/lib/weather/intelligence/next-hours";
import { getLocality } from "@/data/localities";

// Synthetic radar tile (TEST DATA ONLY): transparent, with one coloured blob.
function tile(blobs: { x: number; y: number; r: number; rgba: [number, number, number, number] }[]) {
  const data = new Uint8Array(256 * 256 * 4);
  for (const b of blobs)
    for (let y = b.y - b.r; y <= b.y + b.r; y++)
      for (let x = b.x - b.r; x <= b.x + b.r; x++) data.set(b.rgba, (y * 256 + x) * 4);
  return { width: 256, height: 256, data };
}
const BLUE_25: [number, number, number, number] = [0x00, 0x77, 0xaa, 0xff]; // 25 dBZ
const ORANGE_45: [number, number, number, number] = [0xff, 0x44, 0x00, 0xff]; // 45 dBZ

describe("Mauritius radar (RainViewer Universal Blue)", () => {
  it("reads colours as dBZ; transparent is no echo", () => {
    expect(pixelDbz(...BLUE_25)).toBe(25);
    expect(pixelDbz(...ORANGE_45)).toBe(45);
    expect(pixelDbz(0, 0, 0, 0)).toBeNull();
  });

  it("all of Mauritius sits in one zoom-7 tile, about 1.1 km per pixel", () => {
    const a = tileOf(-19.98, 57.3), b = tileOf(-20.52, 57.8);
    expect([a.tx, a.ty]).toEqual([b.tx, b.ty]);
    expect(a.kmPerPx).toBeGreaterThan(1);
    expect(a.kmPerPx).toBeLessThan(1.2);
  });

  it("finds rain at the place, and the nearest rain when it is dry here", () => {
    const t = tileOf(-20.06, 57.58); // Triolet area
    const wet = sampleTile(tile([{ x: t.px, y: t.py, r: 2, rgba: ORANGE_45 }]), t.px, t.py, t.kmPerPx);
    expect(wet.maxDbzHere).toBe(45);
    const dry = sampleTile(tile([{ x: t.px + 6, y: t.py, r: 1, rgba: BLUE_25 }]), t.px, t.py, t.kmPerPx);
    expect(dry.maxDbzHere).toBeNull();
    expect(dry.nearestKm).toBeGreaterThan(4);
    expect(dry.nearestKm).toBeLessThan(7);
    expect(dry.nearestDbz).toBeGreaterThanOrEqual(RAIN_DBZ);
  });

  it("Rodrigues is outside radar range, without any network call", async () => {
    const r = await radarNow(getLocality("port-mathurin")!);
    expect(r.status).toBe("outside");
  });

  it("radar rain wins; a live dry radar overrides the model; reports still count", () => {
    const live = { status: "live" as const, raining: true, heavy: false };
    expect(rainNow({ currentMm: 0, reports: [], radar: live })?.source).toBe("radar");
    expect(rainNowHeadline(rainNow({ currentMm: 0, reports: [], radar: live })!)).toBe("Raining now at your place on the radar.");
    const dry = { status: "live" as const, raining: false, heavy: false };
    expect(rainNow({ currentMm: 0.5, reports: [], radar: dry })).toBeNull();
    const nowSec = 1_800_000_000;
    expect(rainNow({ currentMm: 0, nowSec, reports: [{ id: "a", kind: "light", time: nowSec - 60, km: 1 }], radar: dry })?.source).toBe("reports");
    expect(rainNow({ currentMm: 0.5, reports: [], radar: { status: "off", raining: false, heavy: false } })?.source).toBe("model");
  });
});

import { dbzNear, type RadarFrame } from "@/lib/weather/providers/radar.provider";
import { radarBoost } from "@/lib/weather/intelligence/river-watch.server";
import { radarAlerts, ALERT_AREAS } from "@/lib/community/area-alerts";

function frameWith(lat: number, lon: number, rgba: [number, number, number, number]): RadarFrame {
  const t = tileOf(lat, lon);
  return { status: "live", reason: "test", frameTime: 1_800_000_000, png: tile([{ x: t.px, y: t.py, r: 2, rgba }]), tx: t.tx, ty: t.ty };
}

describe("Radar in River watch and phone alerts", () => {
  const plateau = ALERT_AREAS.find((a) => a.key === "plateau")!;

  it("reads the strongest echo near a point, only on a live frame", () => {
    const f = frameWith(plateau.lat, plateau.lon, ORANGE_45);
    expect(dbzNear(f, plateau, 3)).toBe(45);
    expect(dbzNear({ ...f, status: "off" }, plateau, 3)).toBeNull();
  });

  it("raises a river to high on heavy radar rain upstream, never lowers it", () => {
    const base = { level: "low" as const, past3h: 0, next3h: 0, next6h: 0, max1h: null, message: "Little rain upstream." };
    const hi = radarBoost(base, 45, "the Moka range");
    expect(hi.level).toBe("high");
    expect(hi.message).toBe("Heavy rain on the radar over the Moka range right now. Little rain upstream.");
    expect(radarBoost(base, 32, "x").level).toBe("moderate");
    expect(radarBoost({ ...base, level: "high" }, 32, "x").level).toBe("high");
    expect(radarBoost(base, 25, "x")).toBe(base);
    expect(radarBoost(base, null, "x")).toBe(base);
  });

  it("sends one heavy-rain-on-radar alert per area per 3 hours, never for Rodrigues", () => {
    const a = radarAlerts(frameWith(plateau.lat, plateau.lon, ORANGE_45), "2026-11-29T10:20");
    expect(a.plateau[0].key).toBe("radar-heavy-plateau-2026-11-29-3");
    expect(a.plateau[0].title).toBe("Heavy rain on the radar now: Central Plateau");
    expect(a.plateau[0].body).toContain("not an official warning");
    expect(a.rodrigues).toBeUndefined();
    expect(radarAlerts(frameWith(plateau.lat, plateau.lon, BLUE_25), "2026-11-29T10:20")).toEqual({});
    expect(radarAlerts(null)).toEqual({});
  });
});

import { vi } from "vitest";
import { latestRadar } from "@/lib/weather/providers/radar.provider";

describe("Radar is only 'live' when the Mauritius radar itself is sending (29 Nov 2026 finding)", () => {
  it("stays off when the radar's last scan is old, even if RainViewer's map shows rain", async () => {
    const now = 1_795_942_915;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes("weather-maps.json")) return new Response(JSON.stringify({ host: "https://tilecache.rainviewer.com", radar: { past: [{ time: now - 115, path: "/v2/radar/x" }] } }));
      if (url.includes("0_products.json")) return new Response(JSON.stringify({ products: [{ scans: [{ timestamp: 1_754_069_460 }] }] }));
      return new Response("", { status: 404 });
    });
    const f = await latestRadar(now);
    vi.unstubAllGlobals();
    expect(f.status).toBe("off");
    expect(f.reason).toBe("The Mauritius radar has not sent data to RainViewer since 1 August 2025.");
  });
});
