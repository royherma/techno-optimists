// Flag Scout errors in "What needs you" only for feed/storage failures,
// repeated errors across runs, or a high daily total — not isolated model noise.
export function shouldWatchScoutErrors(runs) {
  let total = 0, runsWithErrors = 0;
  for (const r of runs) {
    const c = r.counts ?? {};
    if ((c.feed_errors ?? 0) > 0 || (c.storage_errors ?? 0) > 0) return true;
    const n = r.errors ?? ((c.feed_errors ?? 0) + (c.fetch_errors ?? 0) + (c.model_errors ?? 0) + (c.delivery_errors ?? 0) + (c.storage_errors ?? 0));
    if (n > 0) {
      total += n;
      runsWithErrors++;
    }
  }
  return total >= 5 || (runsWithErrors >= 2 && total >= 4);
}
