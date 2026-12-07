import { type NextRequest, NextResponse } from "next/server";
import { getLocality } from "@/data/localities";
import { ensembleNext, getEnsemble } from "@/lib/weather/providers/ensemble.provider";
import { hourStart, nowMU } from "@/lib/time";

export const dynamic = "force-dynamic";

/** How many forecast runs bring rain in the next 6 hours at this place. */
export async function GET(req: NextRequest) {
  const loc = getLocality(req.nextUrl.searchParams.get("loc"));
  if (!loc) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const next = ensembleNext(await getEnsemble(loc), hourStart(nowMU()));
    return NextResponse.json({ loc: loc.id, next }, { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=900" } });
  } catch (e) {
    return NextResponse.json({ loc: loc.id, next: null, error: (e as Error).message }, { status: 200, headers: { "Cache-Control": "public, s-maxage=120" } });
  }
}
