# Weather data providers

## Active: Open-Meteo (free, non-commercial)
- Endpoints used: `api.open-meteo.com/v1/forecast` (current, hourly, daily, 7 days) and `marine-api.open-meteo.com/v1/marine`.
- Model: `best_match` (Open-Meteo chooses the best available global model for the location). Mauritius and Rodrigues are covered by global models only, so resolution is several km to ~25 km.
- Licence: data CC BY 4.0 — attribution "Weather data by Open-Meteo.com" with a link is shown in the footer and under forecasts.
- Terms (checked Nov 2026): free API for non-commercial use only; fewer than 10,000 calls/day, 5,000/hour, 600/minute. See https://open-meteo.com/en/terms.
- Rain resolution: hourly. 15-minute data is not used because it is not native for this region.

## Official sources (links only in Phase 1)
- Mauritius Meteorological Services — http://metservice.intnet.mu/ (official warnings for Mauritius and Rodrigues)
- Météo-France La Réunion (RSMC for South-West Indian Ocean tropical cyclones) — https://meteofrance.re/
- No automated scraping. Radar imagery only with written permission from MMS.

## Map tiles
- OpenFreeMap (`tiles.openfreemap.org`, OpenStreetMap data, ODbL). Free, no key. Re-check terms before commercial use.

## Adding a provider (no UI changes)
1. Create `src/lib/weather/providers/<name>.provider.ts` implementing `WeatherProvider` and returning the internal types.
2. Register it in `provider-selection.service.ts`.
3. Add credentials as Vercel environment variables.
4. Set `WEATHER_PRIMARY_PROVIDER=<name>`. Paid providers also need `ALLOW_PAID_PROVIDERS=true` **and** the owner's explicit authorisation.

Candidates evaluated for later: Open-Meteo ensemble API (confidence), ECMWF open data, NOAA GFS, METAR (FIMP/FIMR) for verification, NASA GPM IMERG for rainfall verification.

## Added since (Nov 2026)
- **Open-Meteo Previous Runs API** — day-before forecasts for the accuracy check and "last 3 hours".
- **Open-Meteo Historical Weather API (ERA5)** — climate, reservoir history, Weather Memory.
- **Open-Meteo Seasonal API** — EC46 weekly and SEAS5 monthly rain outlooks for reservoirs.
- **Iowa Environmental Mesonet (IEM) METAR archive** — observed rain and temperature at FIMP and FIMR.
- **aviationweather.gov** — latest METAR for the 3-hour check.
- **GDACS** and **NOAA IBTrACS** — current and past tropical cyclones.
- **NOAA Coral Reef Watch** — lagoon heat stress.
- **ntfy.sh** (free, public topics) — community reports fallback and area alerts.
- **Neon Postgres** (free plan) — community reports, likes, flags. No personal data.

## Rain radar — RainViewer (MMS Trou aux Cerfs radar, id FIMP)
- Used only for the "Now" slot of "Rain in the next 6 hours": is it raining at this place right now?
- Free Weather Maps API (personal, educational and small community use; no key). Credit "Weather data by RainViewer" is always shown on the card.
- Limits of the free tier since Jan 2026: zoom 7 (about 1.1 km per pixel), Universal Blue colours only, no radar forecast.
- "Radar live" (green dot) only when the latest frame is under 30 minutes old AND the Mauritius radar (FIMP) itself sent a scan in the last 30 minutes AND RainViewer's coverage map covers Mauritius. Otherwise "Radar not in use" (grey) and the app uses reports, then the model.
- Finding, 29 Nov 2026: FIMP's last scan on RainViewer is 1 Aug 2025 and the coverage map shows no radar over Mauritius, yet RainViewer's map shows rain here. That rain comes from another (non-radar) source, so it is NOT used. Rain on the map is never treated as proof that the radar is working.
- Rodrigues: no radar; always reports and model.
- Thresholds: 20 dBZ or more = rain; 40 dBZ or more = heavy rain. Never presented as official; MMS remains the only source of warnings.
- Also used by River watch: rain on the live radar over a river's upper hills right now raises its level (30 dBZ or more → at least Moderate, 40 dBZ or more → High); it never lowers a level. River watch shows the same green/grey radar pill.
- Phone alerts: heavy rain (40 dBZ or more) on the live radar within 8 km of an area centre sends one alert per area per 3-hour block ("Heavy rain on the radar now"). River watch High (forecast or radar) also alerts the areas downstream.
- Satellite fallback (blue dot, from 29 Nov 2026): when the Mauritius radar is not sending, RainViewer's global rain map is used for "Now" only, labelled "Satellite estimate". It is rough (about 4 km) and misses many short trade-wind showers, so: satellite rain can turn "Now" to Raining; a dry satellite estimate never cancels reports or the model; River watch and phone alerts never use it (radar only). Rodrigues gets the satellite estimate too.

