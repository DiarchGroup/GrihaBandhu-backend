// Fields compared to decide whether an item present in both snapshots
// counts as "changed" — deliberately excludes bookkeeping columns
// (sort_order, created_at/updated_at, calculation_version,
// rate_snapshot_json) that can differ without the item itself meaning
// anything different to a PM comparing two versions.
const COMPARED_FIELDS = [
  'label',
  'category',
  'unit',
  'quantity',
  'unit_rate_inr',
  'wastage_percent',
  'margin_percent',
  'discount_percent',
  'taxable_amount_inr',
  'hsn_sac_code',
] as const;

export interface SnapshotItem {
  id: string;
  [key: string]: unknown;
}

export interface ItemChange {
  id: string;
  before: SnapshotItem;
  after: SnapshotItem;
  changedFields: string[];
}

export interface EstimateSnapshotDiff {
  itemsAdded: SnapshotItem[];
  itemsRemoved: SnapshotItem[];
  itemsChanged: ItemChange[];
}

// Pure — no I/O, no framework dependency — so it's directly unit-testable
// the same way BoqCalculatorService is, and reusable wherever two item
// snapshots need comparing.
export function diffEstimateSnapshots(
  before: SnapshotItem[],
  after: SnapshotItem[],
): EstimateSnapshotDiff {
  const beforeById = new Map(before.map((item) => [item.id, item]));
  const afterById = new Map(after.map((item) => [item.id, item]));

  const itemsAdded = after.filter((item) => !beforeById.has(item.id));
  const itemsRemoved = before.filter((item) => !afterById.has(item.id));

  const itemsChanged: ItemChange[] = [];
  for (const [id, beforeItem] of beforeById) {
    const afterItem = afterById.get(id);
    if (!afterItem) continue;
    const changedFields = COMPARED_FIELDS.filter(
      (field) => beforeItem[field] !== afterItem[field],
    );
    if (changedFields.length > 0) {
      itemsChanged.push({
        id,
        before: beforeItem,
        after: afterItem,
        changedFields,
      });
    }
  }

  return { itemsAdded, itemsRemoved, itemsChanged };
}
