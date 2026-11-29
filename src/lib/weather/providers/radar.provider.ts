// Live rain radar for Mauritius: MMS Trou aux Cerfs radar (RainViewer id FIMP), read through the free
// RainViewer Weather Maps API (personal / educational / small community use, credit required).
// We only use it to answer "is it raining at this place now?". It is never shown as an official product.
import { PNG } from "pngjs";

export const RADAR_ID = "FIMP";
export const RADAR_CREDIT = "Radar: MMS Trou aux Cerfs, via RainViewer";
export const RADAR_CREDIT_URL = "https://www.rainviewer.com";
const MAPS = "https://api.rainviewer.com/public/weather-maps.json";
const Z = 7; // free tier maximum zoom (about 1.1 km per pixel at Mauritius)
const COLOR = 2; // Universal Blue, the only free colour scheme

/** Rough radar coverage: Trou aux Cerfs reaches well past Mauritius but not Rodrigues (≈570 km away). */
export const RADAR_SITE = { lat: -20.316, lon: 57.507 };
export const RADAR_RANGE_KM = 250;

// RainViewer "Universal Blue" rain colours (dBZ → #RRGGBBAA), from rainviewer_api_colors_table.csv.
const TABLE: [number, string][] = [
  [-10, "63615914"], [-5, "726e612e"], [0, "827b6949"], [5, "92887164"], [10, "cec08796"], [12, "d6c88faa"], [14, "ded097be"],
  [15, "88ddeeff"], [16, "6cd1ebff"], [17, "51c5e8ff"], [18, "36bae5ff"], [19, "1baee2ff"], [20, "00a3e0ff"], [21, "009ad5ff"],
  [22, "0091caff"], [23, "0088bfff"], [24, "007fb4ff"], [25, "0077aaff"], [26, "0070a3ff"], [27, "00699cff"], [28, "006295ff"],
  [29, "005b8eff"], [30, "005588ff"], [31, "005180ff"], [32, "004e78ff"], [33, "004a70ff"], [34, "004768ff"], [35, "ffee00ff"],
  [36, "ffe000ff"], [37, "ffd200ff"], [38, "ffc500ff"], [39, "ffb700ff"], [40, "ffaa00ff"], [41, "ff9f00ff"], [42, "ff9500ff"],
  [43, "ff8b00ff"], [44, "ff8100ff"], [45, "ff4400ff"], [46, "f23600ff"], [47, "e62800ff"], [48, "d91b00ff"], [49, "cd0d00ff"],
  [50, "c10000ff"], [51, "a80000ff"], [52, "8f0000ff"], [53, "760000ff"], [54, "5d0000ff"], [55, "ffaaffff"], [60, "ff77ffff"],
  [65, "ffffffff"],
];
const RGBA = TABLE.map(([dbz, h]) => ({ dbz, r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: parseInt(h.slice(6, 8), 16) }));

/** Pixel colour → dBZ (nearest colour in the table). Transparent = no echo (null). */
export function pixelDbz(r: number, g: number, b: number, a: number): number | null {
  if (a < 8) return null;
  let best = RGBA[0];
  let bd = Infinity;
  for (const c of RGBA) {
    const d = (c.r - r) ** 2 + (c.g - g) ** 2 + (c.b - b) ** 2 + 0.5 * (c.a - a) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best.dbz;
}

// dBZ thresholds: ~20 dBZ ≈ light rain (≈0.6 mm/h); ~40 dBZ ≈ heavy rain (≈12 mm/h).
export const RAIN_DBZ = 20;
export const HEAVY_DBZ = 40;

export function tileOf(lat: number, lon: number, z = Z) {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const r = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  return { tx: Math.floor(x), ty: Math.floor(y), px: Math.floor((x % 1) * 256), py: Math.floor((y % 1) * 256), kmPerPx: (40075 * Math.cos(r)) / (n * 256) };
}

export interface RadarSample {
  maxDbzHere: number | null; // within ~2 km
  nearestKm: number | null; // nearest rain echo (≥ RAIN_DBZ) within 15 km
  nearestDbz: number | null;
  echoes: number; // any echo pixels in the whole tile (proof the radar is sending data)
}

/** Read one decoded tile around a pixel. */
export function sampleTile(png: { width: number; height: number; data: Uint8Array | Buffer }, px: number, py: number, kmPerPx: number, site?: { px: number; py: number }): RadarSample {
  const at = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= png.width || y >= png.height) return null;
    const i = (y * png.width + x) * 4;
    return pixelDbz(png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]);
  };
  // Echoes that can only come from the Mauritius radar: within 120 km of Trou aux Cerfs and east of it
  // (the Réunion radars can reach the sea west of Mauritius).
  let echoes = 0;
  const sr = 120 / kmPerPx;
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++) {
      if (png.data[(y * png.width + x) * 4 + 3] < 8) continue;
      if (site && (x < site.px || Math.hypot(x - site.px, y - site.py) > sr)) continue;
      echoes++;
    }
  const hereR = Math.max(1, Math.round(2 / kmPerPx));
  const farR = Math.round(15 / kmPerPx);
  let maxHere: number | null = null;
  let nearestKm: number | null = null;
  let nearestDbz: number | null = null;
  for (let dy = -farR; dy <= farR; dy++)
    for (let dx = -farR; dx <= farR; dx++) {
      const d = at(px + dx, py + dy);
      if (d === null) continue;
      const km = Math.hypot(dx, dy) * kmPerPx;
      if (Math.abs(dx) <= hereR && Math.abs(dy) <= hereR) maxHere = Math.max(maxHere ?? -99, d);
      if (d >= RAIN_DBZ && km <= 15 && (nearestKm === null || km < nearestKm)) {
        nearestKm = Math.round(km * 10) / 10;
        nearestDbz = d;
      }
    }
  return { maxDbzHere: maxHere, nearestKm, nearestDbz, echoes };
}

