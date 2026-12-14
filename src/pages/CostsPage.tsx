import Decimal from 'decimal.js';
import { Coins, Edit3, Info, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { SheetModal } from '../components/SheetModal';
import { EmptyState, ErrorBanner, LoadingRows, SuccessBanner } from '../components/StateViews';
import { useAuth } from '../lib/auth';
import { toFriendlyError } from '../lib/errors';
import {
  decimalToPayloadNumber,
  formatMoney,
  formatPercent,
  formatQuantityWithUnit,
  formatTimestamp,
  parseDecimal,
} from '../lib/format';
import { getSupabaseClient } from '../lib/supabase';
import type { BaseUnit, ItemCostRow, ItemRow, ItemUnitRow } from '../lib/types';

function formatScaledUnitCost(
  costPerBase: number,
  baseUnit: BaseUnit,
  currencyCode: string,
): string | null {
  if (baseUnit !== 'g' && baseUnit !== 'ml') {
    return null;
  }
  const scaled = new Decimal(costPerBase).times(1000);
  const label = baseUnit === 'g' ? 'kg' : 'L';
  return `${formatMoney(scaled, currencyCode, 2)} / ${label}`;
}

export function CostsPage() {
  const { organizationId, orgSettings, can } = useAuth();
  const canEditCosts = can('items.cost.edit');
  const currencyCode = orgSettings?.currency_code ?? 'USD';

  const [items, setItems] = useState<ItemRow[]>([]);
  const [itemUnits, setItemUnits] = useState<ItemUnitRow[]>([]);
  const [costs, setCosts] = useState<ItemCostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState('');

  const [selectedItem, setSelectedItem] = useState<ItemRow | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);

    try {
      const supabase = getSupabaseClient();
      const [itemsRes, unitsRes, costsRes] = await Promise.all([
        supabase
          .from('items')
          .select('id, organization_id, name, category, item_type, base_unit, yield_pct, supplier, active')
          .eq('organization_id', organizationId)
          .eq('active', true)
          .order('name', { ascending: true }),
        supabase
          .from('item_units')
          .select('id, organization_id, item_id, unit_name, factor_to_base, active')
          .eq('organization_id', organizationId)
          .eq('active', true)
          .order('unit_name', { ascending: true }),
        supabase.rpc('get_item_costs', { p_org: organizationId }),
      ]);

      if (itemsRes.error) {
        setLoadError(toFriendlyError(itemsRes.error, 'Could not load ingredients.'));
        return;
      }
      if (unitsRes.error) {
        setLoadError(toFriendlyError(unitsRes.error, 'Could not load pack sizes.'));
        return;
      }
      if (costsRes.error) {
        setLoadError(toFriendlyError(costsRes.error, 'Could not load item costs.'));
        return;
      }

      setItems((itemsRes.data ?? []) as ItemRow[]);
      setItemUnits((unitsRes.data ?? []) as ItemUnitRow[]);
      setCosts((costsRes.data ?? []) as ItemCostRow[]);
    } catch (err) {
      setLoadError(toFriendlyError(err, 'Could not load item costs.'));
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const costByItemId = useMemo(() => {
    const map = new Map<string, ItemCostRow>();
    for (const c of costs) {
      map.set(c.item_id, c);
    }
    return map;
  }, [costs]);

  const unitsByItemId = useMemo(() => {
    const map = new Map<string, ItemUnitRow[]>();
    for (const u of itemUnits) {
      const list = map.get(u.item_id) ?? [];
      list.push(u);
      map.set(u.item_id, list);
    }
    return map;
  }, [itemUnits]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q),
    );
  }, [items, search]);

  const openSetCost = (item: ItemRow) => {
    if (!canEditCosts) return;
    const itemPacks = unitsByItemId.get(item.id) ?? [];
    setSelectedItem(item);
    setSelectedUnitId(itemPacks[0]?.id ?? '');
    setPurchasePrice('');
    setFormError(null);
    setActionSuccess(null);
  };

  const handleSaveCost = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !canEditCosts) return;
    setFormError(null);

    if (!selectedUnitId) {
      setFormError('Select a pack size first.');
      return;
    }

    const priceDec = parseDecimal(purchasePrice);
    if (!priceDec || priceDec.lt(0)) {
      setFormError('Enter a valid purchase price of 0 or greater.');
      return;
    }

    setSaving(true);
    try {
      const supabase = getSupabaseClient();
      const { error } = await supabase.rpc('set_item_cost', {
        p_item_id: selectedItem.id,
        p_item_unit_id: selectedUnitId,
        p_purchase_price: decimalToPayloadNumber(priceDec, 2),
      });

      if (error) {
        setFormError(toFriendlyError(error));
        return;
      }

      setActionSuccess(`Updated purchase cost for "${selectedItem.name}".`);
      setSelectedItem(null);
      await loadData();
    } catch (err) {
      setFormError(toFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  const modalPacks = selectedItem ? unitsByItemId.get(selectedItem.id) ?? [] : [];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
          Costs
        </h1>
        <p className="text-sm text-stone-500 mt-0.5">
          Latest unit and usable costs per base unit, and per kg or litre for weight and liquid items.
        </p>
      </div>

      <div className="bg-stone-100 border border-stone-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-stone-700">
        <Info className="w-4 h-4 text-stone-500 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm leading-snug">
          Price history is not available in this version.
        </p>
      </div>

      {actionSuccess && <SuccessBanner message={actionSuccess} />}

      <div className="bg-white border border-stone-200 rounded-xl p-3.5 sm:p-4">
        <div className="relative">
          <Search
            className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ingredients..."
            aria-label="Search ingredients"
            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
          />
        </div>
      </div>

      {loading ? (
        <LoadingRows rows={6} />
      ) : loadError ? (
        <ErrorBanner message={loadError} onRetry={() => void loadData()} />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No active ingredients found"
          description="Add active ingredients and pack sizes before setting purchase costs."
        />
      ) : (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50/70 text-xs font-semibold text-stone-600">
                  <th className="py-3 px-4">Ingredient</th>
                  <th className="py-3 px-4">Yield</th>
                  <th className="py-3 px-4 text-right">Unit Cost</th>
                  <th className="py-3 px-4 text-right">Usable Cost</th>
                  <th className="py-3 px-4">Effective From</th>
                  {canEditCosts && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredItems.map((item) => {
                  const cost = costByItemId.get(item.id);
                  const packs = unitsByItemId.get(item.id) ?? [];
                  const scaledUnit = cost
                    ? formatScaledUnitCost(cost.unit_cost_base, item.base_unit, currencyCode)
                    : null;
                  const scaledUsable = cost
                    ? formatScaledUnitCost(cost.usable_cost_base, item.base_unit, currencyCode)
                    : null;

                  return (
                    <tr key={item.id} className="hover:bg-stone-50/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-stone-900">{item.name}</div>
                        <div className="text-xs text-stone-500">
                          {item.category} · {item.base_unit}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-stone-700">
                        {formatPercent(item.yield_pct)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900">
                        {cost ? (
                          <div>
                            <div>
                              {formatMoney(cost.unit_cost_base, currencyCode, 4)} / {item.base_unit}
                            </div>
                            {scaledUnit && (
                              <div className="text-xs text-stone-500">{scaledUnit}</div>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-stone-900">
                        {cost ? (
                          <div>
                            <div>
                              {formatMoney(cost.usable_cost_base, currencyCode, 4)} / {item.base_unit}
                            </div>
                            {scaledUsable && (
                              <div className="text-xs text-stone-500 font-normal">
                                {scaledUsable}
                              </div>
                            )}
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        {cost
                          ? formatTimestamp(cost.effective_from, orgSettings?.timezone)
                          : 'Not set'}
                      </td>
                      {canEditCosts && (
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => openSetCost(item)}
                            disabled={packs.length === 0}
                            title={
                              packs.length === 0
                                ? 'Add a pack size in Ingredients first'
                                : undefined
                            }
                            className="min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 inline-flex items-center gap-1.5 disabled:opacity-45 whitespace-nowrap"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
                            <span>{packs.length === 0 ? 'No packs' : 'Set cost'}</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SheetModal
        open={selectedItem !== null}
        onClose={() => setSelectedItem(null)}
        title={selectedItem ? `Set cost — ${selectedItem.name}` : 'Set cost'}
        subtitle="Choose a pack size and enter the purchase price."
      >
        {selectedItem && (
          <form onSubmit={(e) => void handleSaveCost(e)} className="space-y-4">
            {formError && <ErrorBanner message={formError} />}

            {modalPacks.length === 0 ? (
              <div className="bg-stone-50 border border-stone-200 rounded-lg p-4 text-sm text-stone-600">
                This ingredient has no active pack sizes. Add a pack size in Ingredients first.
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="cost-pack-select"
                    className="block text-sm font-medium text-stone-700 mb-1.5"
                  >
                    Pack size
                  </label>
                  <select
                    id="cost-pack-select"
                    value={selectedUnitId}
                    onChange={(e) => setSelectedUnitId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                  >
                    {modalPacks.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.unit_name} ({formatQuantityWithUnit(unit.factor_to_base, selectedItem.base_unit)})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="cost-purchase-price"
                    className="block text-sm font-medium text-stone-700 mb-1.5"
                  >
                    Purchase price ({currencyCode})
                  </label>
                  <div className="relative">
                    <Coins
                      className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="cost-purchase-price"
                      type="text"
                      inputMode="decimal"
                      required
                      value={purchasePrice}
                      onChange={(e) => setPurchasePrice(e.target.value)}
                      placeholder="0.00"
                      className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="pt-2 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedItem(null)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || modalPacks.length === 0}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save cost'}
              </button>
            </div>
          </form>
        )}
      </SheetModal>
    </div>
  );
}