## Lightning — what exists for Mauritius (checked 29 Nov 2026)
- EUMETSAT MTG Lightning Imager (EUMETView WMS layer `mtg_fd:li_afa`, 5-minute steps): works over Madagascar, but over 14 days it saw lightning east of 56°E in 0 of 112 snapshots (52–56°E: 6; 48–52°E: 20). Its view ends just west of Mauritius (57.5°E), so it is not used. Re-check with the "Lightning check" workflow if coverage changes.
- Blitzortung: no public API; data only for station operators; "not intended for protection of life and property". Not used.
- What the app uses instead: forecast thunderstorms (Open-Meteo weather code 95+) in the next 6 hours on the "⚡ Thunder" map layer and as area phone alerts (2 storm hours or more, once per area per 6 hours), and "Thunder heard" community reports (2 phones within 5 km in the last hour → one alert per area per 3 hours).

## EUMETSAT EUMETView (public WMS, no key) — from 29 Nov 2026
- Meteosat IODC (45.5°E) every 15 minutes: infrared clouds `msg_iodc:ir108` on the map's "☁️ Satellite" layer.
- H SAF H63 satellite rain rate `msg_iodc:h63` (GEO/IR with LEO/MW, every 15 min, ~4 km): the map's rain overlay, and the blue "Satellite estimate" for "Now" when the Mauritius radar is down (replaces RainViewer's undocumented map there). Colour key read from the layer's legend: bands from 0.1 to 50+ mm/h; raining = 0.5 mm/h+, heavy = 7.5 mm/h+. Older than 75 minutes = not used.
- Sea temperature `eps:osisaf_avhrr_l3_sst` (OSI SAF, Metop AVHRR, twice a day) via GetFeatureInfo: the nearest pixel with quality level 3+ within ~20 km of the beach. Shown beside the model value on Beach & Sea.
- ASCAT sea winds `eps:m01_ascat_wind` / `eps:m03_ascat_wind` (Metop-B/C): latest pass covering 50–66°E, 14–26°S, as a picture on the Cyclone page.
- Not used: RDT thunderstorms (0° disc only), MTG lightning (stops west of Mauritius).

## Cyclone forecast runs (our own analysis)
- **ECMWF ensemble tropical cyclone tracks** — 51 runs, 4 times a day, free (CC BY 4.0), public S3 `ecmwf-static-datasets/tropical-cyclone-tracks/` (BUFR). Attribution: "Contains ECMWF data, CC BY 4.0".
- **NOAA GEFS ensemble tracks** — 31 runs, ATCF text from NOMADS `ens_tracker/prod/gefs.YYYYMMDD/HH/tctrack/` (basin code SI). US public domain.
- Decoded every 3 h by `.github/workflows/tc-ensemble.yml` (`scripts/tc/decode_tracks.py`) into `tc/latest.json` on the `data` branch (no deploy: see `vercel.json`). The site reads it from raw.githubusercontent.com in `/api/tc-analysis`.
- Analysis (`tc-ensemble.service.ts`): storms matched by position; % of runs whose centre passes within 150 / 300 km of each island; typical closest distance and time; run spread at 3 days (agreement); ECMWF vs GEFS average paths at 3 days.
- Model wind speeds are not shown: these runs underestimate the strength of small intense cyclones. Track only.
- Always labelled "our reading of computer models, not an official forecast; only MMS issues warnings".
