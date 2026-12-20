import { useEffect, useRef, useState } from "react";
import {
  validateContentRevision,
  validateStorefrontHydrationPayload,
  type ContentRevisionV1,
  type StorefrontHydrationPayloadV1,
} from "@funky/shared";
import { recordTiming, timingStart } from "./performanceTiming.ts";

/** Client-side freshness layer for the generated Vite storefront.
 *
 * Production builds discover public CMS URLs and emit static HTML entry points.
 * This stale-while-revalidate cache complements that build-time layer for frequently
 * changing commerce and community data:
 *
 *  1. Render instantly from the last-known-good response cached in `localStorage`.
 *  2. Kick off a background refetch immediately; swap in the fresh data when it
 *     resolves, with no loading spinner if a cached value was already shown.
 *  3. On any fetch failure, keep serving the stale cache rather than replacing usable
 *     content with an error.
 *
 * The cache remains a second, client-side layer of freshness on top of generated pages. */

export type IncrementalDataState<T> = {
  data: T | null;
  /** `true` until the first response (cached or network) has resolved. */
  isLoading: boolean;
  /** `true` while a background refetch is in flight after a stale cache hit. */
  isRevalidating: boolean;
  /** Refresh failures are exposed with cached data when immediate refresh is requested. */
  error: Error | null;
};

const memoryCache = new Map<string, unknown>();
const inFlightRequests = new Map<string, Promise<unknown>>();
const backgroundRefreshes = new Map<string, ReturnType<typeof setTimeout>>();
const refreshSubscribers = new Map<string, Set<(value: unknown) => void>>();
const recentVerifiedData = new Map<string, { value: unknown; at: number; hydrationProtectedUntil?: number }>();
const cacheGenerations = new Map<string, number>();
const VERIFIED_PREFETCH_TTL_MS = 5_000;
const artifactMetadata = new Map<string, ArtifactSeedMetadata>();
const hydrationCachePrefixes = [
  "artifact-route:v1:",
  "artifact-navigation:v1:",
  "navigation-data:v16:",
  "navigation-assistant:v2:",
  "storefront-route-registry:v6:",
  "storefront-route-registry:v10:",
  "storefront-route-registry:v11:",
  "commerce-data:v4:",
  "commerce-data:v6:",
  "commerce-data:v7:",
  "blog-data:v4:",
  "blog-data:v5:",
  "blog-data:summary:v1:",
  "community:v11:",
  "community:v12:",
  "community:feed:v1:",
  "community:feed:v2:",
  "author:v2:",
  "author:v3:",
  "post:/",
  "post-category-archive:",
  "post-tag-archive:",
  "product:",
  "product-category:v2:",
  "product-tag:v2:",
  "product-brand:v2:",
  "product-category:v3:",
  "product-tag:v3:",
  "product-brand:v3:",
  "page:/",
  "content-page-by-uri:v1:/",
  "content-node:v2:/",
  "content-node:v3:/",
  "home-page:v1:",
];
let revisionRequest: Promise<ContentRevisionV1> | null = null;
let revisionCheckedAt = 0;

type ArtifactSeedMetadata = {
  contentRevision: number;
  expiresAt: string;
  dependencies: string[];
};

function storageKeyFor(cacheKey: string): string {
  return `funkycommerce-isg-cache:${cacheKey}`;
}

function metadataKeyFor(storageKey: string): string {
  return storageKey.replace("funkycommerce-isg-cache:", "funkycommerce-isg-meta:");
}

function readPersistedCache<T>(key: string): T | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writePersistedCache<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full/unavailable — the in-memory cache still keeps this session fast.
  }
}

function readArtifactMetadata(storageKey: string): ArtifactSeedMetadata | null {
  const memory = artifactMetadata.get(storageKey);
  if (memory) return memory;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(metadataKeyFor(storageKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ArtifactSeedMetadata>;
    if (
      !Number.isInteger(parsed.contentRevision)
      || typeof parsed.expiresAt !== "string"
      || !Array.isArray(parsed.dependencies)
      || !parsed.dependencies.every((dependency) => typeof dependency === "string")
    ) {
      return null;
    }
    const metadata = parsed as ArtifactSeedMetadata;
    artifactMetadata.set(storageKey, metadata);
    return metadata;
  } catch {
    return null;
  }
}

function writeArtifactMetadata(storageKey: string, metadata: ArtifactSeedMetadata): void {
  artifactMetadata.set(storageKey, metadata);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(metadataKeyFor(storageKey), JSON.stringify(metadata));
  } catch {
    // Artifact data remains valid in memory when browser storage is unavailable.
  }
}

