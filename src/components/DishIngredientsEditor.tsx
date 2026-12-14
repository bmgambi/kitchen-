import Decimal from 'decimal.js';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAuth } from '../lib/auth';
import { toFriendlyError } from '../lib/errors';
import {
  decimalToPayloadNumber,
  entryUnitToBaseDecimal,
  formatQuantityNumber,
  formatQuantityWithUnit,
  getEntryUnitsForBase,
  type EntryUnit,
} from '../lib/format';
import {
  getLocalOrgId,
  makeUuid,
  readLocalWorkspace,
  writeLocalWorkspace,
} from '../lib/localStore';
import { getSupabaseClient } from '../lib/supabase';
import {
  ITEM_CATEGORIES,
  type BaseUnit,
  type ItemCategory,
  type ItemRow,
  type RecipeLineInput,
  type RecipeLineRow,
} from '../lib/types';
import { ErrorBanner } from './StateViews';

const QUICK_ENTRY_UNITS: readonly EntryUnit[] = ['g', 'kg', 'ml', 'L', 'pcs'];

function entryUnitToBaseUnit(unit: EntryUnit): BaseUnit {
  if (unit === 'kg' || unit === 'g') return 'g';
  if (unit === 'L' || unit === 'ml') return 'ml';
  return 'pcs';
}

interface QuickIngredientRow {
  localId: string;
  name: string;
  category: ItemCategory;
  unit: EntryUnit;
  qty: string;
}

function makeQuickRow(initialName = ''): QuickIngredientRow {
  return {
    localId: makeDraftLineId(),
    name: initialName,
    category: 'Other',
    unit: 'g',
    qty: '',
  };
}

export interface DraftIngredientLine {
  localId: string;
  item_id: string;
  quantity: string;
  entryUnit: EntryUnit;
  notes: string;
}

export function makeDraftLineId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function recipeLinesToDraftLines(
  rows: RecipeLineRow[],
  itemById: Map<string, ItemRow>,
): DraftIngredientLine[] {
  return rows.map((line) => {
    const item = itemById.get(line.item_id);
    const baseUnit: BaseUnit = item?.base_unit ?? 'g';
    return {
      localId: line.id,
      item_id: line.item_id,
      quantity: new Decimal(line.quantity_base)
        .toDecimalPlaces(3)
        .toFixed(3)
        .replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1'),
      entryUnit: baseUnit,
      notes: line.notes ?? '',
    };
  });
}

export function validateAndBuildRecipeLines(
  lines: DraftIngredientLine[],
  itemById: Map<string, ItemRow>,
): { error: string | null; payloadLines: RecipeLineInput[] } {
  const payloadLines: RecipeLineInput[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const item = itemById.get(line.item_id);
    if (!line.item_id || !item) {
      return { error: `Select an ingredient for line ${i + 1}.`, payloadLines: [] };
    }
    const baseQty = entryUnitToBaseDecimal(line.quantity, line.entryUnit, item.base_unit);
    if (!baseQty || baseQty.lte(0)) {
      return {
        error: `Enter a quantity above 0 for "${item.name}".`,
        payloadLines: [],
      };
    }
    payloadLines.push({
      line_type: 'ingredient',
      item_id: line.item_id,
      quantity_base: decimalToPayloadNumber(baseQty, 3),
      notes: line.notes.trim() || null,
    });
  }
  return { error: null, payloadLines };
}

interface DishIngredientsEditorProps {
  lines: DraftIngredientLine[];
  onChangeLines: (
    next: DraftIngredientLine[] | ((prev: DraftIngredientLine[]) => DraftIngredientLine[]),
  ) => void;
  items: ItemRow[];
  onItemCreated: (newItem: ItemRow) => void;
  editable: boolean;
  compact?: boolean;
}

