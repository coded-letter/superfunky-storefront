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
