import { describe, it, expect } from 'vitest';
import { toggleColumnIds, resetColumnIds } from '../src/hooks/useHoldingsColumns.js';
import { COLUMN_DEFINITIONS, getDefaultColumnOrder } from '../src/lib/columnConfig.js';

const DEFAULTS = getDefaultColumnOrder();
const NON_REQUIRED = COLUMN_DEFINITIONS.filter(c => !c.required).map(c => c.id);
const REQUIRED = COLUMN_DEFINITIONS.filter(c => c.required).map(c => c.id);
const EXTRA_COL = NON_REQUIRED.find(id => !DEFAULTS.includes(id));

describe('toggleColumnIds', () => {
  it('(1) hides a visible column', () => {
    const colToHide = NON_REQUIRED.find(id => DEFAULTS.includes(id));
    const result = toggleColumnIds(DEFAULTS, colToHide);
    expect(result).not.toContain(colToHide);
    expect(result.length).toBe(DEFAULTS.length - 1);
  });

  it('(3) column order is preserved after toggling a column back off', () => {
    const added = toggleColumnIds(DEFAULTS, EXTRA_COL);
    expect(added[added.length - 1]).toBe(EXTRA_COL);
    const original = added.slice(0, DEFAULTS.length);
    expect(original).toEqual(DEFAULTS);
  });

  it('adds a hidden column when it is not in the current list', () => {
    const result = toggleColumnIds(DEFAULTS, EXTRA_COL);
    expect(result).toContain(EXTRA_COL);
    expect(result.length).toBe(DEFAULTS.length + 1);
  });

  it('does not remove required columns', () => {
    const requiredColId = REQUIRED[0];
    const result = toggleColumnIds(DEFAULTS, requiredColId);
    expect(result).toContain(requiredColId);
    expect(result).toEqual(DEFAULTS);
  });
});

describe('resetColumnIds', () => {
  it('(2) restores the default column order', () => {
    expect(resetColumnIds()).toEqual(getDefaultColumnOrder());
  });

  it('is idempotent — calling twice returns the same defaults', () => {
    expect(resetColumnIds()).toEqual(resetColumnIds());
  });
});
