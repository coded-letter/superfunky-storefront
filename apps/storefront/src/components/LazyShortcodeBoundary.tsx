import { Component, lazy, type ComponentType, type ErrorInfo, type ReactNode } from "react";

const RELOAD_KEY = "funky:chunk-reload";

function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|MIME type|Unable to preload CSS/i.test(message);
}

/**
 * Lazy import that retries once and then reloads the page a single time. A stale or
 * HTML-fallback chunk (blocked by strict MIME checking) otherwise rejects the import and
 * unmounts the whole React tree.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstError) {
      try {
        await new Promise((resolve) => setTimeout(resolve, 400));
        return await factory();
      } catch (error) {
        if (typeof window !== "undefined" && isChunkLoadError(error) && !sessionStorage.getItem(RELOAD_KEY)) {
          sessionStorage.setItem(RELOAD_KEY, "1");
          window.location.reload();
          return new Promise<{ default: T }>(() => undefined);
        }
        throw error instanceof Error ? error : firstError;
      }
    }
  });
}

type Props = { children: ReactNode; fallback?: ReactNode };

/** Keeps a failing lazy shortcode from crashing the surrounding page. */
export class LazyShortcodeBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.warn("Shortcode failed to load.", error, info.componentStack);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
