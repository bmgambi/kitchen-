import { formatQuantityWithUnit, formatTimestamp } from '../lib/format';
import { ITEM_CATEGORIES, type ItemRow, type ItemUnitRow } from '../lib/types';

export interface BlankCountSheetPrintProps {
  businessName: string;
  timezone?: string;
  generatedAtIso: string;
  items: ItemRow[];
  unitsByItemId: Map<string, ItemUnitRow[]>;
}

export function BlankCountSheetPrint({
  businessName,
  timezone,
  generatedAtIso,
  items,
  unitsByItemId,
}: BlankCountSheetPrintProps) {
  const activeItems = items.filter((item) => item.active);

  return (
    <div className="print-document bg-white border border-stone-300 rounded-md p-6 sm:p-10 text-black shadow-xs max-w-[210mm] mx-auto">
      <div className="border-b-2 border-black pb-3 mb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-black">
            {businessName}
          </div>
          <h2 className="text-xl font-bold tracking-tight text-black mt-0.5">
            Blank Shift Count Sheet
          </h2>
          <p className="text-xs text-black mt-1">
            Generated {formatTimestamp(generatedAtIso, timezone)}
          </p>
        </div>

        <div className="text-xs font-mono text-black space-y-2 sm:text-right">
          <div>Shift date: ______________________</div>
          <div>Counted by: _____________________</div>
        </div>
      </div>

      <div className="space-y-6">
        {ITEM_CATEGORIES.map((category) => {
          const catItems = activeItems
            .filter((i) => i.category === category)
            .sort((a, b) => a.name.localeCompare(b.name));

          if (catItems.length === 0) return null;

          return (
            <section key={category} className="print-category-section space-y-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wide text-black border-b border-black pb-1">
                {category}
              </h3>

              <table className="w-full text-xs border border-black">
                <thead>
                  <tr className="bg-stone-100 text-black border-b border-black">
                    <th className="py-1.5 px-2 text-left font-semibold border-r border-black w-[28%]">
                      Item
                    </th>
                    <th className="py-1.5 px-2 text-left font-semibold border-r border-black w-[9%]">
                      Base unit
                    </th>
                    <th className="py-1.5 px-2 text-left font-semibold border-r border-black w-[24%]">
                      Pack sizes
                    </th>
                    <th className="py-1.5 px-2 text-left font-semibold border-r border-black w-[13%]">
                      Main Store
                    </th>
                    <th className="py-1.5 px-2 text-left font-semibold border-r border-black w-[13%]">
                      Kitchen Line
                    </th>
                    <th className="py-1.5 px-2 text-left font-semibold w-[13%]">
                      Verified by
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-400">
                  {catItems.map((item) => {
                    const packs = (unitsByItemId.get(item.id) ?? []).filter((u) => u.active);
                    const packText =
                      packs.length > 0
                        ? packs
                            .map(
                              (p) =>
                                `${p.unit_name} (${formatQuantityWithUnit(p.factor_to_base, item.base_unit)})`,
                            )
                            .join('; ')
                        : '—';

                    return (
                      <tr key={item.id}>
                        <td className="py-2 px-2 font-medium text-black border-r border-stone-400">
                          {item.name}
                        </td>
                        <td className="py-2 px-2 font-mono text-black border-r border-stone-400">
                          {item.base_unit}
                        </td>
                        <td className="py-2 px-2 text-black border-r border-stone-400">
                          {packText}
                        </td>
                        <td className="py-2 px-2 border-r border-stone-400">&nbsp;</td>
                        <td className="py-2 px-2 border-r border-stone-400">&nbsp;</td>
                        <td className="py-2 px-2">&nbsp;</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          );
        })}
      </div>
    </div>
  );
}
