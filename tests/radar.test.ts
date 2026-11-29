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
