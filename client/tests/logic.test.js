import { describe, it, expect } from 'vitest';
import { finalOf, leaderboard, colorFor, summarize, PALETTE } from '../src/logic.js';

const runs = [
  { id: 1, status: 'completed', is_best: false,
    final_metrics: [{ name: 'val_loss', value: 0.30 }, { name: 'val_acc', value: 0.88 }] },
  { id: 2, status: 'completed', is_best: true,
    final_metrics: [{ name: 'val_loss', value: 0.12 }, { name: 'val_acc', value: 0.95 }] },
  { id: 3, status: 'failed', is_best: false,
    final_metrics: [{ name: 'val_loss', value: 0.50 }, { name: 'val_acc', value: 0.80 }] },
];

describe('finalOf', () => {
  it('returns the value for a present metric', () => {
    expect(finalOf(runs[0], 'val_loss')).toBe(0.30);
  });
  it('returns undefined for a missing metric', () => {
    expect(finalOf(runs[0], 'nope')).toBeUndefined();
  });
  it('handles a run with no metrics', () => {
    expect(finalOf({ id: 9 }, 'val_loss')).toBeUndefined();
  });
});

describe('leaderboard', () => {
  it('ranks ascending (lower loss first) by default', () => {
    const ranked = leaderboard(runs, 'val_loss');
    expect(ranked.map((r) => r.id)).toEqual([2, 1, 3]);
  });
  it('ranks descending when asked (higher acc first)', () => {
    const ranked = leaderboard(runs, 'val_acc', 'desc');
    expect(ranked.map((r) => r.id)).toEqual([2, 1, 3]);
  });
  it('does not mutate the input array', () => {
    const before = runs.map((r) => r.id);
    leaderboard(runs, 'val_loss');
    expect(runs.map((r) => r.id)).toEqual(before);
  });
  it('sorts runs missing the metric to the bottom', () => {
    const withMissing = [...runs, { id: 4, final_metrics: [] }];
    const ranked = leaderboard(withMissing, 'val_loss');
    expect(ranked.at(-1).id).toBe(4);
  });
});

describe('colorFor', () => {
  it('is stable for the same run', () => {
    expect(colorFor(runs, 2)).toBe(colorFor(runs, 2));
  });
  it('assigns distinct colors to the first runs', () => {
    const colors = runs.map((r) => colorFor(runs, r.id));
    expect(new Set(colors).size).toBe(3);
  });
  it('wraps around the palette past its length', () => {
    const many = Array.from({ length: PALETTE.length + 1 }, (_, i) => ({ id: i }));
    expect(colorFor(many, PALETTE.length)).toBe(PALETTE[0]);
  });
});

describe('summarize', () => {
  it('counts totals and completed', () => {
    const s = summarize(runs, 'val_loss');
    expect(s.total).toBe(3);
    expect(s.completed).toBe(2);
  });
  it('reports the best run\'s metric, formatted', () => {
    expect(summarize(runs, 'val_loss').bestVal).toBe('0.1200');
  });
  it('shows a dash when no run is marked best', () => {
    const noBest = runs.map((r) => ({ ...r, is_best: false }));
    expect(summarize(noBest, 'val_loss').bestVal).toBe('—');
  });
});
