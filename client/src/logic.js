// Pure functions — no Vue, no DOM, no network. Unit-testable in isolation.
// These encode the dashboard's core logic so it can be verified without a browser.

export const PALETTE = ['#4c8dff', '#f778ba', '#3fb950', '#d29922', '#a371f7', '#f85149'];

// Final value of a metric for a run, from its final_metrics array.
export function finalOf(run, metricName) {
  return run.final_metrics?.find((m) => m.name === metricName)?.value;
}

// Rank runs by a metric. Lower-is-better by default (loss); pass dir='desc' for accuracy.
// Runs missing the metric sort to the bottom regardless of direction.
export function leaderboard(runs, metricName, dir = 'asc') {
  const missing = dir === 'asc' ? Infinity : -Infinity;
  return [...runs].sort((a, b) => {
    const av = finalOf(a, metricName) ?? missing;
    const bv = finalOf(b, metricName) ?? missing;
    return dir === 'asc' ? av - bv : bv - av;
  });
}

// Stable color for a run, keyed on its position in the run list.
export function colorFor(runs, runId) {
  const i = runs.findIndex((r) => r.id === runId);
  return PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length];
}

// Summary stats for the cards.
export function summarize(runs, metricName) {
  const best = runs.find((r) => r.is_best);
  const bestVal = best ? finalOf(best, metricName) : undefined;
  return {
    total: runs.length,
    completed: runs.filter((r) => r.status === 'completed').length,
    bestVal: bestVal === undefined ? '—' : bestVal.toFixed(4),
  };
}
