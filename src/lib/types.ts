export const ITEM_CATEGORIES = [
  'Meat',
  'Poultry',
  'Fish',
  'Vegetables',
  'Fruit',
  'Dairy & Eggs',
  'Grains & Flour',
  'Oils',
  'Spices & Sauces',
  'Other',
] as const;

export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export const BASE_UNITS = ['g', 'ml', 'pcs'] as const;
export type BaseUnit = (typeof BASE_UNITS)[number];

export type RoleName =
  | 'owner'
  | 'admin'
  | 'head_chef'
  | 'storekeeper'
  | 'chef'
  | 'viewer';

export type ExportType =
  | 'kitchen_menu_index_pdf'
  | 'blank_count_sheet_pdf'
  | 'ingredients_master_csv';

export type ExportFormat = 'pdf' | 'csv';

export interface MembershipRow {
  organization_id: string;
  role: RoleName;
  active: boolean;
}

export interface RolePermissionRow {
  permission_key: string;
}

export interface OrgSettings {
  business_name: string;
  currency_code: string;
  timezone: string;
  business_day_cutoff_hour: number;
}

export interface ItemRow {
  id: string;
  organization_id: string;
  name: string;
  category: ItemCategory;
  item_type: 'ingredient';
  base_unit: BaseUnit;
  yield_pct: number;
  supplier: string | null;
  active: boolean;
}

export interface ItemUnitRow {
  id: string;
  organization_id: string;
  item_id: string;
  unit_name: string;
  factor_to_base: number;
  active: boolean;
}

export interface MenuCategoryRow {
  id: string;
  organization_id: string;
  name: string;
  sort_order: number;
  active: boolean;
}

export interface MenuItemViewRow {
  id: string;
  organization_id: string;
  category_id: string | null;
  name: string;
  portion_label: string | null;
  pos_code: string | null;
  is_ad_hoc: boolean;
  allergens: string[] | null;
  notes: string | null;
  active: boolean;
  current_price: number | null;
}

export interface RecipeRow {
  id: string;
  organization_id: string;
  kind: 'dish';
  menu_item_id: string;
  name: string;
}

export interface RecipeVersionRow {
  id: string;
  recipe_id: string;
  version_no: number;
  status: string;
  created_at: string;
}

export interface RecipeLineRow {
  id: string;
  recipe_version_id: string;
  line_no: number;
  line_type: 'ingredient';
  item_id: string;
  quantity_base: number;
  notes: string | null;
}

export interface RecipeLineInput {
  line_type: 'ingredient';
  item_id: string;
  quantity_base: number;
  notes: string | null;
}

export interface ItemCostRow {
  item_id: string;
  unit_cost_base: number;
  usable_cost_base: number;
  effective_from: string;
}