export function DishIngredientsEditor({
  lines,
  onChangeLines,
  items,
  onItemCreated,
  editable,
  compact = false,
}: DishIngredientsEditorProps) {
  const { organizationId, isLocalMode, can } = useAuth();
  const canCreateItems = can('items.edit');

  const [pickerTarget, setPickerTarget] = useState<'add' | string | null>(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [selectedPickerIds, setSelectedPickerIds] = useState<string[]>([]);

  // Inline multi-row quick-create ingredient state (no nested <form> so safe inside Dish modal form)
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickRows, setQuickRows] = useState<QuickIngredientRow[]>(() => [makeQuickRow()]);
  const [quickError, setQuickError] = useState<string | null>(null);
  const [savingQuick, setSavingQuick] = useState(false);

  const itemById = useMemo(() => {
    const map = new Map<string, ItemRow>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  const activeItems = useMemo(
    () =>
      items
        .filter((i) => i.active)
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [items],
  );

  const filteredPickerItems = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return activeItems;
    return activeItems.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q),
    );
  }, [activeItems, pickerSearch]);

  const usedItemIds = useMemo(
    () => new Set(lines.map((line) => line.item_id)),
    [lines],
  );

  const updateLine = (localId: string, patch: Partial<DraftIngredientLine>) => {
    onChangeLines((prev) =>
      prev.map((line) => (line.localId === localId ? { ...line, ...patch } : line)),
    );
  };

  const removeLine = (localId: string) => {
    onChangeLines((prev) => prev.filter((line) => line.localId !== localId));
  };

  const moveLine = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= lines.length) return;
    onChangeLines((prev) => {
      const next = [...prev];
      const temp = next[index];
      next[index] = next[targetIdx];
      next[targetIdx] = temp;
      return next;
    });
  };

  const openMultiAddPicker = () => {
    setQuickAddOpen(false);
    setPickerSearch('');
    setSelectedPickerIds([]);
    setPickerTarget('add');
  };

  const togglePickerSelection = (itemId: string) => {
    setSelectedPickerIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId],
    );
  };

  const confirmMultiAdd = () => {
    if (selectedPickerIds.length === 0) return;
    onChangeLines((prev) => [
      ...prev,
      ...selectedPickerIds.map((itemId) => {
        const item = itemById.get(itemId);
        return {
          localId: makeDraftLineId(),
          item_id: itemId,
          quantity: '',
          entryUnit: item?.base_unit ?? 'g',
          notes: '',
        };
      }),
    ]);
    setSelectedPickerIds([]);
    setPickerTarget(null);
  };

  const updateQuickRow = (localId: string, patch: Partial<QuickIngredientRow>) => {
    setQuickRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row)),
    );
  };

  const addQuickRow = () => {
    setQuickError(null);
    setQuickRows((prev) => [...prev, makeQuickRow()]);
  };

  const removeQuickRow = (localId: string) => {
    setQuickRows((prev) => (prev.length <= 1 ? prev : prev.filter((r) => r.localId !== localId)));
  };

  const handleQuickCreateIngredients = async () => {
    if (!canCreateItems || savingQuick) return;
    setQuickError(null);

    const populatedRows = quickRows.filter(
      (r) => r.name.trim().length > 0 || r.qty.trim().length > 0,
    );
    if (populatedRows.length === 0) {
      setQuickError('Enter at least one ingredient name (e.g., Chicken, Tomatoes, Milk).');
      return;
    }

    for (let i = 0; i < populatedRows.length; i++) {
      if (!populatedRows[i].name.trim()) {
        setQuickError(`Enter an ingredient name for row ${i + 1}.`);
        return;
      }
    }

    // Resolve each row against existing items or prepare new items to create
    const knownByName = new Map<string, ItemRow>();
    for (const item of items) {
      knownByName.set(item.name.trim().toLowerCase(), item);
    }

    const toCreate: Array<{
      rowIndex: number;
      name: string;
      category: ItemCategory;
      base_unit: BaseUnit;
    }> = [];

    for (let i = 0; i < populatedRows.length; i++) {
      const row = populatedRows[i];
      const trimmedName = row.name.trim();
      const key = trimmedName.toLowerCase();
      const existing = knownByName.get(key);
      if (existing) {
        if (!existing.active) {
          setQuickError(`"${existing.name}" already exists as an inactive ingredient.`);
          return;
        }
      } else if (!toCreate.some((c) => c.name.toLowerCase() === key)) {
        toCreate.push({
          rowIndex: i,
          name: trimmedName,
          category: row.category,
          base_unit: entryUnitToBaseUnit(row.unit),
        });
      }
    }

    setSavingQuick(true);
    try {
      const createdItems: ItemRow[] = [];

      if (toCreate.length > 0) {
        if (isLocalMode) {
          const data = readLocalWorkspace();
          for (const spec of toCreate) {
            const newItem: ItemRow = {
              id: makeUuid(),
              organization_id: getLocalOrgId(),
              name: spec.name,
              category: spec.category,
              item_type: 'ingredient',
              base_unit: spec.base_unit,
              yield_pct: 100,
              supplier: null,
              active: true,
            };
            data.items.push(newItem);
            createdItems.push(newItem);
            knownByName.set(spec.name.toLowerCase(), newItem);
          }
          writeLocalWorkspace(data);
        } else {
          if (!organizationId) {
            setQuickError('No active business membership found.');
            return;
          }
          const supabase = getSupabaseClient();
          const { data: insertedRows, error } = await supabase
            .from('items')
            .insert(
              toCreate.map((spec) => ({
                organization_id: organizationId,
                name: spec.name,
                category: spec.category,
                item_type: 'ingredient' as const,
                base_unit: spec.base_unit,
                yield_pct: 100,
                supplier: null,
                active: true,
              })),
            )
            .select(
              'id, organization_id, name, category, item_type, base_unit, yield_pct, supplier, active',
            );

          if (error || !insertedRows) {
            setQuickError(toFriendlyError(error, 'Could not create ingredients.'));
            return;
          }
          for (const item of insertedRows as ItemRow[]) {
            createdItems.push(item);
            knownByName.set(item.name.trim().toLowerCase(), item);
          }
        }
      }

      for (const created of createdItems) {
        onItemCreated(created);
      }

      const newDraftLines: DraftIngredientLine[] = [];
      for (const row of populatedRows) {
        const matched = knownByName.get(row.name.trim().toLowerCase());
        if (!matched) continue;
        const allowedUnits = getEntryUnitsForBase(matched.base_unit);
        const resolvedEntryUnit: EntryUnit = allowedUnits.includes(row.unit)
          ? row.unit
          : matched.base_unit;
        newDraftLines.push({
          localId: makeDraftLineId(),
          item_id: matched.id,
          quantity: row.qty.trim(),
          entryUnit: resolvedEntryUnit,
          notes: '',
        });
      }

      if (newDraftLines.length > 0) {
        onChangeLines((prev) => [...prev, ...newDraftLines]);
      }

      setQuickRows([makeQuickRow()]);
      setQuickAddOpen(false);
    } catch (err) {
      setQuickError(toFriendlyError(err, 'Could not create ingredients.'));
    } finally {
      setSavingQuick(false);
    }
  };

  return (
    <div className="space-y-3">
      {lines.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/70 px-4 py-5 text-center space-y-2">
          <p className="text-sm font-medium text-stone-800">
            No ingredients added to this dish yet
          </p>
          <p className="text-xs text-stone-500">
            Add each ingredient and the exact quantity used to prepare this meal (e.g., 500 g Chicken, 50 g Tomatoes, 10 ml Oil).
          </p>
        </div>
      ) : (
        <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-100">
          {lines.map((line, index) => {
            const selectedItem = itemById.get(line.item_id);
            const baseUnit: BaseUnit = selectedItem?.base_unit ?? 'g';
            const availableUnits = getEntryUnitsForBase(baseUnit);
            const convertedBase =
              selectedItem && (line.entryUnit === 'kg' || line.entryUnit === 'L')
                ? entryUnitToBaseDecimal(line.quantity, line.entryUnit, baseUnit)
                : null;

            return (
              <div
                key={line.localId}
                className={compact ? 'p-3 space-y-2.5' : 'p-4 space-y-3'}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-stone-500">
                    Ingredient {index + 1}
                  </span>

                  {editable && (
                    <div className="flex items-center gap-1">
                      {!compact && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveLine(index, 'up')}
                            disabled={index === 0}
                            aria-label={`Move ingredient ${index + 1} up`}
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-30"
                          >
                            <ArrowUp className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveLine(index, 'down')}
                            disabled={index === lines.length - 1}
                            aria-label={`Move ingredient ${index + 1} down`}
                            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-30"
                          >
                            <ArrowDown className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => removeLine(line.localId)}
                        aria-label={`Remove ingredient ${index + 1}`}
                        className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5">
                    <span className="block text-xs font-medium text-stone-600 mb-1">
                      Ingredient
                    </span>
                    {editable ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQuickAddOpen(false);
                          setPickerSearch('');
                          setSelectedPickerIds([]);
                          setPickerTarget(line.localId);
                        }}
                        className="w-full min-h-[44px] px-3 py-2 text-left text-sm bg-white border border-stone-300 rounded-lg hover:bg-stone-50 flex items-center justify-between gap-2"
                      >
                        <span
                          className={`truncate ${
                            selectedItem ? 'text-stone-900 font-medium' : 'text-stone-400'
                          }`}
                        >
                          {selectedItem
                            ? `${selectedItem.name} (${selectedItem.base_unit})`
                            : 'Choose ingredient...'}
                        </span>
                        <Search className="w-4 h-4 text-stone-400 shrink-0" aria-hidden="true" />
                      </button>
                    ) : (
                      <div className="min-h-[44px] flex items-center text-sm font-medium text-stone-900">
                        {selectedItem?.name ?? 'Unknown ingredient'}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor={`line-qty-${line.localId}`}
                      className="block text-xs font-medium text-stone-600 mb-1"
                    >
                      Quantity used
                    </label>
                    {editable ? (
                      <div>
                        <div className="flex items-center gap-1.5">
                          <input
                            id={`line-qty-${line.localId}`}
                            type="text"
                            inputMode="decimal"
                            value={line.quantity}
                            onChange={(e) =>
                              updateLine(line.localId, { quantity: e.target.value })
                            }
                            placeholder={line.entryUnit === 'kg' ? '0.5' : '0'}
                            className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                          />
                          {availableUnits.length > 1 ? (
                            <select
                              aria-label={`Unit for ${selectedItem?.name ?? 'ingredient'}`}
                              value={line.entryUnit}
                              onChange={(e) =>
                                updateLine(line.localId, {
                                  entryUnit: e.target.value as EntryUnit,
                                })
                              }
                              className="min-h-[44px] px-2.5 py-2 text-sm font-mono font-medium bg-stone-50 border border-stone-300 rounded-lg text-stone-800 focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800 shrink-0"
                            >
                              {availableUnits.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="min-h-[44px] px-3 py-2 text-sm font-mono font-medium bg-stone-50 border border-stone-200 rounded-lg text-stone-700 inline-flex items-center shrink-0">
                              {baseUnit}
                            </span>
                          )}
                        </div>
                        {convertedBase && convertedBase.gt(0) && (
                          <p className="text-[11px] font-mono text-stone-500 mt-1">
                            = {formatQuantityNumber(convertedBase)} {baseUnit}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="min-h-[44px] flex items-center text-sm font-mono tabular-nums text-stone-900">
                        {formatQuantityWithUnit(line.quantity, baseUnit)}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`line-notes-${line.localId}`}
                      className="block text-xs font-medium text-stone-600 mb-1"
                    >
                      Note (optional)
                    </label>
                    {editable ? (
                      <input
                        id={`line-notes-${line.localId}`}
                        type="text"
                        value={line.notes}
                        onChange={(e) =>
                          updateLine(line.localId, { notes: e.target.value })
                        }
                        placeholder="e.g., diced"
                        className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                      />
                    ) : (
                      <div className="min-h-[44px] flex items-center text-sm text-stone-600">
                        {line.notes || '—'}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Action Buttons: Add Existing Ingredient(s) or Quick-Create New Ingredient */}
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openMultiAddPicker}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-stone-300 bg-white text-stone-800 text-xs sm:text-sm font-medium hover:bg-stone-50 inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>{lines.length > 0 ? 'Add more ingredients' : 'Pick ingredients'}</span>
          </button>

          {canCreateItems && (
            <button
              type="button"
              onClick={() => {
                setPickerTarget(null);
                setQuickError(null);
                setQuickAddOpen((v) => !v);
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-lg border border-emerald-700/40 bg-emerald-50/70 text-emerald-900 text-xs sm:text-sm font-medium hover:bg-emerald-50 inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New ingredient</span>
            </button>
          )}
        </div>
      )}

      {/* Inline Searchable Multi-Select Ingredient Picker */}
      {editable && pickerTarget !== null && (
        <div className="border border-stone-300 bg-stone-50 rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-stone-900">
                {pickerTarget === 'add' ? 'Select ingredients for this dish' : 'Change ingredient'}
              </h4>
              <p className="text-xs text-stone-500">
                {pickerTarget === 'add'
                  ? 'Tick one or more ingredients, then tap Add selected.'
                  : 'Tap an ingredient to replace this line.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setSelectedPickerIds([]);
                setPickerTarget(null);
              }}
              aria-label="Close ingredient picker"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/70"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="relative">
            <Search
              className="w-4 h-4 text-stone-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={pickerSearch}
              onChange={(e) => setPickerSearch(e.target.value)}
              placeholder="Search ingredients..."
              className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-white border border-stone-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
            />
          </div>

          {filteredPickerItems.length === 0 ? (
            <div className="py-5 text-center space-y-2 bg-white border border-stone-200 rounded-lg px-3">
              <p className="text-sm text-stone-600">
                {activeItems.length === 0
                  ? 'No ingredients saved yet.'
                  : `No ingredients match "${pickerSearch}".`}
              </p>
              {canCreateItems && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickRows([makeQuickRow(pickerSearch.trim())]);
                    setPickerTarget(null);
                    setQuickAddOpen(true);
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-lg bg-emerald-800 text-white text-xs font-medium hover:bg-emerald-900 inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Create {pickerSearch.trim() ? `"${pickerSearch.trim()}"` : 'new ingredients'}
                  </span>
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white border border-stone-200 rounded-lg divide-y divide-stone-100 max-h-56 overflow-y-auto">
              {filteredPickerItems.map((item) => {
                const isMulti = pickerTarget === 'add';
                const isSelected = isMulti && selectedPickerIds.includes(item.id);
                const alreadyInDish = usedItemIds.has(item.id);

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (isMulti) {
                        togglePickerSelection(item.id);
                      } else if (pickerTarget) {
                        updateLine(pickerTarget, {
                          item_id: item.id,
                          entryUnit: item.base_unit,
                        });
                        setPickerTarget(null);
                      }
                    }}
                    className={`w-full min-h-[44px] px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-emerald-50/80 hover:bg-emerald-50' : 'hover:bg-stone-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {isMulti && (
                        <span
                          className={`w-5 h-5 rounded border inline-flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-emerald-800 border-emerald-800 text-white'
                              : 'bg-white border-stone-300'
                          }`}
                          aria-hidden="true"
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </span>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-stone-900 truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-stone-500">
                          {item.category}
                          {alreadyInDish ? ' · Already added' : ''}
                        </div>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-medium text-stone-600 shrink-0">
                      {item.base_unit}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {pickerTarget === 'add' && (
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedPickerIds([]);
                  setPickerTarget(null);
                }}
                className="min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={selectedPickerIds.length === 0}
                onClick={confirmMultiAdd}
                className="min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {selectedPickerIds.length === 0
                  ? 'Select ingredients'
                  : `Add ${selectedPickerIds.length} ${selectedPickerIds.length === 1 ? 'ingredient' : 'ingredients'}`}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Inline Multi-Row Quick-Create Ingredient Panel */}
      {editable && quickAddOpen && canCreateItems && (
        <div className="border border-emerald-800/30 bg-emerald-50/40 rounded-xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-stone-900">
                Create &amp; add ingredients
              </h4>
              <p className="text-xs text-stone-500">
                Add one or more separate ingredients with category, unit, and quantity for this dish.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setQuickAddOpen(false)}
              aria-label="Close new ingredients form"
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-stone-500 hover:bg-stone-200/70"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {quickError && <ErrorBanner message={quickError} />}

          <div className="space-y-2.5">
            {quickRows.map((row, rowIdx) => (
              <div
                key={row.localId}
                className="bg-white border border-stone-200 rounded-lg p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono font-medium text-stone-500">
                    New ingredient {rowIdx + 1}
                  </span>
                  {quickRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeQuickRow(row.localId)}
                      aria-label={`Remove new ingredient row ${rowIdx + 1}`}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-stone-400 hover:text-red-700 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-5">
                    <label
                      htmlFor={`quick-ing-name-${row.localId}`}
                      className="block text-xs font-medium text-stone-700 mb-1"
                    >
                      Ingredient name
                    </label>
                    <input
                      id={`quick-ing-name-${row.localId}`}
                      type="text"
                      value={row.name}
                      onChange={(e) =>
                        updateQuickRow(row.localId, { name: e.target.value })
                      }
                      placeholder="e.g., Chicken, Tomatoes, Oil"
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor={`quick-ing-cat-${row.localId}`}
                      className="block text-xs font-medium text-stone-700 mb-1"
                    >
                      Category
                    </label>
                    <select
                      id={`quick-ing-cat-${row.localId}`}
                      value={row.category}
                      onChange={(e) =>
                        updateQuickRow(row.localId, {
                          category: e.target.value as ItemCategory,
                        })
                      }
                      className="w-full min-h-[44px] px-2.5 py-2 text-sm bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                    >
                      {ITEM_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`quick-ing-unit-${row.localId}`}
                      className="block text-xs font-medium text-stone-700 mb-1"
                    >
                      Unit
                    </label>
                    <select
                      id={`quick-ing-unit-${row.localId}`}
                      value={row.unit}
                      onChange={(e) =>
                        updateQuickRow(row.localId, {
                          unit: e.target.value as EntryUnit,
                        })
                      }
                      className="w-full min-h-[44px] px-2.5 py-2 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                    >
                      {QUICK_ENTRY_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor={`quick-ing-qty-${row.localId}`}
                      className="block text-xs font-medium text-stone-700 mb-1"
                    >
                      Qty ({row.unit})
                    </label>
                    <input
                      id={`quick-ing-qty-${row.localId}`}
                      type="text"
                      inputMode="decimal"
                      value={row.qty}
                      onChange={(e) =>
                        updateQuickRow(row.localId, { qty: e.target.value })
                      }
                      placeholder={row.unit === 'kg' ? '0.5' : '0'}
                      className="w-full min-h-[44px] px-3 py-2 text-sm font-mono bg-white border border-stone-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-800/20 focus:border-emerald-800"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={addQuickRow}
              className="min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-stone-300 bg-white text-stone-800 hover:bg-stone-50 inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add another ingredient</span>
            </button>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickAddOpen(false)}
                className="min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingQuick}
                onClick={() => void handleQuickCreateIngredients()}
                className="min-h-[40px] px-4 py-1.5 text-xs font-semibold rounded-lg bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
              >
                {savingQuick
                  ? 'Adding...'
                  : quickRows.length > 1
                    ? `Add ${quickRows.length} ingredients to dish`
                    : 'Create & add to dish'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
