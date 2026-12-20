export type GraphqlRequestPriority = "normal" | "interactive";

export function createGraphqlRequestLimiter(limit: number, releaseDelayMs = 0) {
  let active = 0;
  let priorityBurst = 0;
  const normal: (() => void)[] = [];
  const interactive: (() => void)[] = [];

  async function acquire(priority: GraphqlRequestPriority = "normal"): Promise<void> {
    if (active < limit) {
      active += 1;
      return;
    }
    await new Promise<void>((resolve) => {
      (priority === "interactive" ? interactive : normal).push(resolve);
    });
  }

  function release(): void {
    const advance = () => {
      const chooseInteractive = interactive.length > 0 && (normal.length === 0 || priorityBurst < 3);
      const next = chooseInteractive ? interactive.shift() : normal.shift();
      if (next) {
        priorityBurst = chooseInteractive ? priorityBurst + 1 : 0;
        next();
      } else {
        priorityBurst = 0;
        active -= 1;
      }
    };
    if (releaseDelayMs > 0) setTimeout(advance, releaseDelayMs);
    else advance();
  }

  return { acquire, release };
}
