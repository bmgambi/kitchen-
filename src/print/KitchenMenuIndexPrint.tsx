import { formatMoney, formatQuantityWithUnit, formatTimestamp } from '../lib/format';
import type {
  ItemRow,
  MenuCategoryRow,
  MenuItemViewRow,
  RecipeLineRow,
  RecipeRow,
} from '../lib/types';

export interface KitchenMenuIndexPrintProps {
  businessName: string;
  currencyCode: string;
  timezone?: string;
  generatedAtIso: string;
  showSellingPrices: boolean;
  includeDishesWithoutRecipes: boolean;
  categories: MenuCategoryRow[];
  dishes: MenuItemViewRow[];
  recipes: RecipeRow[];
  linesByRecipeId: Map<string, RecipeLineRow[]>;
  itemById: Map<string, ItemRow>;
}

export function KitchenMenuIndexPrint({
  businessName,
  currencyCode,
  timezone,
  generatedAtIso,
  showSellingPrices,
  includeDishesWithoutRecipes,
  categories,
  dishes,
  recipes,
  linesByRecipeId,
  itemById,
}: KitchenMenuIndexPrintProps) {
  const recipeByMenuId = new Map<string, RecipeRow>();
  for (const r of recipes) {
    recipeByMenuId.set(r.menu_item_id, r);
  }

  const orderedCategories: Array<{ id: string | null; name: string }> = [
    ...categories
      .filter((c) => c.active)
      .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
      .map((c) => ({ id: c.id, name: c.name })),
    { id: null, name: 'Uncategorized' },
  ];

  const dishesByCatId = new Map<string | null, MenuItemViewRow[]>();
  const activeCatSet = new Set(categories.filter((c) => c.active).map((c) => c.id));

  for (const dish of dishes.filter((d) => d.active)) {
    const recipe = recipeByMenuId.get(dish.id);
    const lines = recipe ? linesByRecipeId.get(recipe.id) ?? [] : [];
    if (!includeDishesWithoutRecipes && lines.length === 0) {
      continue;
    }
    const key = dish.category_id && activeCatSet.has(dish.category_id) ? dish.category_id : null;
    const list = dishesByCatId.get(key) ?? [];
    list.push(dish);
    dishesByCatId.set(key, list);
  }

  const visibleCategoryBlocks = orderedCategories.filter(
    (cat) => (dishesByCatId.get(cat.id) ?? []).length > 0,
  );

  return (
    <div className="print-document bg-white border border-stone-300 rounded-md p-6 sm:p-10 text-black shadow-xs max-w-[210mm] mx-auto">
      <div className="border-b-2 border-black pb-3 mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-black">
            {businessName}
          </div>
          <h2 className="text-xl font-bold tracking-tight text-black mt-0.5">
            Kitchen Menu Index
          </h2>
        </div>
        <div className="text-xs font-mono text-black sm:text-right">
          Generated {formatTimestamp(generatedAtIso, timezone)}
        </div>
      </div>

      {visibleCategoryBlocks.length === 0 ? (
        <p className="text-sm text-black py-6">
          No dishes match the selected print options.
        </p>
      ) : (
        <div className="space-y-6">
          {visibleCategoryBlocks.map((cat, catIdx) => {
            const catDishes = (dishesByCatId.get(cat.id) ?? []).sort((a, b) =>
              a.name.localeCompare(b.name),
            );
            const startOnNewPage = catIdx > 0 && catDishes.length >= 6;

            return (
              <section
                key={cat.id ?? 'uncategorized'}
                className="print-category-section space-y-3"
                style={startOnNewPage ? { breakBefore: 'page', pageBreakBefore: 'always' } : undefined}
              >
                <h3 className="text-sm font-bold uppercase tracking-wide text-black border-b border-black pb-1">
                  {cat.name}
                </h3>

                <div className="divide-y divide-stone-400">
                  {catDishes.map((dish) => {
                    const recipe = recipeByMenuId.get(dish.id);
                    const lines = recipe ? linesByRecipeId.get(recipe.id) ?? [] : [];

                    return (
                      <div key={dish.id} className="print-dish-block py-3">
                        <div className="flex items-baseline justify-between gap-4">
                          <div>
                            <span className="font-bold text-sm text-black">
                              {dish.name}
                            </span>
                            {dish.portion_label && (
                              <span className="ml-2 text-xs text-black">
                                ({dish.portion_label})
                              </span>
                            )}
                            {dish.pos_code && (
                              <span className="ml-2 text-xs font-mono text-black">
                                [{dish.pos_code}]
                              </span>
                            )}
                          </div>

                          {showSellingPrices && (
                            <div className="font-mono tabular-nums text-sm font-semibold text-black shrink-0">
                              {formatMoney(dish.current_price, currencyCode)}
                            </div>
                          )}
                        </div>

                        {dish.allergens && dish.allergens.length > 0 && (
                          <div className="text-xs text-black mt-1">
                            <strong>Allergens:</strong> {dish.allergens.join(', ')}
                          </div>
                        )}

                        {lines.length > 0 ? (
                          <table className="w-full mt-2 text-xs border border-black">
                            <thead>
                              <tr className="border-b border-black bg-stone-100">
                                <th className="py-1 px-2 text-left font-semibold border-r border-black">
                                  Ingredient
                                </th>
                                <th className="py-1 px-2 text-right font-semibold border-r border-black w-28">
                                  Quantity
                                </th>
                                <th className="py-1 px-2 text-left font-semibold">
                                  Note
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-300">
                              {lines.map((line) => {
                                const item = itemById.get(line.item_id);
                                const unit = item?.base_unit ?? 'g';
                                return (
                                  <tr key={line.id}>
                                    <td className="py-1 px-2 text-black border-r border-stone-300">
                                      {item?.name ?? 'Unknown ingredient'}
                                    </td>
                                    <td className="py-1 px-2 text-right font-mono tabular-nums text-black border-r border-stone-300">
                                      {formatQuantityWithUnit(line.quantity_base, unit)}
                                    </td>
                                    <td className="py-1 px-2 text-black">
                                      {line.notes || ''}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        ) : (
                          <p className="text-xs text-black mt-1 italic">
                            No recipe recorded yet
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
