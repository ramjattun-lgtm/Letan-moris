import { NextResponse } from "next/server";
import { ASCAT_BOX, latestAscat, mapUrl, WMS } from "@/lib/weather/providers/eumetsat.provider";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The latest satellite sea-wind pass (ASCAT on Metop) over Mauritius, Réunion and Rodrigues, as a picture. */
export async function GET() {
  const pass = await latestAscat();
  if (!pass) return NextResponse.json({ pass: null }, { headers: { "Cache-Control": "public, s-maxage=900" } });
  const t = Date.parse(pass.time);
  return NextResponse.json(
    {
      pass,
      image: mapUrl(`backgrounds:ne_background,${pass.layer},backgrounds:ne_10m_coastline`, ASCAT_BOX, 640, 480, t, ",metopa_beaufort,"),
      legend: `${WMS.replace("/wms?", "/ows?")}&request=GetLegendGraphic&format=image/png&layer=${pass.layer}&style=metopa_beaufort`,
      credit: "© EUMETSAT (ASCAT on Metop)",
    },
    { headers: { "Cache-Control": "public, s-maxage=1800, stale-while-revalidate=1800" } },
  );
}
