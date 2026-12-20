export function waitForHydrationAssets(request, timeoutMs = 2_000) {
  let timer;
  const deadline = new Promise((resolve) => {
    timer = setTimeout(() => resolve([]), timeoutMs);
  });
  return Promise.race([request, deadline]).finally(() => clearTimeout(timer));
}
