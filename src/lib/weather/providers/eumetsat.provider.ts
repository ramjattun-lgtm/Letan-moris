// EUMETSAT EUMETView (public WMS, no key): Meteosat over the Indian Ocean (IODC, 45.5°E) every 15 minutes,
// H SAF H63 satellite rain rate, Metop sea temperature and ASCAT sea winds.
// Checked 29 Nov 2026 from GitHub: all live over Mauritius and Rodrigues. Credit: © EUMETSAT.
import { PNG } from "pngjs";

export const EUMETVIEW = "https://view.eumetsat.int/geoserver";
export const WMS = `${EUMETVIEW}/wms?service=WMS&version=1.3.0`;
export const H63_LAYER = "msg_iodc:h63";
export const IR_LAYER = "msg_iodc:ir108";
export const SST_LAYER = "eps:osisaf_avhrr_l3_sst";
export const ASCAT_LAYERS = ["eps:m01_ascat_wind", "eps:m03_ascat_wind"] as const; // Metop-B, Metop-C
export const SAT_CREDIT = "Satellite rain rate: EUMETSAT H SAF (H63)";

type Dim = { start: number; end: number; stepMin: number };

/** The time dimension "start/end/PTxxM" of a layer, from the layer's own (small) capabilities document. */
export async function layerTimes(layer: string): Promise<Dim | null> {
  const [ws, name] = layer.split(":");
  const parse = (xml: string): Dim | null => {
    const i = xml.indexOf(`<Name>${name}</Name>`) >= 0 ? xml.indexOf(`<Name>${name}</Name>`) : xml.indexOf(`<Name>${layer}</Name>`);
    const seg = i >= 0 ? xml.slice(i, i + 12000) : xml;
    const m = /<Dimension name="time"[^>]*>([^<]*)<\/Dimension>/.exec(seg);
    if (!m) return null;
    const last = m[1].split(",").pop()!.trim();
    const parts = last.split("/");
    if (parts.length === 3) {
      const step = /PT(?:(\d+)H)?(?:(\d+)M)?/.exec(parts[2]);
      return { start: Date.parse(parts[0]), end: Date.parse(parts[1]), stepMin: Number(step?.[1] ?? 0) * 60 + Number(step?.[2] ?? 0) || 15 };
    }
    const t = Date.parse(parts[0]);
    return Number.isFinite(t) ? { start: t, end: t, stepMin: 15 } : null;
  };
  for (const url of [`${EUMETVIEW}/${ws}/${name}/ows?service=WMS&version=1.3.0&request=GetCapabilities`, `${EUMETVIEW}/ows?service=WMS&version=1.3.0&request=GetCapabilities`]) {
    try {
      const res = await fetch(url, { next: { revalidate: 300 }, signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const d = parse(await res.text());
      if (d) return d;
    } catch {
      /* try the next */
    }
  }
  return null;
}

export const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, ".000Z");

/** WMS 1.3.0 with EPSG:4326 takes bbox as minLat,minLon,maxLat,maxLon. */
export function mapUrl(layers: string, bbox: [number, number, number, number], w: number, h: number, time?: number, styles = "") {
  return `${WMS}&request=GetMap&layers=${layers}&styles=${styles}&crs=EPSG:4326&bbox=${bbox.join(",")}&width=${w}&height=${h}&format=image/png&transparent=true${time ? `&time=${iso(time)}` : ""}`;
}

async function getPng(url: string, revalidate = 300) {
  const res = await fetch(url, { next: { revalidate }, signal: AbortSignal.timeout(12000) });
  if (!res.ok || !(res.headers.get("content-type") ?? "").includes("image")) throw new Error(`EUMETView HTTP ${res.status}`);
  return PNG.sync.read(Buffer.from(await res.arrayBuffer()));
}

// H63 colour key (EUMETView style msg_h60b_h63, read from its legend image on 29 Nov 2026): colour → lower edge of the band, mm/h.
const H63_BANDS: { rgb: [number, number, number]; mm: number }[] = [
  { rgb: [255, 255, 204], mm: 0.1 },
  { rgb: [227, 244, 192], mm: 0.5 },
  { rgb: [198, 232, 179], mm: 1 },
  { rgb: [162, 218, 183], mm: 2 },
  { rgb: [126, 204, 186], mm: 3.5 },
  { rgb: [96, 194, 191], mm: 5 },
  { rgb: [65, 183, 196], mm: 7.5 },
  { rgb: [47, 164, 194], mm: 10 },
  { rgb: [29, 145, 191], mm: 15 },
  { rgb: [32, 120, 180], mm: 20 },
  { rgb: [34, 94, 168], mm: 30 },
  { rgb: [12, 44, 133], mm: 50 },
];

/** Pixel colour → rain rate (mm/h, lower edge of the band). Transparent = no rain. */
export function h63Rate(r: number, g: number, b: number, a: number): number | null {
  if (a < 8) return null;
  let best = H63_BANDS[0];
  let bd = Infinity;
  for (const c of H63_BANDS) {
    const d = (c.rgb[0] - r) ** 2 + (c.rgb[1] - g) ** 2 + (c.rgb[2] - b) ** 2;
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best.mm;
}

export const SAT_RAIN_MM = 0.5; // raining
export const SAT_HEAVY_MM = 7.5; // heavy

export interface SatRain {
  status: "satellite" | "off";
  reason: string;
  frameTime: number | null; // unix seconds
  rate: number | null; // mm/h at the place (strongest within ~3 km)
  raining: boolean;
  heavy: boolean;
  nearestKm: number | null;
}

/** Sample a decoded H63 image centred on the place: strongest rate within ~3 km, and the nearest rain within 15 km. */
export function sampleH63(png: { width: number; height: number; data: Uint8Array | Buffer }, kmPerPx: number) {
  const cx = Math.floor(png.width / 2);
  const cy = Math.floor(png.height / 2);
  const here = Math.max(1, Math.round(3 / kmPerPx));
  let rate: number | null = null;
  let nearestKm: number | null = null;
  for (let y = 0; y < png.height; y++)
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const v = h63Rate(png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]);
      if (v === null) continue;
      const k = Math.hypot(x - cx, y - cy) * kmPerPx;
      if (Math.abs(x - cx) <= here && Math.abs(y - cy) <= here) rate = Math.max(rate ?? 0, v);
      if (v >= SAT_RAIN_MM && k <= 15 && (nearestKm === null || k < nearestKm)) nearestKm = Math.round(k * 10) / 10;
    }
  return { rate, nearestKm };
}

