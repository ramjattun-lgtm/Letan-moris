"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readLS, writeLS } from "./storage";

export interface ApiState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  /** True when showing a previously saved copy because the live request failed. */
  fromCache: boolean;
  savedAt: string | null;
  /** Fetch again now (e.g. the Refresh button). */
  reload: () => void;
}

/**
 * Fetch one of our own API routes. The last good response is saved on the device so
 * that, if the network or the weather provider fails, the previous data can still be
 * shown — clearly labelled with its age. Data is never invented.
 */
export function useApi<T>(url: string | null, opts: { refreshMin?: number } = {}): ApiState<T> {
  const [state, setState] = useState<Omit<ApiState<T>, "reload">>({ data: null, loading: !!url, error: null, fromCache: false, savedAt: null });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const loadedUrl = useRef<string | null>(null);
  const retries = useRef(0);
  const refreshMin = opts.refreshMin ?? 0;

  // Optional automatic refresh while the page is open and visible.
  useEffect(() => {
    if (!url || !refreshMin) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, refreshMin * 60_000);
    const onShow = () => {
      if (document.visibilityState === "visible" && state.savedAt && Date.now() - Date.parse(state.savedAt) > refreshMin * 60_000) reload();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onShow);
    };
  }, [url, refreshMin, reload, state.savedAt]);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    const key = `letan.cache:${url}`;
    const cached = readLS<{ data: T; savedAt: string } | null>(key, null);
    const sameUrl = loadedUrl.current === url;
    loadedUrl.current = url;
    if (!sameUrl) setState({ data: cached?.data ?? null, loading: true, error: null, fromCache: !!cached, savedAt: cached?.savedAt ?? null });
    else setState((s) => ({ ...s, loading: true }));

    // A saved copy is only a stopgap: keep trying for fresh data (15 s, 1 min, then every 5 min) while the page is open.
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleRetry = () => {
      if (cancelled) return;
      const wait = [15_000, 60_000][retries.current] ?? 300_000;
      retries.current += 1;
      retryTimer = setTimeout(() => {
        if (!cancelled && document.visibilityState === "visible") setNonce((n) => n + 1);
        else if (!cancelled) retries.current = Math.max(1, retries.current);
      }, wait);
    };

    (async () => {
      try {
        // Weak signal: stop waiting after 20 s (the saved copy is already on screen).
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 20_000);
        // Retries ask the service worker for the network only (never its saved copy).
        const fresh = retries.current > 0;
        let res = await fetch(url, { ...(sameUrl || fresh ? { cache: "no-store" as const } : {}), headers: fresh ? { "x-letan-fresh": "1" } : undefined, signal: ctrl.signal }).finally(() => clearTimeout(timer));
        let body = await res.json().catch(() => ({}));
        // A cache along the way handed us an old forecast: ask again past every cache (unique address).
        if (res.ok && !res.headers.get("x-letan-saved-at") && tooOld(body)) {
          const sep = url.includes("?") ? "&" : "?";
          const again = await fetch(`${url}${sep}fresh=${Date.now()}`, { cache: "no-store", headers: { "x-letan-fresh": "1" } }).catch(() => null);
          const b2 = again?.ok ? await again.json().catch(() => null) : null;
          if (again && b2 && !tooOld(b2)) {
            res = again;
            body = b2;
          }
        }
        if (!res.ok) throw new Error(body?.message ?? `Request failed (${res.status})`);
        // The service worker may answer with a saved copy when the network is slow: keep its real age.
        const swSaved = res.headers.get("x-letan-saved-at");
        if (swSaved) {
          if (!cancelled && (!cached || Date.parse(swSaved) >= Date.parse(cached.savedAt)))
            setState({ data: body as T, loading: false, error: "Slow connection: showing a saved copy.", fromCache: true, savedAt: swSaved });
          else if (!cancelled) setState((s) => ({ ...s, loading: false, error: "Slow connection: showing a saved copy.", fromCache: true }));
          scheduleRetry();
          return;
        }
        retries.current = 0;
        const savedAt = new Date().toISOString();
        writeLS(key, { data: body, savedAt });
        if (!cancelled) setState({ data: body as T, loading: false, error: null, fromCache: false, savedAt });
      } catch (e) {
        if (!cancelled)
          setState((s) => ({ ...s, loading: false, error: (e as Error).name === "AbortError" ? "Slow connection: showing a saved copy." : (e as Error).message || "Network error", fromCache: !!s.data }));
        scheduleRetry();
      }
    })();
    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [url, nonce]);

  return { ...state, reload };
}

/** Data that says when it was fetched from the weather provider, and that was more than 2 hours ago. */
function tooOld(body: unknown): boolean {
  const at = (body as { provenance?: { retrievedAt?: string } } | null)?.provenance?.retrievedAt;
  const t = at ? Date.parse(at) : NaN;
  return Number.isFinite(t) && Date.now() - t > 2 * 3600_000;
}
