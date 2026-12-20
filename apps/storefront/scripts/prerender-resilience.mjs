export function shouldRetryIsolatedRoutes(error) {
  return error?.name === "TimeoutError"
    || error?.name === "AbortError"
    || (error?.name === "GraphqlHttpError" && error.status >= 500);
}

export async function optionalSvgDimensions(load, source, warn = console.warn) {
  try {
    return await load();
  } catch (error) {
    warn(`[prerender] SVG dimensions unavailable for ${source}; preserving the image without intrinsic dimensions: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

export function isBackendTransportTimeout(error) {
  const seen = new Set();
  for (let current = error; current && typeof current === "object" && !seen.has(current); current = current.cause) {
    seen.add(current);
    if (current.name === "TimeoutError" || current.name === "AbortError"
      || current.code === "UND_ERR_CONNECT_TIMEOUT"
      || /timed out|timeout|aborted|circuit is open/i.test(String(current.message || ""))) return true;
  }
  return false;
}

export function shouldSkipOptionalRouteSeed(backendUnavailable, archiveUnavailable, isArchive) {
  return backendUnavailable || (archiveUnavailable && isArchive);
}

export function createSeedFailureBudget(limit, warn = console.warn, scope = "route") {
  let failures = 0;
  let stopped = false;
  return {
    get stopped() { return stopped; },
    failure() {
      failures += 1;
      if (!stopped && failures >= limit) {
        stopped = true;
        warn(`[hydration] Repeated backend failures; skipping remaining optional ${scope} seeds. Runtime loading remains enabled.`);
      }
    },
  };
}
