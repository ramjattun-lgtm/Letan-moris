import { type NextRequest, NextResponse } from "next/server";
import { fail, ok } from "@/lib/api";
import { getRiverWatch } from "@/lib/weather/intelligence/river-watch.server";
import { latestRadar } from "@/lib/weather/providers/radar.provider";

export const dynamic = "force-dynamic";

/** River watch: rain over each river's upper catchment, last 3 h and next 3–6 h. */
export async function GET(req: NextRequest) {
  const island = req.nextUrl.searchParams.get("island") ?? "mauritius";
  if (island !== "mauritius" && island !== "rodrigues") return NextResponse.json({ error: "bad_request", message: "island must be mauritius or rodrigues" }, { status: 400 });
  try {
    const frame = island === "mauritius" ? await latestRadar().catch(() => null) : null;
    const rivers = await getRiverWatch(island, frame);
    const radar = island === "rodrigues" ? { status: "outside", frameTime: null, reason: "No radar covers Rodrigues." } : frame?.status === "live"
          ? { status: "live", frameTime: frame.frameTime, reason: frame.reason }
          : { status: "off", frameTime: null, reason: `${frame?.status === "satellite" ? "River watch uses the radar only: the satellite estimate is too rough to raise river levels. " : ""}${frame?.reason ?? "Radar not available."}`.trim() };
    return ok({ island, rivers, radar, retrievedAt: new Date().toISOString() }, 300);
  } catch (e) {
    return fail(e);
  }
}
