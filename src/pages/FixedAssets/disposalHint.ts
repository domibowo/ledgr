type Month = { year: number; month: number }

/**
 * Book value and gain/loss come from the depreciation recorded so far, so before disposing of an asset it should be
 * recorded up to the last month that has fully passed. Returns what is missing (or null when nothing is).
 */
export function depreciationGap(
  asset: { acquisition_date: string; fullyDepreciated: boolean; lastDepreciation: Month | null },
  disposalDate: string,
): { need: Month; last: Month | null } | null {
  if (asset.fullyDepreciated || !/^\d{4}-\d{2}-\d{2}$/.test(disposalDate)) return null
  let year = Number(disposalDate.slice(0, 4)), month = Number(disposalDate.slice(5, 7)) - 1
  if (month === 0) { month = 12; year -= 1 }
  const idx = (m: Month) => m.year * 12 + m.month
  const acquired = { year: Number(asset.acquisition_date.slice(0, 4)), month: Number(asset.acquisition_date.slice(5, 7)) }
  if (idx({ year, month }) < idx(acquired)) return null
  if (asset.lastDepreciation && idx(asset.lastDepreciation) >= idx({ year, month })) return null
  return { need: { year, month }, last: asset.lastDepreciation }
}
