export function productRouteIdentifier(pathname: string): string {
  const shop = pathname.match(/^\/shop\/([^/]+)\/?$/);
  if (shop) {
    try {
      return decodeURIComponent(shop[1]);
    } catch {
      return shop[1];
    }
  }
  const path = pathname.split(/[?#]/, 1)[0] || "/";
  const withLeadingSlash = path.startsWith("/") ? path : `/${path}`;
  return withLeadingSlash === "/" ? "/" : `${withLeadingSlash.replace(/\/+$/, "")}/`;
}
