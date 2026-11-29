import { type NextRequest, NextResponse } from "next/server";
import { getLocality } from "@/data/localities";
import { radarNow } from "@/lib/weather/providers/radar.provider";

export const dynamic = "force-dynamic";

/** Is it raining at this place now, on the Mauritius radar? Always answers; status says whether the radar is in use. */
export async function GET(req: NextRequest) {
  const loc = getLocality(req.nextUrl.searchParams.get("loc"));
  if (!loc) return NextResponse.json({ error: "bad_request", message: "unknown loc" }, { status: 400 });
  const r = await radarNow(loc);
  return NextResponse.json({ loc: loc.id, ...r }, { headers: { "Cache-Control": "public, s-maxage=120, stale-while-revalidate=120" } });
}