export type RadarStatus = "live" | "off" | "outside";

export interface RadarNow {
  status: RadarStatus;
  reason: string; // plain words, shown on the status check
  frameTime: number | null; // unix seconds of the latest radar frame used
  raining: boolean;
  heavy: boolean;
  dbz: number | null;
  nearestKm: number | null;
  checkedAt: string;
  credit: string;
}

function distKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const r = (d: number) => (d * Math.PI) / 180;
  const x = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

async function getTile(url: string) {
  const res = await fetch(url, { next: { revalidate: 600 }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`radar tile HTTP ${res.status}`);
  return PNG.sync.read(Buffer.from(await res.arrayBuffer()));
}

/** Freshest time we can find for the FIMP radar itself (null if RainViewer does not say). */
async function stationTime(): Promise<number | null> {
  try {
    const res = await fetch(`https://data.rainviewer.com/images/${RADAR_ID}/0_source.png`, { method: "HEAD", next: { revalidate: 300 }, signal: AbortSignal.timeout(5000) });
    const lm = res.ok ? res.headers.get("last-modified") : null;
    return lm ? Math.floor(Date.parse(lm) / 1000) : null;
  } catch {
    return null;
  }
}

/**
 * Is it raining here now, according to the radar? "live" only when the latest frame is recent AND the
 * radar is proven to be sending data (fresh station image, or echoes somewhere on the map in the last 2 h).
 * Otherwise "off" — the app then uses reports and the forecast, and says so.
 */
export async function radarNow(p: { lat: number; lon: number }, nowSec = Math.floor(Date.now() / 1000)): Promise<RadarNow> {
  const base = { frameTime: null, raining: false, heavy: false, dbz: null, nearestKm: null, checkedAt: new Date(nowSec * 1000).toISOString(), credit: RADAR_CREDIT };
  if (distKm(p, RADAR_SITE) > RADAR_RANGE_KM) return { ...base, status: "outside", reason: "No radar covers this place." };
  try {
    const mapsRes = await fetch(MAPS, { next: { revalidate: 300 }, signal: AbortSignal.timeout(6000) });
    if (!mapsRes.ok) return { ...base, status: "off", reason: `Radar service not answering (HTTP ${mapsRes.status}).` };
    const maps = (await mapsRes.json()) as { host?: string; radar?: { past?: { time: number; path: string }[] } };
    const frames = (maps.radar?.past ?? []).slice().sort((a, b) => b.time - a.time);
    if (!maps.host || !frames.length) return { ...base, status: "off", reason: "No radar frames available." };
    const latest = frames[0];
    if (nowSec - latest.time > 30 * 60) return { ...base, status: "off", reason: "Latest radar frame is more than 30 minutes old." };
    const t = tileOf(p.lat, p.lon);
    const url = (f: { path: string }) => `${maps.host}${f.path}/256/${Z}/${t.tx}/${t.ty}/${COLOR}/0_0.png`;
    const st0 = tileOf(RADAR_SITE.lat, RADAR_SITE.lon);
    const site = st0.tx === t.tx && st0.ty === t.ty ? { px: st0.px, py: st0.py } : undefined;
    const now = sampleTile(await getTile(url(latest)), t.px, t.py, t.kmPerPx, site);
    // Proof the radar is on: a fresh station image, or echoes on the map in the last 2 hours.
    let alive = now.echoes > 0;
    let reason = "Radar echoes in the latest frame.";
    if (!alive) {
      const st = await stationTime();
      if (st && nowSec - st <= 30 * 60) {
        alive = true;
        reason = "Radar station image is recent.";
      }
    }
    if (!alive) {
      for (const f of frames.slice(1, 12)) {
        const s = sampleTile(await getTile(url(f)), t.px, t.py, t.kmPerPx, site);
        if (s.echoes > 0) {
          alive = true;
          reason = "Radar echoes in the last 2 hours.";
          break;
        }
      }
    }
    if (!alive) return { ...base, status: "off", frameTime: latest.time, reason: "Cannot confirm the Mauritius radar is sending data (no echoes in 2 hours)." };
    const dbz = now.maxDbzHere;
    return {
      ...base,
      status: "live",
      reason,
      frameTime: latest.time,
      dbz,
      raining: dbz !== null && dbz >= RAIN_DBZ,
      heavy: dbz !== null && dbz >= HEAVY_DBZ,
      nearestKm: now.nearestKm,
    };
  } catch (e) {
    return { ...base, status: "off", reason: `Radar not available: ${(e as Error).message}` };
  }
}