function clearArtifactMetadata(storageKey: string): void {
  artifactMetadata.delete(storageKey);
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(metadataKeyFor(storageKey));
  } catch {
    // In-memory metadata has still been cleared for this session.
  }
}

function readCache<T>(storageKey: string): T | null {
  return (memoryCache.get(storageKey) as T | undefined) ?? readPersistedCache<T>(storageKey);
}

function supersedePendingRefresh(storageKey: string): void {
  cacheGenerations.set(storageKey, (cacheGenerations.get(storageKey) ?? 0) + 1);
  const timer = backgroundRefreshes.get(storageKey);
  if (timer !== undefined) clearTimeout(timer);
  backgroundRefreshes.delete(storageKey);
  recentVerifiedData.delete(storageKey);
  inFlightRequests.delete(storageKey);
}

function artifactRevisionEndpoint(): string | null {
  if (typeof document === "undefined") return null;
  return document.querySelector<HTMLMetaElement>(
    'meta[name="storefront-artifact-revision-endpoint"]',
  )?.content || null;
}

function isTrustedSeed(metadata: ArtifactSeedMetadata | null): boolean {
  if (!metadata) return false;
  const expiresAt = Date.parse(metadata.expiresAt);
  return Number.isFinite(expiresAt) && expiresAt > Date.now();
}

export function preloadIncrementalData<T>(cacheKey: string, fetcher: () => Promise<T>): Promise<T> {
  const storageKey = storageKeyFor(cacheKey);
  const existing = inFlightRequests.get(storageKey) as Promise<T> | undefined;
  if (existing) return existing;

  const request = fetcher()
    .then((fresh) => {
      const privateResponse = Boolean(
        fresh && typeof fresh === "object" && (fresh as { cachePrivate?: boolean }).cachePrivate,
      );
      if (!privateResponse && inFlightRequests.get(storageKey) === request) {
        clearArtifactMetadata(storageKey);
        memoryCache.set(storageKey, fresh);
        writePersistedCache(storageKey, fresh);
      }
      return fresh;
    })
    .finally(() => {
      if (inFlightRequests.get(storageKey) === request) inFlightRequests.delete(storageKey);
    });
  inFlightRequests.set(storageKey, request);
  return request;
}

export function seedIncrementalData<T>(cacheKey: string, value: T): void {
  const storageKey = storageKeyFor(cacheKey);
  supersedePendingRefresh(storageKey);
  clearArtifactMetadata(storageKey);
  memoryCache.set(storageKey, value);
}

