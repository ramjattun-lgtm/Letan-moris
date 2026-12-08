import { NextResponse } from "next/server";
import { getActiveSystems } from "@/lib/weather/providers/gdacs.provider";
import { analyse, shortStormName, type RawEnsemble, type TcAnalysis } from "@/lib/weather/intelligence/tc-ensemble.service";
import { ok } from "@/lib/api";

// Decoded every 3 hours by .github/workflows/tc-ensemble.yml (ECMWF + GEFS ensemble tracks).
const DATA = "https://raw.githubusercontent.com/ramjattun-lgtm/Letan-moris/data/tc/latest.json";

export async function GET() {
  const status = await getActiveSystems();
  if (!status.ok || !status.systems.length) return ok({ analyses: [] as (TcAnalysis & { systemId: string })[], ensembleAt: null }, 900);
  let ens: RawEnsemble | null = null;
  try {
    const res = await fetch(DATA, { next: { revalidate: 900 }, signal: AbortSignal.timeout(15_000) });
    if (res.ok) ens = (await res.json()) as RawEnsemble;
  } catch {
    ens = null;
  }
  if (!ens) return NextResponse.json({ analyses: [], ensembleAt: null, message: "Forecast runs not available right now." }, { headers: { "Cache-Control": "no-store" } });
  const analyses = status.systems
    .slice(0, 3)
    .map((s) => {
      const a = analyse(ens!, { name: shortStormName(s.name), lat: s.lat, lon: s.lon });
      return a ? { systemId: s.id, ...a } : null;
    })
    .filter((a): a is TcAnalysis & { systemId: string } => !!a);
  return ok({ analyses, ensembleAt: ens.generatedAt }, 900);
}
