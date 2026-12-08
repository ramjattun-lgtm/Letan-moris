import { NTFY_BASE, parseReports, TOPIC, type Report } from "./lapli";
import { dbEnabled, recentReports } from "./db.server";

/** People's reports from the last 3 hours (database, or the ntfy topic when there is no database). Never throws. */
export async function communityReports(): Promise<Report[]> {
  try {
    if (dbEnabled()) return await recentReports();
    const res = await fetch(`${NTFY_BASE}/${TOPIC}/json?poll=1&since=180m`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return res.ok ? parseReports(await res.text()) : [];
  } catch {
    return [];
  }
}
