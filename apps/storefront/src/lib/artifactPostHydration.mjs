import { backendPostUriFromStorefrontPath } from "./postRoutePaths.mjs";

export function artifactPostSeed(artifact, seed, pathname) {
  const route = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  const artifactEntry = artifact?.entries?.find((entry) => entry.cacheKey === `artifact-route:v1:${route}`);
  const postKey = `post:${backendPostUriFromStorefrontPath(pathname)}`;
  const postEntry = seed?.entries?.find((entry) => entry.cacheKey === postKey);
  const post = postEntry?.value;
  const current = artifactEntry?.value;
  if (current?.postType !== "post" || !post || current.databaseId !== post.databaseId) return null;
  const isLocalTimestamp = (value) => typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(value);
  const matchesLocalTime = isLocalTimestamp(current.modifiedLocal)
    && isLocalTimestamp(post.modified)
    && current.modifiedLocal === post.modified;
  const hasTimezone = (value) => typeof value === "string" && /(?:Z|[+-]\d\d:\d\d)$/i.test(value);
  const matchesUtcTime = hasTimezone(current.modified) && hasTimezone(post.modified)
    && Number.isFinite(Date.parse(current.modified))
    && Date.parse(current.modified) === Date.parse(post.modified);
  if (!matchesLocalTime && !matchesUtcTime) return null;

  return {
    ...seed,
    entries: [
      postEntry,
      {
        cacheKey: `content-node:v3:${route === "/" ? "/" : `${route}/`}`,
        value: { type: "Post" },
        dependencies: postEntry.dependencies,
      },
    ],
  };
}

export async function loadArtifactPostSeed(pathname, artifact, fetcher = fetch) {
  const signal = AbortSignal.timeout(2_000);
  const manifestResponse = await fetcher("/assets/storefront-post-hydration.json", {
    cache: "no-cache", credentials: "same-origin", signal,
  });
  if (manifestResponse.status === 404) return null;
  if (!manifestResponse.ok) throw new Error(`Post hydration manifest returned HTTP ${manifestResponse.status}`);
  const manifest = await manifestResponse.json();
  const route = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  const asset = manifest?.[route];
  if (asset === undefined) return null;
  if (typeof asset !== "string" || !/^\/assets\/storefront-hydration-route-[a-z0-9-]+\.json$/.test(asset)) {
    throw new Error("Post hydration manifest contained an invalid asset path");
  }
  const response = await fetcher(asset, { credentials: "same-origin", signal });
  if (!response.ok) throw new Error(`Post hydration asset returned HTTP ${response.status}`);
  return artifactPostSeed(artifact, await response.json(), pathname);
}
