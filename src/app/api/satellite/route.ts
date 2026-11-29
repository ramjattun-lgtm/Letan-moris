import { NextResponse } from "next/server";
import { H63_LAYER, IR_LAYER, iso, layerTimes } from "@/lib/weather/providers/eumetsat.provider";

export const dynamic = "force-dynamic";

/** Latest Meteosat cloud image and satellite rain-rate times, for the map's Satellite layer. */
export async function GET() {
  const [ir, rain] = await Promise.all([layerTimes(IR_LAYER), layerTimes(H63_LAYER)]);
  return NextResponse.json(
    { ir: ir ? iso(ir.end) : null, rain: rain ? iso(rain.end) : null, credit: "© EUMETSAT (Meteosat IODC; H SAF H63)" },
    { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=300" } },
  );
}