export function invalidateIncrementalDataPrefix(cacheKeyPrefix: string): void {
  const storagePrefix = storageKeyFor(cacheKeyPrefix);
  const affected = new Set([
    ...memoryCache.keys(), ...inFlightRequests.keys(), ...backgroundRefreshes.keys(),
    ...recentVerifiedData.keys(), ...cacheGenerations.keys(),
  ]);
  for (const key of affected) {
    if (key.startsWith(storagePrefix)) {
      cacheGenerations.set(key, (cacheGenerations.get(key) ?? 0) + 1);
    }
  }
  for (const key of memoryCache.keys()) {
    if (key.startsWith(storagePrefix)) memoryCache.delete(key);
  }
  for (const key of artifactMetadata.keys()) {
    if (key.startsWith(storagePrefix)) artifactMetadata.delete(key);
  }
  for (const key of inFlightRequests.keys()) {
    if (key.startsWith(storagePrefix)) inFlightRequests.delete(key);
  }
  for (const [key, timer] of backgroundRefreshes) {
    if (key.startsWith(storagePrefix)) {
      clearTimeout(timer);
      backgroundRefreshes.delete(key);
    }
  }
  for (const key of recentVerifiedData.keys()) {
    if (key.startsWith(storagePrefix)) recentVerifiedData.delete(key);
  }
  if (typeof window === "undefined") return;
  try {
    const keys = Array.from({ length: window.localStorage.length }, (_, index) => window.localStorage.key(index))
      .filter((key): key is string => Boolean(key));
    for (const key of keys) {
      if (key.startsWith(storagePrefix) || key.startsWith(metadataKeyFor(storagePrefix))) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // In-memory invalidation still prevents stale data in the active session.
  }
}

export function seedStorefrontHydration(input: unknown): StorefrontHydrationPayloadV1 | null {
  const result = validateStorefrontHydrationPayload(input);
  if (!result.ok) {
    console.error(
      "Storefront artifact hydration was rejected:",
      result.issues.map(({ path, message }) => `${path}: ${message}`).join("; "),
    );
    return null;
  }
  for (const entry of result.value.entries) {
    const compatible = hydrationCachePrefixes.some((prefix) => entry.cacheKey.startsWith(prefix))
      || entry.cacheKey === "wordpress-theme-styles:v5";
    if (!compatible) continue;
    const storageKey = storageKeyFor(entry.cacheKey);
    const recent = recentVerifiedData.get(storageKey);
    if (recent && recent.value === readCache(storageKey)
      && recent.hydrationProtectedUntil !== undefined && recent.hydrationProtectedUntil > Date.now()) continue;
    supersedePendingRefresh(storageKey);
    memoryCache.set(storageKey, entry.value);
    writePersistedCache(storageKey, entry.value);
    writeArtifactMetadata(storageKey, {
      contentRevision: result.value.contentRevision,
      expiresAt: result.value.expiresAt,
      dependencies: entry.dependencies,
    });
  }
  return result.value;
}

export function prefetchIncrementalData<T>(cacheKey: string, fetcher: () => Promise<T>): Promise<T> {
  const cached = readCache<T>(storageKeyFor(cacheKey));
  return cached === null ? preloadIncrementalData(cacheKey, fetcher) : Promise.resolve(cached);
}

function scheduleBackgroundRefresh<T>(cacheKey: string, fetcher: () => Promise<T>, delayMs: number, verifiedTtlMs: number): void {
  const storageKey = storageKeyFor(cacheKey);
  if (backgroundRefreshes.has(storageKey)) return;
  const generation = cacheGenerations.get(storageKey) ?? 0;
  const timer = setTimeout(() => {
    if (backgroundRefreshes.get(storageKey) !== timer) return;
    backgroundRefreshes.delete(storageKey);
    if (!refreshSubscribers.get(storageKey)?.size) {
      return;
    }
    void preloadIncrementalData(cacheKey, fetcher).then((full) => {
      if ((cacheGenerations.get(storageKey) ?? 0) !== generation || readCache<T>(storageKey) !== full) return;
      const at = Date.now();
      recentVerifiedData.set(storageKey, {
        value: full, at,
        hydrationProtectedUntil: verifiedTtlMs > VERIFIED_PREFETCH_TTL_MS ? at + verifiedTtlMs : undefined,
      });
      refreshSubscribers.get(storageKey)?.forEach((notify) => notify(full));
    }).catch((error: unknown) => {
      console.warn("Background content refresh failed; retaining live commerce data.", error);
    });
  }, delayMs);
  backgroundRefreshes.set(storageKey, timer);
}

export function refreshIncrementalData<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  refreshCached: (cached: T) => Promise<T | null>,
  backgroundRefreshDelayMs = 10_000,
  verifiedTtlMs = VERIFIED_PREFETCH_TTL_MS,
): Promise<T> {
  const storageKey = storageKeyFor(cacheKey);
  const cached = readCache<T>(storageKey);
  const generation = cacheGenerations.get(storageKey) ?? 0;
  const recent = recentVerifiedData.get(storageKey);
  if (recent && cached === recent.value && Date.now() >= recent.at && Date.now() - recent.at < verifiedTtlMs) {
    return Promise.resolve(cached as T);
  }
  let usedFast = false;
  return preloadIncrementalData(cacheKey, async () => {
    if (cached !== null) {
      const fastStart = timingStart();
      try {
        const fast = await refreshCached(cached);
        if (fast !== null) {
          recordTiming("storefront:commerce-lightweight-refresh", fastStart);
          usedFast = true;
          return fast;
        }
      } catch (error) {
        console.warn("Lightweight refresh failed; using the full content loader.", error);
      }
      recordTiming("storefront:commerce-lightweight-fallback", fastStart);
      const fallbackStart = timingStart();
      try {
        return await fetcher();
      } finally {
        recordTiming("storefront:commerce-full-fallback", fallbackStart);
      }
    }
    return fetcher();
  }).then((result) => {
    if ((cacheGenerations.get(storageKey) ?? 0) === generation && readCache<T>(storageKey) === result) {
      const at = Date.now();
      recentVerifiedData.set(storageKey, {
        value: result, at,
        hydrationProtectedUntil: verifiedTtlMs > VERIFIED_PREFETCH_TTL_MS ? at + verifiedTtlMs : undefined,
      });
      if (usedFast) scheduleBackgroundRefresh(cacheKey, fetcher, backgroundRefreshDelayMs, verifiedTtlMs);
    }
    return result;
  });
}

