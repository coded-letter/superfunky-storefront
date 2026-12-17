// Runs the worker over items with a bounded pool; the first failure stops new work and rejects.
export async function runWithConcurrency(items, limit, worker) {
  let index = 0;
  let failed = false;
  const lane = async () => {
    while (!failed && index < items.length) {
      const item = items[index++];
      try {
        await worker(item);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
}
