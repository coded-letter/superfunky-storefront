const STOREFRONT_PROXIED_MEDIA_PATH = /^\/wp-content\/uploads\/.+\.(?:pdf|glb)$/i;
const STOREFRONT_UPLOAD_PATH = /^\/wp-content\/uploads\/.*[^/]$/i;

export function isStorefrontProxiedMediaPath(pathname: string): boolean {
  return STOREFRONT_PROXIED_MEDIA_PATH.test(pathname);
}

export function isStorefrontUploadPath(pathname: string): boolean {
  return STOREFRONT_UPLOAD_PATH.test(pathname);
}

export function storefrontProxiedMediaUrl(
  source: string,
  {
    backendOrigin,
    backendBasePath = "",
    baseUrl,
    includeAllUploads = false,
  }: {
    backendOrigin: string | undefined;
    backendBasePath?: string;
    baseUrl: string;
    includeAllUploads?: boolean;
  },
): string | null {
  if (!backendOrigin) return null;
  try {
    const mediaUrl = new URL(source, baseUrl);
    if (mediaUrl.origin !== new URL(backendOrigin).origin) return null;
    const basePath = backendBasePath.replace(/\/+$/, "");
    let path = mediaUrl.pathname;
    if (basePath && path.startsWith(`${basePath}/`)) {
      path = path.slice(basePath.length);
    } else if (basePath && !source.startsWith("/")) {
      return null;
    } else if (basePath && source.startsWith("//")) {
      return null;
    }
    if (!(includeAllUploads ? isStorefrontUploadPath(path) : isStorefrontProxiedMediaPath(path))) return null;
    return `${path}${mediaUrl.search}${mediaUrl.hash}`;
  } catch {
    return null;
  }
}
