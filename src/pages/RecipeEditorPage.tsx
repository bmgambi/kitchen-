import { ArrowLeft, Info, Save } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  DishIngredientsEditor,
  recipeLinesToDraftLines,
  validateAndBuildRecipeLines,
  type DraftIngredientLine,
} from '../components/DishIngredientsEditor';
import { EmptyState, ErrorBanner, LoadingRows, SuccessBanner } from '../components/StateViews';
import { useAuth } from '../lib/auth';
import { toFriendlyError } from '../lib/errors';
import {
  entryUnitToBaseDecimal,
  formatQuantityWithUnit,
  formatTimestamp,
} from '../lib/format';
import {
  getLocalOrgId,
  makeUuid,
  readLocalWorkspace,
  saveLocalRecipeDraft,
  writeLocalWorkspace,
} from '../lib/localStore';
import { getSupabaseClient } from '../lib/supabase';
import type {
  ItemRow,
  MenuItemViewRow,
  RecipeLineRow,
  RecipeRow,
  RecipeVersionRow,
} from '../lib/types';

export function RecipeEditorPage() {
  const { menuItemId } = useParams<{ menuItemId: string }>();
  const navigate = useNavigate();
  const { organizationId, isLocalMode, orgSettings, can } = useAuth();
  const canEditRecipes = can('recipes.edit');

  const [dish, setDish] = useState<MenuItemViewRow | null>(null);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [recipe, setRecipe] = useState<RecipeRow | null>(null);
  const [latestVersion, setLatestVersion] = useState<RecipeVersionRow | null>(null);
  const [draftLines, setDraftLines] = useState<DraftIngredientLine[]>([]);
  const [unlockedNewDraft, setUnlockedNewDraft] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadRecipeWorkspace = useCallback(async () => {
    if (!menuItemId) {
      setLoading(false);
      return;
    }

    if (isLocalMode) {
      const data = readLocalWorkspace();
      const foundDish = data.menuItems.find((d) => d.id === menuItemId) ?? null;
      if (!foundDish) {
        setDish(null);
        setLoadError('Dish could not be found.');
        setLoading(false);
        return;
      }

      setDish(foundDish);
      const sortedItems = [...data.items].sort((a, b) => a.name.localeCompare(b.name));
      setItems(sortedItems);
      const itemMap = new Map<string, ItemRow>();
      for (const it of sortedItems) itemMap.set(it.id, it);

      const foundRecipe =
        data.recipes.find((r) => r.kind === 'dish' && r.menu_item_id === menuItemId) ??
        null;
      setRecipe(foundRecipe);

      if (foundRecipe) {
        const versions = data.recipeVersions
          .filter((v) => v.recipe_id === foundRecipe.id)
          .sort((a, b) => b.version_no - a.version_no);
        const latest = versions[0] ?? null;
        setLatestVersion(latest);
        setUnlockedNewDraft(false);

        if (latest) {
          const lines = data.recipeLines
            .filter((l) => l.recipe_version_id === latest.id)
            .sort((a, b) => a.line_no - b.line_no);
          setDraftLines(recipeLinesToDraftLines(lines, itemMap));
        } else {
          setDraftLines([]);
        }
      } else {
        setLatestVersion(null);
        setDraftLines([]);
        setUnlockedNewDraft(false);
      }
      setLoadError(null);
      setLoading(false);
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
      const [dishRes, itemsRes, recipeRes] = await Promise.all([
        supabase
          .from('v_menu_items')
          .select(
            'id, organization_id, category_id, name, portion_label, pos_code, is_ad_hoc, allergens, notes, active, current_price',
          )
          .eq('organization_id', organizationId)
          .eq('id', menuItemId)
          .maybeSingle(),
        supabase
          .from('items')
          .select('id, organization_id, name, category, item_type, base_unit, yield_pct, supplier, active')
          .eq('organization_id', organizationId)
          .order('name', { ascending: true }),
        supabase
          .from('recipes')
          .select('id, organization_id, kind, menu_item_id, name')
          .eq('organization_id', organizationId)
          .eq('kind', 'dish')
          .eq('menu_item_id', menuItemId)
          .maybeSingle(),
      ]);

      if (dishRes.error) {
        setLoadError(toFriendlyError(dishRes.error, 'Could not load dish details.'));
        return;
      }
      if (!dishRes.data) {
        setLoadError('Dish could not be found.');
        return;
      }
      if (itemsRes.error) {
        setLoadError(toFriendlyError(itemsRes.error, 'Could not load ingredients.'));
        return;
      }
      if (recipeRes.error) {
        setLoadError(toFriendlyError(recipeRes.error, 'Could not load recipe.'));
        return;
      }

      setDish(dishRes.data as MenuItemViewRow);
      const loadedItems = (itemsRes.data ?? []) as ItemRow[];
      setItems(loadedItems);
      const itemMap = new Map<string, ItemRow>();
      for (const it of loadedItems) itemMap.set(it.id, it);

      const loadedRecipe = (recipeRes.data as RecipeRow | null) ?? null;
      setRecipe(loadedRecipe);

      if (loadedRecipe) {
        const verRes = await supabase
          .from('recipe_versions')
          .select('id, recipe_id, version_no, status, created_at')
          .eq('recipe_id', loadedRecipe.id)
          .order('version_no', { ascending: false })
          .limit(1);

        if (verRes.error) {
          setLoadError(toFriendlyError(verRes.error, 'Could not load recipe version.'));
          return;
        }

        const latest = ((verRes.data ?? []) as RecipeVersionRow[])[0] ?? null;
        setLatestVersion(latest);
        setUnlockedNewDraft(false);

        if (latest) {
          const linesRes = await supabase
            .from('recipe_lines')
            .select('id, recipe_version_id, line_no, line_type, item_id, quantity_base, notes')
            .eq('recipe_version_id', latest.id)
            .order('line_no', { ascending: true });

          if (linesRes.error) {
            setLoadError(toFriendlyError(linesRes.error, 'Could not load recipe lines.'));
            return;
          }

          setDraftLines(recipeLinesToDraftLines((linesRes.data ?? []) as RecipeLineRow[], itemMap));
        } else {
          setDraftLines([]);
        }
      } else {
        setLatestVersion(null);
        setDraftLines([]);
        setUnlockedNewDraft(false);
      }
    } catch (err) {
      setLoadError(toFriendlyError(err, 'Could not load recipe workspace.'));
    } finally {
      setLoading(false);
    }
  }, [isLocalMode, organizationId, menuItemId]);

  useEffect(() => {
    void loadRecipeWorkspace();
  }, [loadRecipeWorkspace]);

  const itemById = useMemo(() => {
    const map = new Map<string, ItemRow>();
    for (const it of items) {
      map.set(it.id, it);
    }
    return map;
  }, [items]);

  const isLockedVersion =
    latestVersion !== null && latestVersion.status !== 'draft' && !unlockedNewDraft;

  const isEditable = canEditRecipes && !isLockedVersion;

  const summaryParts = useMemo(() => {
    const parts: string[] = [];
    for (const line of draftLines) {
      const item = itemById.get(line.item_id);
      if (!item) continue;
      const baseQty = entryUnitToBaseDecimal(line.quantity, line.entryUnit, item.base_unit);
      if (baseQty && baseQty.gt(0)) {
        parts.push(`${formatQuantityWithUnit(baseQty, item.base_unit)} ${item.name}`);
      } else {
        parts.push(item.name);
      }
    }
    return parts;
  }, [draftLines, itemById]);

  const handleSaveRecipe = async (e: FormEvent) => {
    e.preventDefault();
    if (!dish || !isEditable) return;

    setSaveError(null);
    setSaveSuccess(null);

    if (draftLines.length === 0) {
      setSaveError('Add at least one ingredient line before saving.');
      return;
    }

    const { error: validationError, payloadLines } = validateAndBuildRecipeLines(
      draftLines,
      itemById,
    );
    if (validationError) {
      setSaveError(validationError);
      return;
    }

    setSaving(true);
    try {
      if (isLocalMode) {
        const data = readLocalWorkspace();
        let targetRecipe =
          data.recipes.find((r) => r.kind === 'dish' && r.menu_item_id === dish.id) ??
          null;
        if (!targetRecipe) {
          targetRecipe = {
            id: makeUuid(),
            organization_id: getLocalOrgId(),
            kind: 'dish',
            menu_item_id: dish.id,
            name: dish.name,
          };
          data.recipes.push(targetRecipe);
          writeLocalWorkspace(data);
        }
        saveLocalRecipeDraft(targetRecipe.id, payloadLines);
        setSaveSuccess('Dish ingredients saved as draft');
        await loadRecipeWorkspace();
        return;
      }

      if (!organizationId) return;

      const supabase = getSupabaseClient();
      let targetRecipeId = recipe?.id ?? null;

      if (!targetRecipeId) {
        const { data: createdRecipe, error: createErr } = await supabase
          .from('recipes')
          .insert({
            organization_id: organizationId,
            kind: 'dish',
            menu_item_id: dish.id,
            name: dish.name,
          })
          .select('id, organization_id, kind, menu_item_id, name')
          .single();

        if (createErr || !createdRecipe) {
          setSaveError(toFriendlyError(createErr));
          return;
        }
        targetRecipeId = (createdRecipe as RecipeRow).id;
        setRecipe(createdRecipe as RecipeRow);
      }

      const { error: rpcError } = await supabase.rpc('save_recipe_draft', {
        p_recipe_id: targetRecipeId,
        p_lines: payloadLines,
      });

      if (rpcError) {
        setSaveError(toFriendlyError(rpcError));
        return;
      }

      setSaveSuccess('Dish ingredients saved as draft');
      await loadRecipeWorkspace();
    } catch (err) {
      setSaveError(toFriendlyError(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate('/menu')}
            aria-label="Back to menu"
            className="min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-lg text-stone-600 hover:bg-stone-200/60 hover:text-stone-900 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" aria-hidden="true" />
          </button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
              {dish ? dish.name : 'Dish Recipe'}
            </h1>
            {dish && (
              <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                {dish.portion_label ? `Serving: ${dish.portion_label} · ` : ''}
                {draftLines.length} {draftLines.length === 1 ? 'ingredient' : 'ingredients'}
                {dish.pos_code ? ` · POS ${dish.pos_code}` : ''}
                {latestVersion
                  ? ` · v${latestVersion.version_no} (${latestVersion.status}) · ${formatTimestamp(latestVersion.created_at, orgSettings?.timezone)}`
                  : ' · New draft recipe'}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Live Dish Ingredient Summary */}
      {dish && summaryParts.length > 0 && (
        <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-stone-800">
          <span className="font-semibold text-stone-900">{dish.name}:</span>{' '}
          <span className="text-stone-700">{summaryParts.join(', ')}</span>
        </div>
      )}

      {/* Draft Banner */}
      <div className="bg-stone-100 border border-stone-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-stone-800">
        <Info className="w-4 h-4 text-stone-600 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="text-sm leading-snug">
          Draft — approval by an Admin is coming in the next release.
        </p>
      </div>

      {/* Non-draft locked version banner */}
      {isLockedVersion && latestVersion && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-200/70 text-amber-950">
                {latestVersion.status}
              </span>
              <span className="text-sm font-medium">
                Version {latestVersion.version_no} is read-only
              </span>
            </div>
            <p className="text-xs text-amber-900">
              This recipe version is not a draft. Editing and saving will create a new draft version.
            </p>
          </div>
          {canEditRecipes && (
            <button
              type="button"
              onClick={() => setUnlockedNewDraft(true)}
              className="min-h-[44px] px-4 py-2 text-xs font-semibold rounded-lg bg-amber-900 text-white hover:bg-amber-950 whitespace-nowrap shrink-0"
            >
              Edit as new draft
            </button>
          )}
        </div>
      )}

      {saveError && <ErrorBanner message={saveError} />}
      {saveSuccess && <SuccessBanner message={saveSuccess} />}

      {loading ? (
        <LoadingRows rows={5} />
      ) : loadError ? (
        <ErrorBanner message={loadError} onRetry={() => void loadRecipeWorkspace()} />
      ) : !dish ? (
        <EmptyState
          title="Dish not found"
          description="Return to the menu and choose a dish."
        />
      ) : (
        <form onSubmit={(e) => void handleSaveRecipe(e)} className="space-y-4">
          {dish.notes && (
            <div className="bg-white border border-stone-200 rounded-xl px-4 py-3 text-sm text-stone-700">
              <span className="font-medium text-stone-900">Notes:</span> {dish.notes}
            </div>
          )}

          <DishIngredientsEditor
            lines={draftLines}
            onChangeLines={setDraftLines}
            items={items}
            onItemCreated={(newItem) =>
              setItems((prev) =>
                [...prev, newItem].sort((a, b) => a.name.localeCompare(b.name)),
              )
            }
            editable={isEditable}
          />

          {isEditable && (
            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving || draftLines.length === 0}
                className="min-h-[48px] px-6 py-2.5 rounded-lg bg-emerald-800 text-white text-sm font-semibold hover:bg-emerald-900 active:scale-[0.99] inline-flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Saving...' : 'Save dish ingredients'}</span>
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
