import { describe, expect, it } from "vitest";
import { assessRiver } from "@/lib/weather/intelligence/river.service";
import { RIVERS } from "@/data/rivers";
import { getLocality } from "@/data/localities";
import { FLOOD_SITES } from "@/data/flood-sites";
import { tr } from "@/lib/i18n";

const hours = (past: number[], next: number[]) => {
  const out: { time: string; mm: number | null }[] = [];
  past.forEach((mm, i) => out.push({ time: `2026-12-10T${String(9 + i).padStart(2, "0")}:00`, mm }));
  next.forEach((mm, i) => out.push({ time: `2026-12-10T${String(12 + i).padStart(2, "0")}:00`, mm }));
  return out;
};

describe("river watch", () => {
  it("rates rain upstream", () => {
    expect(assessRiver(hours([0, 0, 1], [0, 1, 0, 0, 0, 0]), "up", "down", "2026-12-10T12:20").level).toBe("low");
    expect(assessRiver(hours([4, 5, 4], [2, 1, 0, 0, 0, 0]), "up", "down", "2026-12-10T12:20").level).toBe("moderate");
    const hi = assessRiver(hours([10, 15, 12], [5, 2, 0, 0, 0, 0]), "the hills", "Port Louis", "2026-12-10T12:20");
    expect(hi.level).toBe("high");
    expect(hi.past3h).toBe(37);
    expect(hi.message).toMatch(/even if it is dry there/);
  });
  it("has valid downstream places and flood sites", () => {
    for (const r of RIVERS) {
      for (const d of r.downstream) expect(getLocality(d), `${r.id} → ${d}`).toBeTruthy();
      for (const f of r.floodSites ?? []) expect(FLOOD_SITES.some((s) => s.id === f), `${r.id} → ${f}`).toBe(true);
    }
  });
  it("covers the main rivers of both islands, each with its own upstream area", () => {
    expect(RIVERS.filter((r) => r.island === "mauritius").length).toBeGreaterThanOrEqual(17);
    expect(RIVERS.filter((r) => r.island === "rodrigues").length).toBeGreaterThanOrEqual(4);
    expect(new Set(RIVERS.map((r) => r.id)).size).toBe(RIVERS.length);
    for (const r of RIVERS) for (const p of r.upstream) {
      if (r.island === "mauritius") expect(p.lat > -20.53 && p.lat < -19.97 && p.lon > 57.3 && p.lon < 57.8, r.id).toBe(true);
      else expect(p.lat > -19.77 && p.lat < -19.66 && p.lon > 63.33 && p.lon < 63.51, r.id).toBe(true);
    }
  });
  it("shows every river's places in French", () => {
    const keep = (s: string) => /^Rivi[eè]re [^(]+$|^Grande Rivière|^Mahébourg$|^Souillac$|^Tamarind Falls|^Cascade Pigeon$|\(Rodrigues\)$/.test(s);
    for (const r of RIVERS)
      for (const s of [r.upstreamText, r.downstreamText, ...(r.outings ?? []), r.name].filter((x) => !keep(x))) expect(tr(s, {}, "fr"), s).not.toBe(s);
  });
});