/** Rain at a place now from the EUMETSAT H SAF H63 satellite rain rate (every 15 minutes, about 4 km). */
export async function h63Now(p: { lat: number; lon: number }, nowSec = Math.floor(Date.now() / 1000)): Promise<SatRain> {
  const off = (reason: string, frameTime: number | null = null): SatRain => ({ status: "off", reason, frameTime, rate: null, raining: false, heavy: false, nearestKm: null });
  try {
    const dim = await layerTimes(H63_LAYER);
    if (!dim) return off("Satellite rain rate (EUMETSAT H63) not available.");
    const t = Math.floor(dim.end / 1000);
    if (nowSec - t > 75 * 60) return off("Latest satellite rain image is more than 75 minutes old.", t);
    const half = 0.2; // ±0.2° ≈ ±22 km
    const size = 41;
    const png = await getPng(mapUrl(H63_LAYER, [p.lat - half, p.lon - half, p.lat + half, p.lon + half], size, size, dim.end));
    const kmPerPx = (half * 2 * 111) / size;
    const s = sampleH63(png, kmPerPx);
    return {
      status: "satellite",
      reason: "",
      frameTime: t,
      rate: s.rate,
      raining: (s.rate ?? 0) >= SAT_RAIN_MM,
      heavy: (s.rate ?? 0) >= SAT_HEAVY_MM,
      nearestKm: s.nearestKm,
    };
  } catch (e) {
    return off(`Satellite rain rate not available: ${(e as Error).message}`);
  }
}

// ——— Sea temperature measured by satellite (Metop AVHRR, OSI SAF L3C, twice a day) ———
export interface SatSst {
  celsius: number;
  quality: number; // GHRSST quality level 0–5 (we use 3 and above)
  offsetKm: number; // distance from the beach to the pixel used
}

