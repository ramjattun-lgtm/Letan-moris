import { type NextRequest, NextResponse } from "next/server";
import { getLocality } from "@/data/localities";
import { satelliteSst } from "@/lib/weather/providers/eumetsat.provider";

export const dynamic = "force-dynamic";

/** Sea temperature measured by satellite (Metop, twice a day) near a coastal place. */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const loc = getLocality(q.get("loc"));
  const lat = Number(q.get("lat") ?? loc?.lat);
  const lon = Number(q.get("lon") ?? loc?.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const sst = await satelliteSst({ lat, lon });
  return NextResponse.json({ sst, source: "EUMETSAT OSI SAF, Metop AVHRR (GHRSST L3C)" }, { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=3600" } });
}
