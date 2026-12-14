import { Download, Eye, FileSpreadsheet, Printer } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ErrorBanner, LoadingRows, SuccessBanner } from '../components/StateViews';
import { useAuth } from '../lib/auth';
import { toFriendlyError } from '../lib/errors';
import { formatPercent, formatQuantityNumber } from '../lib/format';
import { readLocalWorkspace } from '../lib/localStore';
import { getSupabaseClient } from '../lib/supabase';
import type {
  ExportFormat,
  ExportType,
  ItemRow,
  ItemUnitRow,
  MenuCategoryRow,
  MenuItemViewRow,
  RecipeLineRow,
  RecipeRow,
  RecipeVersionRow,
} from '../lib/types';
import { BlankCountSheetPrint } from '../print/BlankCountSheetPrint';
import { KitchenMenuIndexPrint } from '../print/KitchenMenuIndexPrint';

type ActivePrintView = 'none' | 'kitchen_menu_index_pdf' | 'blank_count_sheet_pdf';

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function ExportsPage() {
  const { organizationId, isLocalMode, orgSettings } = useAuth();

  const [items, setItems] = useState<ItemRow[]>([]);
  const [itemUnits, setItemUnits] = useState<ItemUnitRow[]>([]);
  const [categories, setCategories] = useState<MenuCategoryRow[]>([]);
  const [dishes, setDishes] = useState<MenuItemViewRow[]>([]);
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [linesByRecipeId, setLinesByRecipeId] = useState<Map<string, RecipeLineRow[]>>(
    () => new Map(),
  );

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState<ExportType | null>(null);

  // Kitchen Menu Index options
  const [showSellingPrices, setShowSellingPrices] = useState(false);
  const [includeDishesWithoutRecipes, setIncludeDishesWithoutRecipes] = useState(true);

  // Active logged print document preview
  const [activePrintView, setActivePrintView] = useState<ActivePrintView>('none');
  const [generatedAtIso, setGeneratedAtIso] = useState<string>(() => new Date().toISOString());

  const businessName = orgSettings?.business_name ?? 'StockLedger Kitchen';
  const currencyCode = orgSettings?.currency_code ?? 'USD';

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--print-business-name',
      `"${businessName.replace(/"/g, '\\"')}"`,
    );
  }, [businessName]);

  const loadData = useCallback(async () => {
    if (isLocalMode) {
      const data = readLocalWorkspace();
      setItems([...data.items].sort((a, b) => a.name.localeCompare(b.name)));
      setItemUnits(data.itemUnits);
      setCategories(data.menuCategories);
      setDishes(data.menuItems);
      setRecipes(data.recipes);

      const lineMap = new Map<string, RecipeLineRow[]>();
      const latestVerByRecipe = new Map<string, RecipeVersionRow>();
      for (const ver of data.recipeVersions) {
        const existing = latestVerByRecipe.get(ver.recipe_id);
        if (!existing || ver.version_no > existing.version_no) {
          latestVerByRecipe.set(ver.recipe_id, ver);
        }
      }
      for (const rec of data.recipes) {
        const latestVer = latestVerByRecipe.get(rec.id);
        if (!latestVer) continue;
        const lines = data.recipeLines
          .filter((l) => l.recipe_version_id === latestVer.id)
          .sort((a, b) => a.line_no - b.line_no);
        lineMap.set(rec.id, lines);
      }
      setLinesByRecipeId(lineMap);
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
      const [itemsRes, unitsRes, catRes, dishRes, recRes] = await Promise.all([
        supabase
          .from('items')
          .select('id, organization_id, name, category, item_type, base_unit, yield_pct, supplier, active')
          .eq('organization_id', organizationId)
          .order('name', { ascending: true }),
        supabase
          .from('item_units')
          .select('id, organization_id, item_id, unit_name, factor_to_base, active')
          .eq('organization_id', organizationId),
        supabase
          .from('menu_categories')
          .select('id, organization_id, name, sort_order, active')
          .eq('organization_id', organizationId),
        supabase
          .from('v_menu_items')
          .select(
            'id, organization_id, category_id, name, portion_label, pos_code, is_ad_hoc, allergens, notes, active, current_price',
          )
          .eq('organization_id', organizationId),
        supabase
          .from('recipes')
          .select('id, organization_id, kind, menu_item_id, name')
          .eq('organization_id', organizationId)
          .eq('kind', 'dish'),
      ]);

      if (itemsRes.error || unitsRes.error || catRes.error || dishRes.error || recRes.error) {
        setLoadError(
          toFriendlyError(
            itemsRes.error || unitsRes.error || catRes.error || dishRes.error || recRes.error,
            'Could not load kitchen records for export.',
          ),
        );
        return;
      }

      const loadedItems = (itemsRes.data ?? []) as ItemRow[];
      const loadedUnits = (unitsRes.data ?? []) as ItemUnitRow[];
      const loadedCats = (catRes.data ?? []) as MenuCategoryRow[];
      const loadedDishes = (dishRes.data ?? []) as MenuItemViewRow[];
      const loadedRecipes = (recRes.data ?? []) as RecipeRow[];

      setItems(loadedItems);
      setItemUnits(loadedUnits);
      setCategories(loadedCats);
      setDishes(loadedDishes);
      setRecipes(loadedRecipes);

      const lineMap = new Map<string, RecipeLineRow[]>();
      if (loadedRecipes.length > 0) {
        const recipeIds = loadedRecipes.map((r) => r.id);
        const verRes = await supabase
          .from('recipe_versions')
          .select('id, recipe_id, version_no, status, created_at')
          .in('recipe_id', recipeIds)
          .order('version_no', { ascending: false });

        if (!verRes.error && verRes.data) {
          const latestVersionByRecipe = new Map<string, RecipeVersionRow>();
          for (const ver of verRes.data as RecipeVersionRow[]) {
            const existing = latestVersionByRecipe.get(ver.recipe_id);
            if (!existing || ver.version_no > existing.version_no) {
              latestVersionByRecipe.set(ver.recipe_id, ver);
            }
          }

          const latestVersionIds = Array.from(latestVersionByRecipe.values()).map((v) => v.id);
          if (latestVersionIds.length > 0) {
            const linesRes = await supabase
              .from('recipe_lines')
              .select('id, recipe_version_id, line_no, line_type, item_id, quantity_base, notes')
              .in('recipe_version_id', latestVersionIds)
              .order('line_no', { ascending: true });

            if (!linesRes.error && linesRes.data) {
              const recipeIdByVersionId = new Map<string, string>();
              for (const [rId, ver] of latestVersionByRecipe.entries()) {
                recipeIdByVersionId.set(ver.id, rId);
              }
              for (const line of linesRes.data as RecipeLineRow[]) {
                const rId = recipeIdByVersionId.get(line.recipe_version_id);
                if (!rId) continue;
                const list = lineMap.get(rId) ?? [];
                list.push(line);
                lineMap.set(rId, list);
              }
            }
          }
        }
      }
      setLinesByRecipeId(lineMap);
    } catch (err) {
      setLoadError(toFriendlyError(err, 'Could not load kitchen records for export.'));
    } finally {
      setLoading(false);
    }
  }, [isLocalMode, organizationId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const itemById = useMemo(() => {
    const map = new Map<string, ItemRow>();
    for (const item of items) {
      map.set(item.id, item);
    }
    return map;
  }, [items]);

  const unitsByItemId = useMemo(() => {
    const map = new Map<string, ItemUnitRow[]>();
    for (const unit of itemUnits) {
      const list = map.get(unit.item_id) ?? [];
      list.push(unit);
      map.set(unit.item_id, list);
    }
    return map;
  }, [itemUnits]);

  const logKitchenExport = async (
    exportType: ExportType,
    scope: string,
    format: ExportFormat,
  ): Promise<boolean> => {
    if (isLocalMode) return true;
    if (!organizationId) return false;
    const supabase = getSupabaseClient();
    const { error } = await supabase.rpc('log_export', {
      p_org: organizationId,
      p_export_type: exportType,
      p_scope: scope,
      p_format: format,
      p_include_costs: false,
    });

    if (error) {
      setExportError(toFriendlyError(error));
      return false;
    }
    return true;
  };

  const handleMenuIndex = async (mode: 'preview' | 'print') => {
    setExportError(null);
    setExportSuccess(null);
    setBusyExport('kitchen_menu_index_pdf');
    try {
      const ok = await logKitchenExport('kitchen_menu_index_pdf', 'active_menu', 'pdf');
      if (!ok) return;

      setGeneratedAtIso(new Date().toISOString());
      setActivePrintView('kitchen_menu_index_pdf');

      if (mode === 'print') {
        setExportSuccess('Kitchen Menu Index ready for printing.');
        window.setTimeout(() => {
          window.print();
        }, 120);
      } else {
        setExportSuccess('Kitchen Menu Index preview loaded.');
      }
    } finally {
      setBusyExport(null);
    }
  };

  const handleBlankCountSheet = async (mode: 'preview' | 'print') => {
    setExportError(null);
    setExportSuccess(null);
    setBusyExport('blank_count_sheet_pdf');
    try {
      const ok = await logKitchenExport('blank_count_sheet_pdf', 'active_items', 'pdf');
      if (!ok) return;

      setGeneratedAtIso(new Date().toISOString());
      setActivePrintView('blank_count_sheet_pdf');

      if (mode === 'print') {
        setExportSuccess('Blank Shift Count Sheet ready for printing.');
        window.setTimeout(() => {
          window.print();
        }, 120);
      } else {
        setExportSuccess('Blank Shift Count Sheet preview loaded.');
      }
    } finally {
      setBusyExport(null);
    }
  };

  const handleDownloadIngredientsCsv = async () => {
    setExportError(null);
    setExportSuccess(null);
    setBusyExport('ingredients_master_csv');
    try {
      const ok = await logKitchenExport('ingredients_master_csv', 'active_items', 'csv');
      if (!ok) return;

      const activeItems = items
        .filter((i) => i.active)
        .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));

      const headers = ['Category', 'Name', 'Base unit', 'Yield %', 'Supplier', 'Pack sizes'];

      const rows = activeItems.map((item) => {
        const packs = (unitsByItemId.get(item.id) ?? [])
          .filter((u) => u.active)
          .map(
            (p) =>
              `${p.unit_name} = ${formatQuantityNumber(p.factor_to_base)} ${item.base_unit}`,
          )
          .join('; ');

        return [
          item.category,
          item.name,
          item.base_unit,
          formatPercent(item.yield_pct),
          item.supplier ?? '',
          packs,
        ]
          .map((cell) => escapeCsvCell(cell))
          .join(',');
      });

      const csvContent = `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStamp = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `ingredients-master-${dateStamp}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setExportSuccess('Ingredients Master List CSV downloaded.');
    } catch (err) {
      setExportError(toFriendlyError(err));
    } finally {
      setBusyExport(null);
    }
  };

  const activeDishCount = dishes.filter((d) => d.active).length;
  const activeItemCount = items.filter((i) => i.active).length;

  return (
    <div className="space-y-6">
      <div className="no-print space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
            Print & export
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            Printable A4 kitchen sheets and ingredient master CSV. No cost values are included.
          </p>
        </div>

        {exportError && <ErrorBanner message={exportError} />}
        {exportSuccess && <SuccessBanner message={exportSuccess} />}

        {loading ? (
          <LoadingRows rows={3} />
        ) : loadError ? (
          <ErrorBanner message={loadError} onRetry={() => void loadData()} />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* 1. Kitchen Menu Index */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Kitchen Menu Index
                  </h2>
                  <p className="text-sm text-stone-500 mt-1 leading-relaxed">
                    Black-and-white A4 index of active dishes by menu category with allergens and recipe quantities.
                  </p>
                </div>

                <div className="space-y-1.5 pt-1">
                  <label className="min-h-[40px] flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showSellingPrices}
                      onChange={(e) => setShowSellingPrices(e.target.checked)}
                      className="w-4 h-4 rounded border-stone-300 text-emerald-800 focus:ring-emerald-800"
                    />
                    <span className="text-sm text-stone-700">Show selling prices</span>
                  </label>

                  <label className="min-h-[40px] flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={includeDishesWithoutRecipes}
                      onChange={(e) => setIncludeDishesWithoutRecipes(e.target.checked)}
                      className="w-4 h-4 rounded border-stone-300 text-emerald-800 focus:ring-emerald-800"
                    />
                    <span className="text-sm text-stone-700">
                      Include dishes without recipes
                    </span>
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleMenuIndex('preview')}
                  disabled={busyExport !== null || activeDishCount === 0}
                  className="min-h-[44px] flex-1 px-3 py-2.5 rounded-lg border border-stone-300 bg-white text-stone-800 text-sm font-medium hover:bg-stone-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleMenuIndex('print')}
                  disabled={busyExport !== null || activeDishCount === 0}
                  className="min-h-[44px] flex-1 px-3 py-2.5 rounded-lg bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  <span>Print</span>
                </button>
              </div>
            </section>

            {/* 2. Ingredients Master List (CSV) */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Ingredients Master List (CSV)
                </h2>
                <p className="text-sm text-stone-500 mt-1 leading-relaxed">
                  Active ingredients with category, base unit, yield %, supplier, and pack sizes. UTF-8 with BOM.
                </p>
                <p className="text-xs font-mono text-stone-500 mt-3 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{activeItemCount} active ingredients · CSV</span>
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleDownloadIngredientsCsv()}
                disabled={busyExport !== null || activeItemCount === 0}
                className="min-h-[44px] w-full px-4 py-2.5 rounded-lg border border-stone-300 bg-white text-stone-900 text-sm font-semibold hover:bg-stone-50 inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>
                  {busyExport === 'ingredients_master_csv'
                    ? 'Downloading...'
                    : 'Download CSV'}
                </span>
              </button>
            </section>

            {/* 3. Blank Shift Count Sheet */}
            <section className="bg-white border border-stone-200 rounded-xl p-5 flex flex-col justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-stone-900">
                  Blank Shift Count Sheet
                </h2>
                <p className="text-sm text-stone-500 mt-1 leading-relaxed">
                  A4 checklist of active ingredients grouped by category with empty write-in boxes for Main Store, Kitchen Line, and Verified by.
                </p>
                <p className="text-xs font-mono text-stone-500 mt-3">
                  {activeItemCount} active ingredients · A4 PDF
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleBlankCountSheet('preview')}
                  disabled={busyExport !== null || activeItemCount === 0}
                  className="min-h-[44px] flex-1 px-3 py-2.5 rounded-lg border border-stone-300 bg-white text-stone-800 text-sm font-medium hover:bg-stone-50 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Eye className="w-4 h-4" aria-hidden="true" />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleBlankCountSheet('print')}
                  disabled={busyExport !== null || activeItemCount === 0}
                  className="min-h-[44px] flex-1 px-3 py-2.5 rounded-lg bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  <span>Print</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* On-Screen Paper Preview & Print Output */}
      {!loading && !loadError && activePrintView !== 'none' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3 no-print max-w-[210mm] mx-auto">
            <span className="text-xs font-medium text-stone-600">
              Paper Preview (A4 Portrait)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void (activePrintView === 'kitchen_menu_index_pdf'
                    ? handleMenuIndex('print')
                    : handleBlankCountSheet('print'))
                }
                disabled={busyExport !== null}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-emerald-800 text-white text-xs font-semibold hover:bg-emerald-900 inline-flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>Print Document</span>
              </button>
              <button
                type="button"
                onClick={() => setActivePrintView('none')}
                className="min-h-[44px] px-3 py-2 text-xs font-medium text-stone-600 hover:text-stone-900"
              >
                Close Preview
              </button>
            </div>
          </div>

          {activePrintView === 'kitchen_menu_index_pdf' ? (
            <KitchenMenuIndexPrint
              businessName={businessName}
              currencyCode={currencyCode}
              timezone={orgSettings?.timezone}
              generatedAtIso={generatedAtIso}
              showSellingPrices={showSellingPrices}
              includeDishesWithoutRecipes={includeDishesWithoutRecipes}
              categories={categories}
              dishes={dishes}
              recipes={recipes}
              linesByRecipeId={linesByRecipeId}
              itemById={itemById}
            />
          ) : (
            <BlankCountSheetPrint
              businessName={businessName}
              timezone={orgSettings?.timezone}
              generatedAtIso={generatedAtIso}
              items={items}
              unitsByItemId={unitsByItemId}
            />
          )}
        </div>
      )}
    </div>
  );
}
