"use client";

import { useEffect, useRef } from "react";
import { setupMaplibre } from "@/lib/client/maplibre";
const maplibregl = setupMaplibre();
import "maplibre-gl/dist/maplibre-gl.css";
import type { FeatureCollection, Feature } from "geojson";
import type { ActiveSystem } from "@/lib/weather/providers/gdacs.provider";
import { MAURITIUS, RODRIGUES } from "@/lib/weather/providers/gdacs.provider";
import { tr } from "@/lib/i18n";

const STYLE = "https://tiles.openfreemap.org/styles/positron";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** One label per Mauritius day along the track: "9 Dec". The first point gets the storm's start date. */
export function pathDates(points: { lat: number; lon: number; time: string | null; observed: boolean }[], fromDate: string | null) {
  const muDay = (iso: string) => {
    const z = /Z|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`;
    const d = new Date(new Date(z).getTime() + 4 * 3600_000); // Mauritius is UTC+4 all year
    return { key: d.toISOString().slice(0, 10), text: `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}` };
  };
  const out: { lat: number; lon: number; text: string; observed: boolean }[] = [];
  const seen = new Set<string>();
  points.forEach((p, i) => {
    const iso = p.time ?? (i === 0 && fromDate ? fromDate : null);
    if (!iso) return;
    const day = muDay(iso);
    if (seen.has(day.key)) return;
    seen.add(day.key);
    out.push({ lat: p.lat, lon: p.lon, text: day.text, observed: p.observed });
  });
  return out;
}

function fc(features: Feature[]): FeatureCollection {
  return { type: "FeatureCollection", features };
}

/** Past track (solid), forecast track (dashed), forecast cone and wind areas for each active system. */
export interface EnsembleOverlay {
  paths: { model: string; coords: [number, number][] }[];
  mean: { lat: number; lon: number }[];
}

export function CycloneMap({ systems, compact = false, ensemble = [] }: { systems: ActiveSystem[]; compact?: boolean; ensemble?: EnsembleOverlay[] }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({ container: box.current, style: STYLE, center: [60, -18], zoom: 3.6, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      const cone: Feature[] = [];
      const wind: Feature[] = [];
      const lines: Feature[] = [];
      const past: Feature[] = [];
      const fut: Feature[] = [];
      const pts: Feature[] = [];
      const hist: Feature[] = [];
      const bounds = new maplibregl.LngLatBounds([MAURITIUS.lon, MAURITIUS.lat], [RODRIGUES.lon, RODRIGUES.lat]);

      const dates: ReturnType<typeof pathDates> = [];
      for (const s of systems) {
        const t = s.track;
        cone.push(...(t?.cone ?? []));
        wind.push(...(t?.windBands ?? []));
        const points = t?.points.length ? t.points : [{ lat: s.lat, lon: s.lon, time: null, observed: true, windKmh: s.maxWindKmh }];
        const obs = points.filter((p) => p.observed);
        const fcst = points.filter((p) => !p.observed);
        if (obs.length > 1) past.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: obs.map((p) => [p.lon, p.lat]) } });
        const futLine = [...obs.slice(-1), ...fcst];
        if (futLine.length > 1) fut.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: futLine.map((p) => [p.lon, p.lat]) } });
        if (!obs.length && !fcst.length) lines.push(...(t?.lines ?? []));
        points.forEach((p) => {
          pts.push({ type: "Feature", properties: { observed: p.observed ? 1 : 0 }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } });
          bounds.extend([p.lon, p.lat]);
        });
        if (!compact) (s.analogues ?? []).forEach((a) => hist.push({ type: "Feature", properties: { name: `${a.name} ${a.season}` }, geometry: { type: "LineString", coordinates: a.path } }));
        new maplibregl.Marker({ color: "#D9480F" }).setLngLat([s.lon, s.lat]).setPopup(new maplibregl.Popup().setText(`${s.name} — latest position`)).addTo(map);
        dates.push(...pathDates(points, s.fromDate));      }

      // Our analysis: every forecast run as a thin line (European blue, American purple) and their average path.
      const runs: Feature[] = [];
      const means: Feature[] = [];
      for (const e of ensemble) {
        for (const p of e.paths) if (p.coords.length > 1) runs.push({ type: "Feature", properties: { gefs: p.model.startsWith("GEFS") ? 1 : 0 }, geometry: { type: "LineString", coordinates: p.coords } });
        if (e.mean.length > 1) means.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: e.mean.map((m) => [m.lon, m.lat]) } });
      }
      map.addSource("runs", { type: "geojson", data: fc(runs) });
      map.addLayer({ id: "runs", type: "line", source: "runs", paint: { "line-color": ["case", ["==", ["get", "gefs"], 1], "#7C3AED", "#2563EB"], "line-width": 1, "line-opacity": 0.28 } });
      map.addSource("hist", { type: "geojson", data: fc(hist) });
      map.addLayer({ id: "hist", type: "line", source: "hist", paint: { "line-color": "#7F94A3", "line-width": 2, "line-opacity": 0.7, "line-dasharray": [1, 1] } });
      map.addSource("cone", { type: "geojson", data: fc(cone) });
      map.addLayer({ id: "cone", type: "fill", source: "cone", paint: { "fill-color": "#F2A541", "fill-opacity": 0.22 } });
      map.addSource("wind", { type: "geojson", data: fc(wind) });
      map.addLayer({ id: "wind", type: "fill", source: "wind", paint: { "fill-color": "#D9480F", "fill-opacity": 0.1 } });
      map.addSource("lines", { type: "geojson", data: fc(lines) });
      map.addLayer({ id: "lines", type: "line", source: "lines", paint: { "line-color": "#0B2A3C", "line-width": 2 } });
      map.addSource("past", { type: "geojson", data: fc(past) });
      map.addLayer({ id: "past", type: "line", source: "past", paint: { "line-color": "#0B2A3C", "line-width": 3 } });
      map.addSource("fut", { type: "geojson", data: fc(fut) });
      map.addLayer({ id: "fut", type: "line", source: "fut", paint: { "line-color": "#D9480F", "line-width": 3, "line-dasharray": [2, 1.5] } });
      map.addSource("means", { type: "geojson", data: fc(means) });
      map.addLayer({ id: "means", type: "line", source: "means", paint: { "line-color": "#1D4ED8", "line-width": 3, "line-dasharray": [0.5, 1.5] }, layout: { "line-cap": "round" } });
      map.addSource("pts", { type: "geojson", data: fc(pts) });
      map.addLayer({ id: "pts", type: "circle", source: "pts", paint: { "circle-radius": 4, "circle-color": ["case", ["==", ["get", "observed"], 1], "#0B2A3C", "#D9480F"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } });

      // Each island: a clear dot on its exact position, with its name beside it
      // (Mauritius to the left, Rodrigues to the right, so the two never cover each other when zoomed out).
      for (const [name, c, side] of [["Mauritius", MAURITIUS, "right"], ["Rodrigues", RODRIGUES, "left"]] as const) {
        const el = document.createElement("div");
        el.style.cssText = `display:flex;align-items:center;gap:4px;flex-direction:${side === "right" ? "row-reverse" : "row"};pointer-events:none`;
        const dot = document.createElement("span");
        dot.style.cssText = "width:14px;height:14px;border-radius:50%;background:#0FA3A3;border:3px solid #fff;box-shadow:0 0 0 2px #0B2A3C,0 1px 4px rgba(0,0,0,.4)";
        const label = document.createElement("span");
        label.textContent = name;
        label.style.cssText = "background:#0B2A3C;color:#fff;font:700 12px Inter,system-ui;padding:2px 7px;border-radius:999px;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.35)";
        el.append(dot, label);
        // The dot (not the label) sits exactly on the island.
        new maplibregl.Marker({ element: el, anchor: side, offset: [side === "right" ? 10 : -10, 0] }).setLngLat([c.lon, c.lat]).addTo(map);
        bounds.extend([c.lon, c.lat]); // keep both islands in view
      }
      // Extra room on both sides so the island names are never cut off at the edge.
      map.fitBounds(bounds, { padding: { top: 40, bottom: 40, left: 95, right: 95 }, maxZoom: 6, duration: 0 });

      // Dates along the path (Mauritius time), one per day, only real times from the agencies.
      // Labels that would overlap another label or an island name are hidden; zoom in to see them all.
      let dateMarkers: InstanceType<typeof maplibregl.Marker>[] = [];
      const placeDates = () => {
        dateMarkers.forEach((m) => m.remove());
        dateMarkers = [];
        const taken = [MAURITIUS, RODRIGUES].map((c) => map.project([c.lon, c.lat])).map((p) => ({ x: p.x - 90, y: p.y - 12, w: 180, h: 24 }));
        for (const d of dates) {
          const p = map.project([d.lon, d.lat]);
          const box = { x: p.x + 8, y: p.y - 9, w: 52, h: 18 };
          if (taken.some((b) => box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y)) continue;
          taken.push(box);
          const el = document.createElement("div");
          el.textContent = d.text;
          el.style.cssText = `background:#fff;color:${d.observed ? "#0B2A3C" : "#C2410C"};font:700 11px Inter,system-ui;padding:1px 6px;border-radius:999px;border:1.5px solid ${d.observed ? "#0B2A3C" : "#D9480F"};white-space:nowrap;pointer-events:none`;
          dateMarkers.push(new maplibregl.Marker({ element: el, anchor: "left", offset: [8, 0] }).setLngLat([d.lon, d.lat]).addTo(map));
        }
      };
      placeDates();
      map.on("zoomend", placeDates);
    });
    return () => map.remove();
  }, [systems, compact, ensemble]);

  return <div ref={box} className={`${compact ? "h-64" : "h-[55vh] min-h-80"} w-full overflow-hidden rounded-3xl`} role="img" aria-label={tr("Map of the storm's past track, forecast track and uncertainty cone")} />;
}
