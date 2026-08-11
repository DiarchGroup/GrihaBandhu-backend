import { diffEstimateSnapshots } from './estimate-version-diff';

const ITEM_A = {
  id: 'boq_line_1',
  label: 'Cement',
  category: 'cement',
  unit: 'bag',
  quantity: 10,
  unit_rate_inr: 420,
  wastage_percent: 0,
  margin_percent: 0,
  discount_percent: 0,
  taxable_amount_inr: 4200,
  hsn_sac_code: '2523',
  sort_order: 0, // not compared — bookkeeping field
};

describe('diffEstimateSnapshots', () => {
  it('reports no changes for two identical snapshots', () => {
    const diff = diffEstimateSnapshots([ITEM_A], [{ ...ITEM_A }]);

    expect(diff.itemsAdded).toEqual([]);
    expect(diff.itemsRemoved).toEqual([]);
    expect(diff.itemsChanged).toEqual([]);
  });

  it('ignores bookkeeping fields like sort_order when nothing meaningful changed', () => {
    const diff = diffEstimateSnapshots(
      [ITEM_A],
      [{ ...ITEM_A, sort_order: 99 }],
    );

    expect(diff.itemsChanged).toEqual([]);
  });

  it('detects an item added in the newer snapshot', () => {
    const newItem = { ...ITEM_A, id: 'boq_line_2', label: 'Sand' };
    const diff = diffEstimateSnapshots([ITEM_A], [ITEM_A, newItem]);

    expect(diff.itemsAdded).toEqual([newItem]);
    expect(diff.itemsRemoved).toEqual([]);
  });

  it('detects an item removed in the newer snapshot', () => {
    const removedItem = { ...ITEM_A, id: 'boq_line_2', label: 'Sand' };
    const diff = diffEstimateSnapshots([ITEM_A, removedItem], [ITEM_A]);

    expect(diff.itemsRemoved).toEqual([removedItem]);
    expect(diff.itemsAdded).toEqual([]);
  });

  it('detects a changed quantity and reports which fields changed', () => {
    const after = { ...ITEM_A, quantity: 20, taxable_amount_inr: 8400 };
    const diff = diffEstimateSnapshots([ITEM_A], [after]);

    expect(diff.itemsChanged).toHaveLength(1);
    expect(diff.itemsChanged[0].id).toBe(ITEM_A.id);
    expect(diff.itemsChanged[0].changedFields.sort()).toEqual(
      ['quantity', 'taxable_amount_inr'].sort(),
    );
    expect(diff.itemsChanged[0].before).toBe(ITEM_A);
    expect(diff.itemsChanged[0].after).toBe(after);
  });

  it('handles empty snapshots without erroring', () => {
    expect(diffEstimateSnapshots([], [])).toEqual({
      itemsAdded: [],
      itemsRemoved: [],
      itemsChanged: [],
    });
  });
});