type KeyedIncrementalDataState<T> = IncrementalDataState<T> & {
  storageKey: string;
};

function initialState<T>(storageKey: string, refreshSeedImmediately = false): KeyedIncrementalDataState<T> {
  const data = readCache<T>(storageKey);
  const metadata = data === null ? null : readArtifactMetadata(storageKey);
  const trustedAndCurrent = isTrustedSeed(metadata) && !refreshSeedImmediately;
  return {
    storageKey,
    data,
    isLoading: data === null,
    isRevalidating: data !== null && !trustedAndCurrent,
    error: null,
  };
}

async function latestContentRevision() {
  if (revisionRequest && Date.now() - revisionCheckedAt < 15_000) return revisionRequest;
  const endpoint = artifactRevisionEndpoint();
  if (!endpoint) return null;
  revisionCheckedAt = Date.now();
  revisionRequest = fetch(endpoint, {
    method: "GET",
    headers: { Accept: "application/json" },
    credentials: "omit",
  })
    .then(async (response) => {
      if (!response.ok) throw new Error(`Artifact revision check failed with HTTP ${response.status}`);
      const result = validateContentRevision(await response.json());
      if (!result.ok) {
        throw new Error(result.issues.map(({ path, message }) => `${path}: ${message}`).join("; "));
      }
      return result.value;
    })
    .catch((error) => {
      revisionRequest = null;
      revisionCheckedAt = 0;
      throw error;
    });
  return revisionRequest;
}

async function shouldRefreshArtifactSeed(storageKey: string, metadata: ArtifactSeedMetadata): Promise<boolean> {
  if (!isTrustedSeed(metadata) || readArtifactMetadata(storageKey) !== metadata) return true;
  if (metadata.contentRevision <= 0) return false;
  const latest = await latestContentRevision();
  if (readArtifactMetadata(storageKey) !== metadata) return true;
  if (!latest || latest.revision <= metadata.contentRevision) return false;

  const exactlyNextRevision = latest.revision === metadata.contentRevision + 1;
  const affected = latest.dependencies.some((dependency) => metadata.dependencies.includes(dependency));
  if (exactlyNextRevision && !affected) {
    writeArtifactMetadata(storageKey, {
      ...metadata,
      contentRevision: latest.revision,
    });
    return false;
  }
  return true;
}

function waitForStorefrontIdle(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();

  return new Promise((resolve) => {
    const schedule = () => {
      if ("requestIdleCallback" in window) {
        window.requestIdleCallback(() => resolve(), { timeout: 2_000 });
      } else {
        window.setTimeout(resolve, 0);
      }
    };

    if (document.documentElement.dataset.storefrontReady === "true"
      || document.querySelector('[data-storefront-ready="true"]')) {
      schedule();
      return;
    }
    window.addEventListener("funky:storefront-ready", schedule, { once: true });
  });
}

/** @param cacheKey Stable, unique key for this query (e.g. `product:${slug}`) —
 * used for both the in-memory and localStorage cache layers. */