/** Sea temperature near a coastal place: the nearest good-quality ocean pixel within about 20 km. */
export async function satelliteSst(p: { lat: number; lon: number }): Promise<SatSst | null> {
  const offsets: [number, number][] = [[0, 0]];
  for (const d of [0.05, 0.1, 0.15, 0.2]) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) offsets.push([a * d, b * d]);
  for (const [dy, dx] of offsets) {
    const lat = p.lat + dy;
    const lon = p.lon + dx;
    const url = `${WMS}&request=GetFeatureInfo&layers=${SST_LAYER}&query_layers=${SST_LAYER}&crs=EPSG:4326&bbox=${lat - 0.05},${lon - 0.05},${lat + 0.05},${lon + 0.05}&width=11&height=11&i=5&j=5&info_format=application/json`;
    try {
      const res = await fetch(url, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const j = (await res.json()) as { features?: { properties?: { sea_surface_temperature?: number | null; quality_level?: number | null } }[] };
      const pr = j.features?.[0]?.properties;
      const k = pr?.sea_surface_temperature;
      if (k == null || (pr?.quality_level ?? 0) < 3) continue;
      return { celsius: Math.round((k - 273.15) * 10) / 10, quality: pr!.quality_level!, offsetKm: Math.round(Math.hypot(dy * 111, dx * 104)) };
    } catch {
      /* next */
    }
  }
  return null;
}

// ——— ASCAT sea winds (Metop-B and Metop-C), a few passes a day ———
export const ASCAT_BOX: [number, number, number, number] = [-26, 50, -14, 66]; // around Mauritius, Réunion and Rodrigues

/** Most recent ASCAT pass that actually covers our part of the ocean (each pass is a 1,000 km-wide strip). */
export async function latestAscat(): Promise<{ layer: string; time: string; coverage: number } | null> {
  const found: { layer: string; t: number; coverage: number }[] = [];
  for (const layer of ASCAT_LAYERS) {
    const dim = await layerTimes(layer);
    if (!dim) continue;
    for (let k = 0; k < 16; k++) {
      const t = dim.end - k * dim.stepMin * 60_000;
      try {
        const png = await getPng(mapUrl(layer, ASCAT_BOX, 64, 48, t), 1800);
        let n = 0;
        for (let i = 3; i < png.data.length; i += 4) if (png.data[i] >= 8) n++;
        const coverage = n / (64 * 48);
        if (coverage >= 0.03) {
          found.push({ layer, t, coverage });
          break;
        }
      } catch {
        /* next */
      }
    }
  }
  if (!found.length) return null;
  const best = found.sort((a, b) => b.t - a.t)[0];
  return { layer: best.layer, time: iso(best.t), coverage: Math.round(best.coverage * 100) };
}

/** One H63 image over a whole island: read the satellite rain rate at any point inside (strongest within ~3 km). */
export async function h63Field(bbox: [number, number, number, number], nowSec = Math.floor(Date.now() / 1000)): Promise<{ frameTime: number; rateAt: (p: { lat: number; lon: number }) => number | null } | null> {
  const dim = await layerTimes(H63_LAYER).catch(() => null);
  if (!dim) return null;
  const t = Math.floor(dim.end / 1000);
  if (nowSec - t > 75 * 60) return null;
  const [s, w, n, e] = bbox;
  const W = Math.max(8, Math.round((e - w) * 100)); // ~1 km pixels
  const H = Math.max(8, Math.round((n - s) * 100));
  const png = await getPng(mapUrl(H63_LAYER, bbox, W, H, dim.end)).catch(() => null);
  if (!png) return null;
  return {
    frameTime: t,
    rateAt: ({ lat, lon }) => {
      const cx = Math.round(((lon - w) / (e - w)) * (W - 1));
      const cy = Math.round(((n - lat) / (n - s)) * (H - 1));
      let rate: number | null = null;
      for (let y = cy - 3; y <= cy + 3; y++)
        for (let x = cx - 3; x <= cx + 3; x++) {
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const i = (y * W + x) * 4;
          const v = h63Rate(png.data[i], png.data[i + 1], png.data[i + 2], png.data[i + 3]);
          if (v !== null) rate = Math.max(rate ?? 0, v);
        }
      return rate ?? 0;
    },
  };
}
