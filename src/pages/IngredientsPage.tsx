import Decimal from 'decimal.js';
import { Edit3, Plus, Power, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { SheetModal } from '../components/SheetModal';
import { EmptyState, ErrorBanner, LoadingRows, SuccessBanner } from '../components/StateViews';
import { useAuth } from '../lib/auth';
import { toFriendlyError } from '../lib/errors';
import {
  decimalToPayloadNumber,
  formatPercent,
  formatQuantityNumber,
  formatQuantityWithUnit,
  parseDecimal,
} from '../lib/format';
import {
  getLocalOrgId,
  isIngredientUsedInLatestRecipes,
  makeUuid,
  readLocalWorkspace,
  writeLocalWorkspace,
} from '../lib/localStore';
import { getSupabaseClient } from '../lib/supabase';
import {
  BASE_UNITS,
  ITEM_CATEGORIES,
  type BaseUnit,
  type ItemCategory,
  type ItemRow,
  type ItemUnitRow,
} from '../lib/types';

interface ItemFormState {
  name: string;
  category: ItemCategory;
  base_unit: BaseUnit;
  yield_pct: string;
  supplier: string;
}

interface PackFormState {
  unit_name: string;
  factor_to_base: string;
  helper_value: string;
}

const DEFAULT_ITEM_FORM: ItemFormState = {
  name: '',
  category: 'Vegetables',
  base_unit: 'g',
  yield_pct: '100',
  supplier: '',
};

const DEFAULT_PACK_FORM: PackFormState = {
  unit_name: '',
  factor_to_base: '',
  helper_value: '',
};

export function IngredientsPage() {
  const { organizationId, isLocalMode, can } = useAuth();
  const canEdit = can('items.edit');

  const [items, setItems] = useState<ItemRow[]>([]);
  const [itemUnits, setItemUnits] = useState<ItemUnitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [showInactive, setShowInactive] = useState(false);

  // Ingredient create/edit modal (also contains pack sizes section when editing)
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemRow | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState>(DEFAULT_ITEM_FORM);
  const [itemFormError, setItemFormError] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  // Pack sizes inside the ingredient modal
  const [packForm, setPackForm] = useState<PackFormState>(DEFAULT_PACK_FORM);
  const [packFormError, setPackFormError] = useState<string | null>(null);
  const [packFormSuccess, setPackFormSuccess] = useState<string | null>(null);
  const [savingPack, setSavingPack] = useState(false);

  // Deactivate / reactivate confirmation
  const [confirmToggleItem, setConfirmToggleItem] = useState<ItemRow | null>(null);
  const [togglingActive, setTogglingActive] = useState(false);

  const loadData = useCallback(async () => {
    if (isLocalMode) {
      const data = readLocalWorkspace();
      const sortedItems = [...data.items].sort((a, b) => a.name.localeCompare(b.name));
      const sortedUnits = [...data.itemUnits].sort((a, b) =>
        a.unit_name.localeCompare(b.unit_name),
      );
      setItems(sortedItems);
      setItemUnits(sortedUnits);
      setEditingItem((prev) =>
        prev ? sortedItems.find((i) => i.id === prev.id) ?? prev : null,
      );
      setLoading(false);
      setLoadError(null);
      return;
    }

    if (!organizationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);

    try {
      const supabase = getSupabaseClient();
      const [itemsRes, unitsRes] = await Promise.all([
        supabase
          .from('items')
          .select('id, organization_id, name, category, item_type, base_unit, yield_pct, supplier, active')
          .eq('organization_id', organizationId)
          .order('name', { ascending: true }),
        supabase
          .from('item_units')
          .select('id, organization_id, item_id, unit_name, factor_to_base, active')
          .eq('organization_id', organizationId)
          .order('unit_name', { ascending: true }),
      ]);

      if (itemsRes.error) {
        setLoadError(toFriendlyError(itemsRes.error, 'Could not load ingredients.'));
        return;
      }
      if (unitsRes.error) {
        setLoadError(toFriendlyError(unitsRes.error, 'Could not load pack sizes.'));
        return;
      }

      const loadedItems = (itemsRes.data ?? []) as ItemRow[];
      setItems(loadedItems);
      setItemUnits((unitsRes.data ?? []) as ItemUnitRow[]);

      setEditingItem((prev) =>
        prev ? loadedItems.find((i) => i.id === prev.id) ?? prev : null,
      );
    } catch (err) {
      setLoadError(toFriendlyError(err, 'Could not load ingredients.'));
    } finally {
      setLoading(false);
    }
  }, [isLocalMode, organizationId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unitsByItemId = useMemo(() => {
    const map = new Map<string, ItemUnitRow[]>();
    for (const unit of itemUnits) {
      const list = map.get(unit.item_id) ?? [];
      list.push(unit);
      map.set(unit.item_id, list);
    }
    return map;
  }, [itemUnits]);

  const groupedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = items.filter((item) => {
      if (!showInactive && !item.active) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (q) {
        const matchName = item.name.toLowerCase().includes(q);
        const matchSupplier = (item.supplier ?? '').toLowerCase().includes(q);
        const matchCategory = item.category.toLowerCase().includes(q);
        if (!matchName && !matchSupplier && !matchCategory) return false;
      }
      return true;
    });

    const groups: Array<{ category: ItemCategory; rows: ItemRow[] }> = [];
    for (const category of ITEM_CATEGORIES) {
      const rows = filtered
        .filter((i) => i.category === category)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      if (rows.length > 0) {
        groups.push({ category, rows });
      }
    }
    return groups;
  }, [items, search, categoryFilter, showInactive]);

  const openCreateItem = () => {
    setActionError(null);
    setActionSuccess(null);
    setEditingItem(null);
    setItemForm(DEFAULT_ITEM_FORM);
    setItemFormError(null);
    setPackForm(DEFAULT_PACK_FORM);
    setPackFormError(null);
    setPackFormSuccess(null);
    setItemModalOpen(true);
  };

  const openEditItem = (item: ItemRow) => {
    setActionError(null);
    setActionSuccess(null);
    setEditingItem(item);
    setItemForm({
      name: item.name,
      category: item.category,
      base_unit: item.base_unit,
      yield_pct: new Decimal(item.yield_pct).toDecimalPlaces(2).toString(),
      supplier: item.supplier ?? '',
    });
    setItemFormError(null);
    setPackForm(DEFAULT_PACK_FORM);
    setPackFormError(null);
    setPackFormSuccess(null);
    setItemModalOpen(true);
  };

  const editingItemPacks = editingItem ? unitsByItemId.get(editingItem.id) ?? [] : [];
  const baseUnitLocked = editingItem !== null && editingItemPacks.length > 0;

  const handleSaveItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setItemFormError(null);

    const trimmedName = itemForm.name.trim();
    if (!trimmedName) {
      setItemFormError('Ingredient name is required.');
      return;
    }

    // Case-insensitive unique name check
    const duplicate = items.find(
      (i) =>
        i.id !== editingItem?.id &&
        i.name.trim().toLowerCase() === trimmedName.toLowerCase(),
    );
    if (duplicate) {
      setItemFormError('An ingredient with this name already exists.');
      return;
    }

    const yieldDec = parseDecimal(itemForm.yield_pct);
    if (!yieldDec || yieldDec.lt(1) || yieldDec.gt(100)) {
      setItemFormError(
        'One of the values is not allowed. Check quantities (must be above 0) and yield (1–100).',
      );
      return;
    }

    setSavingItem(true);
    try {
      const effectiveOrgId = organizationId ?? getLocalOrgId();
      const payload = {
        organization_id: effectiveOrgId,
        name: trimmedName,
        category: itemForm.category,
        item_type: 'ingredient' as const,
        base_unit: baseUnitLocked && editingItem ? editingItem.base_unit : itemForm.base_unit,
        yield_pct: decimalToPayloadNumber(yieldDec, 2),
        supplier: itemForm.supplier.trim() || null,
      };

      if (isLocalMode) {
        const data = readLocalWorkspace();
        if (editingItem) {
          data.items = data.items.map((it) =>
            it.id === editingItem.id ? { ...it, ...payload } : it,
          );
          writeLocalWorkspace(data);
          setActionSuccess(`Updated "${trimmedName}".`);
          setItemModalOpen(false);
          await loadData();
        } else {
          const createdItem: ItemRow = {
            id: makeUuid(),
            ...payload,
            active: true,
          };
          data.items.push(createdItem);
          writeLocalWorkspace(data);
          setActionSuccess(`Added "${trimmedName}". You can add purchase pack sizes below.`);
          setEditingItem(createdItem);
          setPackForm(DEFAULT_PACK_FORM);
          setPackFormError(null);
          setPackFormSuccess(null);
          await loadData();
        }
        return;
      }

      if (!organizationId) {
        setItemFormError('No active business membership found.');
        return;
      }

      const supabase = getSupabaseClient();

      if (editingItem) {
        const { error } = await supabase
          .from('items')
          .update(payload)
          .eq('id', editingItem.id)
          .eq('organization_id', organizationId);

        if (error) {
          setItemFormError(toFriendlyError(error));
          return;
        }
        setActionSuccess(`Updated "${trimmedName}".`);
        setItemModalOpen(false);
        await loadData();
      } else {
        const { data: inserted, error } = await supabase
          .from('items')
          .insert({
            ...payload,
            active: true,
          })
          .select('id, organization_id, name, category, item_type, base_unit, yield_pct, supplier, active')
          .single();

        if (error || !inserted) {
          setItemFormError(toFriendlyError(error));
          return;
        }
        const createdItem = inserted as ItemRow;
        setActionSuccess(`Added "${trimmedName}". You can add purchase pack sizes below.`);
        setEditingItem(createdItem);
        setPackForm(DEFAULT_PACK_FORM);
        setPackFormError(null);
        setPackFormSuccess(null);
        await loadData();
      }
    } catch (err) {
      setItemFormError(toFriendlyError(err));
    } finally {
      setSavingItem(false);
    }
  };

  const handleConfirmToggleActive = async () => {
    if (!canEdit || !confirmToggleItem) return;
    setActionError(null);
    setActionSuccess(null);
    setTogglingActive(true);

    try {
      const nextActive = !confirmToggleItem.active;

      if (isLocalMode) {
        const data = readLocalWorkspace();
        if (!nextActive && isIngredientUsedInLatestRecipes(data, confirmToggleItem.id)) {
          setActionError(
            "This ingredient is used in a recipe, so it can't be switched off. Remove it from those recipes first.",
          );
          setConfirmToggleItem(null);
          return;
        }
        data.items = data.items.map((it) =>
          it.id === confirmToggleItem.id ? { ...it, active: nextActive } : it,
        );
        writeLocalWorkspace(data);
        setActionSuccess(
          nextActive
            ? `Reactivated "${confirmToggleItem.name}".`
            : `Deactivated "${confirmToggleItem.name}".`,
        );
        setConfirmToggleItem(null);
        await loadData();
        return;
      }

      if (!organizationId) return;

      const supabase = getSupabaseClient();
      const { error } = await supabase
        .from('items')
        .update({ active: nextActive })
        .eq('id', confirmToggleItem.id)
        .eq('organization_id', organizationId);

      if (error) {
        setActionError(toFriendlyError(error));
        setConfirmToggleItem(null);
        return;
      }

      setActionSuccess(
        nextActive
          ? `Reactivated "${confirmToggleItem.name}".`
          : `Deactivated "${confirmToggleItem.name}".`,
      );
      setConfirmToggleItem(null);
      await loadData();
    } catch (err) {
      setActionError(toFriendlyError(err));
      setConfirmToggleItem(null);
    } finally {
      setTogglingActive(false);
    }
  };

  const handleHelperUnitChange = (val: string) => {
    setPackForm((prev) => {
      const dec = parseDecimal(val);
      if (!dec || dec.lte(0)) {
        return { ...prev, helper_value: val };
      }
      const converted = dec.times(1000);
      return {
        ...prev,
        helper_value: val,
        factor_to_base: formatQuantityNumber(converted),
      };
    });
  };

  const handleAddPack = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingItem || !canEdit) return;
    setPackFormError(null);
    setPackFormSuccess(null);

    const unitName = packForm.unit_name.trim();
    if (!unitName) {
      setPackFormError('Pack name is required (e.g., "50 kg sack").');
      return;
    }

    const factorDec = parseDecimal(packForm.factor_to_base);
    if (!factorDec || factorDec.lte(0)) {
      setPackFormError(
        `Enter how many ${editingItem.base_unit} are in one pack (must be above 0).`,
      );
      return;
    }

    setSavingPack(true);
    try {
      if (isLocalMode) {
        const data = readLocalWorkspace();
        const duplicate = data.itemUnits.some(
          (u) =>
            u.item_id === editingItem.id &&
            u.unit_name.trim().toLowerCase() === unitName.toLowerCase(),
        );
        if (duplicate) {
          setPackFormError('This ingredient already has a pack size with that name.');
          return;
        }
        data.itemUnits.push({
          id: makeUuid(),
          organization_id: getLocalOrgId(),
          item_id: editingItem.id,
          unit_name: unitName,
          factor_to_base: decimalToPayloadNumber(factorDec, 3),
          active: true,
        });
        writeLocalWorkspace(data);
        setPackForm(DEFAULT_PACK_FORM);
        setPackFormSuccess(`Added pack size "${unitName}".`);
        await loadData();
        return;
      }

      if (!organizationId) return;

      const supabase = getSupabaseClient();
      const { error } = await supabase.from('item_units').insert({
        organization_id: organizationId,
        item_id: editingItem.id,
        unit_name: unitName,
        factor_to_base: decimalToPayloadNumber(factorDec, 3),
        active: true,
      });

      if (error) {
        setPackFormError(toFriendlyError(error));
        return;
      }

      setPackForm(DEFAULT_PACK_FORM);
      setPackFormSuccess(`Added pack size "${unitName}".`);
      await loadData();
    } catch (err) {
      setPackFormError(toFriendlyError(err));
    } finally {
      setSavingPack(false);
    }
  };

  const handleTogglePackActive = async (unit: ItemUnitRow) => {
    if (!canEdit) return;
    setPackFormError(null);
    setPackFormSuccess(null);

    try {
      if (isLocalMode) {
        const data = readLocalWorkspace();
        data.itemUnits = data.itemUnits.map((u) =>
          u.id === unit.id ? { ...u, active: !unit.active } : u,
        );
        writeLocalWorkspace(data);
        await loadData();
        return;
      }

      if (!organizationId) return;

      const supabase = getSupabaseClient();
      const { error } = await supabase
        .from('item_units')
        .update({ active: !unit.active })
        .eq('id', unit.id)
        .eq('organization_id', organizationId);

      if (error) {
        setPackFormError(toFriendlyError(error));
        return;
      }
      await loadData();
    } catch (err) {
      setPackFormError(toFriendlyError(err));
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Ingredients
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Master ingredient list, base units, usable yields, and purchase pack sizes.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openCreateItem}
            className="min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-800 text-white text-sm font-medium hover:bg-emerald-900 active:scale-[0.99] inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>+ Add ingredient</span>
          </button>
        )}
      </div>

      {actionError && <ErrorBanner message={actionError} />}
      {actionSuccess && <SuccessBanner message={actionSuccess} />}

      {/* Search, Show Inactive Toggle, and Category Filter Chips */}
      <div className="bg-white border border-stone-200 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ingredients or suppliers..."
              aria-label="Search ingredients or suppliers"
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-stone-50 border border-stone-200 rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
            />
          </div>

          <label className="min-h-[44px] px-3 py-2 rounded-lg border border-stone-200 bg-stone-50 inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(e) => setShowInactive(e.target.checked)}
              className="w-4 h-4 rounded border-stone-300 text-emerald-800 focus:ring-emerald-800"
            />
            <span className="text-sm font-medium text-stone-700 whitespace-nowrap">
              Show inactive
            </span>
          </label>
        </div>

        {/* Category Filter Chips */}
        <div
          role="group"
          aria-label="Category filter"
          className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-0.5 px-0.5"
        >
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
              categoryFilter === 'all'
                ? 'bg-emerald-800 text-white border-emerald-800'
                : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
            }`}
          >
            All
          </button>
          {ITEM_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 border transition-colors ${
                categoryFilter === cat
                  ? 'bg-emerald-800 text-white border-emerald-800'
                  : 'bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Grouped Ingredients List */}
      {loading ? (
        <LoadingRows rows={6} />
      ) : loadError ? (
        <ErrorBanner message={loadError} onRetry={() => void loadData()} />
      ) : groupedItems.length === 0 ? (
        <EmptyState
          title={items.length === 0 ? 'No ingredients yet' : 'No matching ingredients'}
          description={
            items.length === 0
              ? 'Record your kitchen ingredients first with their base units (g, ml, or pcs), yields, and purchase packs.'
              : 'Try adjusting your search, category filter, or "Show inactive" toggle.'
          }
          action={
            items.length === 0 && canEdit ? (
              <button
                type="button"
                onClick={openCreateItem}
                className="min-h-[44px] px-4 py-2.5 rounded-lg bg-emerald-800 text-white text-sm font-medium hover:bg-emerald-900 inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>+ Add ingredient</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {groupedItems.map(({ category, rows }) => (
            <section key={category} className="space-y-2.5">
              <div className="flex items-baseline justify-between px-1">
                <h2 className="text-sm font-semibold text-stone-800">{category}</h2>
                <span className="text-xs font-mono text-stone-500">{rows.length}</span>
              </div>

              <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100">
                {rows.map((item) => {
                  const packs = (unitsByItemId.get(item.id) ?? []).filter((u) => u.active);
                  return (
                    <div
                      key={item.id}
                      className={`p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                        item.active ? '' : 'bg-stone-50/70'
                      }`}
                    >
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-semibold text-stone-900">
                            {item.name}
                          </h3>
                          {!item.active && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-stone-200/80 text-stone-600">
                              Inactive
                            </span>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm text-stone-600">
                          Base unit{' '}
                          <span className="font-mono font-medium text-stone-900">
                            {item.base_unit}
                          </span>
                          {' · '}Yield{' '}
                          <span className="font-mono tabular-nums text-stone-900">
                            {formatPercent(item.yield_pct)}
                          </span>
                          {item.supplier ? ` · ${item.supplier}` : ''}
                        </p>

                        {packs.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-0.5">
                            {packs.map((pack) => (
                              <span
                                key={pack.id}
                                className="inline-flex items-center px-2 py-0.5 rounded-md text-xs bg-stone-100 text-stone-700 border border-stone-200 font-mono"
                              >
                                {pack.unit_name} ({formatQuantityWithUnit(pack.factor_to_base, item.base_unit)})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => openEditItem(item)}
                            className="min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
                            <span>Edit / Packs</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmToggleItem(item)}
                            className="min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Power className="w-3.5 h-3.5 text-stone-500" aria-hidden="true" />
                            <span>{item.active ? 'Deactivate' : 'Reactivate'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Add / Edit Ingredient Modal (with Pack Sizes section inside) */}
      <SheetModal
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? `Edit ${editingItem.name}` : 'Add ingredient'}
        subtitle="Record the ingredient details and its purchase pack sizes."
        maxWidthClass="sm:max-w-xl"
      >
        <div className="space-y-6">
          <form onSubmit={(e) => void handleSaveItem(e)} className="space-y-4">
            {itemFormError && <ErrorBanner message={itemFormError} />}

            <div>
              <label htmlFor="item-name" className="block text-sm font-medium text-stone-700 mb-1.5">
                Name
              </label>
              <input
                id="item-name"
                type="text"
                required
                value={itemForm.name}
                onChange={(e) => setItemForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g., Roma Tomatoes"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
              />
            </div>

            <div>
              <label htmlFor="item-category" className="block text-sm font-medium text-stone-700 mb-1.5">
                Category
              </label>
              <select
                id="item-category"
                value={itemForm.category}
                onChange={(e) =>
                  setItemForm((f) => ({ ...f, category: e.target.value as ItemCategory }))
                }
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-sm font-medium text-stone-700 mb-1.5">
                Base unit
              </span>
              <div
                role="group"
                aria-label="Base unit"
                className="grid grid-cols-3 gap-2 p-1 bg-stone-100 rounded-lg border border-stone-200"
              >
                {BASE_UNITS.map((unit) => {
                  const selected = itemForm.base_unit === unit;
                  return (
                    <button
                      key={unit}
                      type="button"
                      disabled={baseUnitLocked}
                      onClick={() => setItemForm((f) => ({ ...f, base_unit: unit }))}
                      className={`min-h-[44px] rounded-md text-sm font-mono font-medium transition-colors ${
                        selected
                          ? 'bg-white text-emerald-900 shadow-xs border border-stone-200'
                          : 'text-stone-600 hover:text-stone-900'
                      } disabled:opacity-60 disabled:cursor-not-allowed`}
                    >
                      {unit}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-stone-500 mt-1.5">
                {baseUnitLocked
                  ? "The unit can't be changed after pack sizes exist."
                  : 'g for weight, ml for liquids, pcs for counted items'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="item-yield" className="block text-sm font-medium text-stone-700 mb-1.5">
                  Yield %
                </label>
                <input
                  id="item-yield"
                  type="text"
                  inputMode="decimal"
                  required
                  value={itemForm.yield_pct}
                  onChange={(e) => setItemForm((f) => ({ ...f, yield_pct: e.target.value }))}
                  placeholder="100"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                />
                <p className="text-xs text-stone-500 mt-1">
                  Usable portion after peeling/trimming, e.g. 80 for meat with 20% trim
                </p>
              </div>

              <div>
                <label htmlFor="item-supplier" className="block text-sm font-medium text-stone-700 mb-1.5">
                  Supplier (optional)
                </label>
                <input
                  id="item-supplier"
                  type="text"
                  value={itemForm.supplier}
                  onChange={(e) => setItemForm((f) => ({ ...f, supplier: e.target.value }))}
                  placeholder="e.g., Fresh Valley Produce"
                  className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                />
              </div>
            </div>

            <div className="pt-1 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setItemModalOpen(false)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={savingItem}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-60"
              >
                {savingItem
                  ? 'Saving...'
                  : editingItem
                    ? 'Save Ingredient'
                    : 'Save & Continue'}
              </button>
            </div>
          </form>

          {/* Pack Sizes Section Inside Ingredient Form */}
          <div className="pt-5 border-t border-stone-200 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-stone-900">
                Pack sizes
              </h3>
              <p className="text-xs text-stone-500 mt-0.5">
                {editingItem
                  ? `Record purchase packs and how many ${editingItem.base_unit} are in one pack.`
                  : 'Save the ingredient first to add purchase pack sizes.'}
              </p>
            </div>

            {editingItem && (
              <>
                {packFormError && <ErrorBanner message={packFormError} />}
                {packFormSuccess && <SuccessBanner message={packFormSuccess} />}

                {editingItemPacks.length > 0 && (
                  <div className="border border-stone-200 rounded-lg divide-y divide-stone-100">
                    {editingItemPacks.map((unit) => (
                      <div
                        key={unit.id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className="text-sm font-medium text-stone-900">
                            {unit.unit_name}
                          </span>
                          <span className="text-xs font-mono text-stone-600 ml-2">
                            = {formatQuantityWithUnit(unit.factor_to_base, editingItem.base_unit)}
                          </span>
                          {!unit.active && (
                            <span className="ml-2 text-xs text-stone-500">(Inactive)</span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleTogglePackActive(unit)}
                          className="min-h-[44px] px-3 py-1.5 text-xs font-medium rounded-lg text-stone-600 hover:bg-stone-100 shrink-0"
                        >
                          {unit.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => void handleAddPack(e)}
                  className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="pack-unit-name"
                        className="block text-xs font-medium text-stone-700 mb-1"
                      >
                        Pack name
                      </label>
                      <input
                        id="pack-unit-name"
                        type="text"
                        required
                        value={packForm.unit_name}
                        onChange={(e) =>
                          setPackForm((f) => ({ ...f, unit_name: e.target.value }))
                        }
                        placeholder='e.g. "50 kg sack", "Tray of 30"'
                        className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="pack-factor"
                        className="block text-xs font-medium text-stone-700 mb-1"
                      >
                        How many {editingItem.base_unit} in one pack?
                      </label>
                      <input
                        id="pack-factor"
                        type="text"
                        inputMode="decimal"
                        required
                        value={packForm.factor_to_base}
                        onChange={(e) =>
                          setPackForm((f) => ({
                            ...f,
                            factor_to_base: e.target.value,
                            helper_value: '',
                          }))
                        }
                        placeholder={editingItem.base_unit === 'g' ? '50000' : '1000'}
                        className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                      />
                    </div>
                  </div>

                  {(editingItem.base_unit === 'g' || editingItem.base_unit === 'ml') && (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-0.5">
                      <label
                        htmlFor="pack-helper-convert"
                        className="text-xs text-stone-600 shrink-0"
                      >
                        Quick convert from {editingItem.base_unit === 'g' ? 'kg' : 'litres'} (×1000):
                      </label>
                      <input
                        id="pack-helper-convert"
                        type="text"
                        inputMode="decimal"
                        value={packForm.helper_value}
                        onChange={(e) => handleHelperUnitChange(e.target.value)}
                        placeholder={editingItem.base_unit === 'g' ? 'e.g. 50 kg' : 'e.g. 20 L'}
                        className="w-full sm:w-36 min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                      />
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingPack}
                      className="min-h-[44px] px-4 py-2 text-xs font-semibold rounded-lg bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-60"
                    >
                      {savingPack ? 'Adding...' : 'Add pack size'}
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      </SheetModal>

      {/* Deactivate / Reactivate Confirm Modal */}
      <SheetModal
        open={confirmToggleItem !== null}
        onClose={() => setConfirmToggleItem(null)}
        title={
          confirmToggleItem?.active ? 'Deactivate ingredient?' : 'Reactivate ingredient?'
        }
      >
        {confirmToggleItem && (
          <div className="space-y-4">
            <p className="text-sm text-stone-700 leading-relaxed">
              {confirmToggleItem.active
                ? `Switch off "${confirmToggleItem.name}"? It will be hidden from active ingredient pickers unless "Show inactive" is enabled.`
                : `Make "${confirmToggleItem.name}" active again so it appears in recipes and count sheets?`}
            </p>
            <div className="flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmToggleItem(null)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={togglingActive}
                onClick={() => void handleConfirmToggleActive()}
                className="min-h-[44px] px-5 py-2 text-sm font-semibold rounded-lg bg-stone-900 text-white hover:bg-stone-800 disabled:opacity-60"
              >
                {togglingActive
                  ? 'Updating...'
                  : confirmToggleItem.active
                    ? 'Deactivate'
                    : 'Reactivate'}
              </button>
            </div>
          </div>
        )}
      </SheetModal>
    </div>
  );
}