export function useIncrementalData<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  enabled = true,
  options?: {
    refreshSeedImmediately?: boolean;
    refreshCached?: (cached: T) => Promise<T | null>;
    backgroundRefreshDelayMs?: number;
    refreshIntervalMs?: number;
  },
): IncrementalDataState<T> {
  const refreshSeedImmediately = options?.refreshSeedImmediately === true;
  const storageKey = storageKeyFor(cacheKey);
  const [state, setState] = useState<KeyedIncrementalDataState<T>>(() => initialState<T>(storageKey, refreshSeedImmediately));
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const currentState = state.storageKey === storageKey ? state : initialState<T>(storageKey, refreshSeedImmediately);

  useEffect(() => {
    let cancelled = false;
    const cached = readCache<T>(storageKey);
    if (!enabled) {
      setState({
        storageKey,
        data: cached,
        isLoading: false,
        isRevalidating: false,
        error: null,
      });
      return () => {
        cancelled = true;
      };
    }
    const metadata = cached === null ? null : readArtifactMetadata(storageKey);
    const fetchFull = fetcherRef.current;
    const refreshCached = optionsRef.current?.refreshCached;
    const backgroundDelay = optionsRef.current?.backgroundRefreshDelayMs;
    const refreshInterval = optionsRef.current?.refreshIntervalMs;
    const subscribers = refreshSubscribers.get(storageKey) ?? new Set<(value: unknown) => void>();
    const onBackgroundRefresh = (value: unknown) => {
      if (!cancelled) setState({
        storageKey, data: value as T, isLoading: false, isRevalidating: false, error: null,
      });
    };
    subscribers.add(onBackgroundRefresh);
    refreshSubscribers.set(storageKey, subscribers);
    const trustedAndCurrent = isTrustedSeed(metadata) && !refreshSeedImmediately;
    setState({
      storageKey,
      data: cached,
      isLoading: cached === null,
      isRevalidating: cached !== null && !trustedAndCurrent,
      error: null,
    });

    const refresh = async () => {
      if (cached !== null && metadata && !refreshSeedImmediately) {
        await waitForStorefrontIdle();
        if (cancelled) return cached;
        try {
          if (!(await shouldRefreshArtifactSeed(storageKey, metadata))) return cached;
        } catch (error) {
          console.warn("Artifact revision check failed; refreshing live data.", error);
        }
        if (cancelled) return cached;
      }
      return refreshCached
        ? refreshIncrementalData(cacheKey, fetchFull, refreshCached, backgroundDelay, refreshInterval)
        : preloadIncrementalData(cacheKey, fetchFull);
    };

    refresh()
      .then((fresh) => {
        if (cancelled) return;
        setState({
          storageKey,
          data: fresh,
          isLoading: false,
          isRevalidating: false,
          error: null,
        });
      })
      .catch((err: Error) => {
        if (cancelled) return;
        setState({
          storageKey,
          data: cached,
          isLoading: false,
          isRevalidating: false,
          error: cached === null || refreshSeedImmediately ? err : null,
        });
      });

    const interval = refreshInterval && refreshInterval > 0 && refreshCached
      ? setInterval(() => {
          void refreshIncrementalData(cacheKey, fetcherRef.current, refreshCached, backgroundDelay, refreshInterval)
            .then((fresh) => {
              if (!cancelled) setState({ storageKey, data: fresh, isLoading: false, isRevalidating: false, error: null });
            })
            .catch((error: unknown) => {
              if (!cancelled) setState((previous) => ({
                ...previous,
                error: error instanceof Error ? error : new Error(String(error)),
              }));
            });
        }, refreshInterval)
      : undefined;

    return () => {
      cancelled = true;
      if (interval !== undefined) clearInterval(interval);
      subscribers.delete(onBackgroundRefresh);
      if (subscribers.size === 0) refreshSubscribers.delete(storageKey);
    };
    // Re-runs only when the query identity changes — `fetcherRef` keeps the latest
    // closure available without retriggering the effect on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey, enabled, refreshSeedImmediately, storageKey]);

  return {
    data: currentState.data,
    isLoading: currentState.isLoading,
    isRevalidating: currentState.isRevalidating,
    error: currentState.error,
  };
}
