import type {
  ItemRow,
  ItemUnitRow,
  MenuCategoryRow,
  MenuItemViewRow,
  RecipeLineInput,
  RecipeLineRow,
  RecipeRow,
  RecipeVersionRow,
} from './types';

const STORAGE_KEY = 'stockledger_local_workspace_v1';
const LOCAL_ORG_ID = 'local-preview-org';

export interface LocalWorkspaceData {
  items: ItemRow[];
  itemUnits: ItemUnitRow[];
  menuCategories: MenuCategoryRow[];
  menuItems: MenuItemViewRow[];
  recipes: RecipeRow[];
  recipeVersions: RecipeVersionRow[];
  recipeLines: RecipeLineRow[];
}

function emptyWorkspace(): LocalWorkspaceData {
  return {
    items: [],
    itemUnits: [],
    menuCategories: [],
    menuItems: [],
    recipes: [],
    recipeVersions: [],
    recipeLines: [],
  };
}

export function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function readLocalWorkspace(): LocalWorkspaceData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return emptyWorkspace();
    }
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceData>;
    return {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      itemUnits: Array.isArray(parsed.itemUnits) ? parsed.itemUnits : [],
      menuCategories: Array.isArray(parsed.menuCategories) ? parsed.menuCategories : [],
      menuItems: Array.isArray(parsed.menuItems) ? parsed.menuItems : [],
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : [],
      recipeVersions: Array.isArray(parsed.recipeVersions) ? parsed.recipeVersions : [],
      recipeLines: Array.isArray(parsed.recipeLines) ? parsed.recipeLines : [],
    };
  } catch {
    return emptyWorkspace();
  }
}

export function writeLocalWorkspace(data: LocalWorkspaceData): void {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

export function getLocalOrgId(): string {
  return LOCAL_ORG_ID;
}

export function isIngredientUsedInLatestRecipes(
  data: LocalWorkspaceData,
  itemId: string,
): boolean {
  const latestVersionByRecipe = new Map<string, RecipeVersionRow>();
  for (const ver of data.recipeVersions) {
    const existing = latestVersionByRecipe.get(ver.recipe_id);
    if (!existing || ver.version_no > existing.version_no) {
      latestVersionByRecipe.set(ver.recipe_id, ver);
    }
  }
  const latestVersionIds = new Set(
    Array.from(latestVersionByRecipe.values()).map((v) => v.id),
  );
  return data.recipeLines.some(
    (line) => latestVersionIds.has(line.recipe_version_id) && line.item_id === itemId,
  );
}

export function saveLocalRecipeDraft(
  recipeId: string,
  lines: RecipeLineInput[],
): RecipeVersionRow {
  const data = readLocalWorkspace();
  const existingVersions = data.recipeVersions
    .filter((v) => v.recipe_id === recipeId)
    .sort((a, b) => b.version_no - a.version_no);

  const latest = existingVersions[0];
  let targetVersion: RecipeVersionRow;

  if (latest && latest.status === 'draft') {
    targetVersion = latest;
    data.recipeLines = data.recipeLines.filter(
      (l) => l.recipe_version_id !== latest.id,
    );
  } else {
    targetVersion = {
      id: makeUuid(),
      recipe_id: recipeId,
      version_no: (latest?.version_no ?? 0) + 1,
      status: 'draft',
      created_at: new Date().toISOString(),
    };
    data.recipeVersions.push(targetVersion);
  }

  lines.forEach((line, idx) => {
    data.recipeLines.push({
      id: makeUuid(),
      recipe_version_id: targetVersion.id,
      line_no: idx + 1,
      line_type: 'ingredient',
      item_id: line.item_id,
      quantity_base: line.quantity_base,
      notes: line.notes,
    });
  });

  writeLocalWorkspace(data);
  return targetVersion;
}
