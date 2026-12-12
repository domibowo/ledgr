// Weighted moving-average costing for trading goods, as pure arithmetic. Quantities are kept to
// 4 decimals and money to whole cents. A purchase adds its cost to the stock value; a sale or loss
// takes its share of the value at the average cost. Taking everything on hand takes the whole
// remaining value, so a stock at zero always has a value of exactly zero and cents never drift.

export type StockState = { quantity: number; value: number }
export type MovementKind = 'IN' | 'OUT' | 'ADJUST_IN' | 'ADJUST_OUT'

// Half-up rounding that is not fooled by float noise: 36.5 * 0.11 is 4.015 in decimal but 4.01499999... as a float, and
// multiplying by 100 first would round it down. Writing the value with a few spare decimals first settles that.
// Symmetric for negatives; `+ 0` turns a rounded -0 into 0, so a "-0.0" never reaches the database.
function roundHalfUp(n: number, decimals: number): number {
  if (!Number.isFinite(n)) return n
  const rounded = Math.round(Number(`${Math.abs(n).toFixed(decimals + 4)}e${decimals}`)) / 10 ** decimals
  return (n < 0 ? -rounded : rounded) + 0
}
export const round2 = (n: number) => roundHalfUp(n, 2)
export const round4 = (n: number) => roundHalfUp(n, 4)

/** Average cost per unit of what is on hand; 0 when nothing is. */
export function averageCost(s: StockState): number {
  return s.quantity > 0 ? round4(s.value / s.quantity) : 0
}

export function applyMovement(
  state: StockState,
  m: { kind: MovementKind; quantity: number; unitCost?: number },
): { unitCost: number; totalCost: number; after: StockState } {
  if (typeof m.quantity !== 'number' || !Number.isFinite(m.quantity) || round4(m.quantity) <= 0) {
    throw new Error('Jumlah harus berupa angka lebih dari nol.')
  }
  const quantity = round4(m.quantity)
  const onHand = round4(state.quantity)
  const hasCost = typeof m.unitCost === 'number' && Number.isFinite(m.unitCost) && m.unitCost > 0

  if (m.kind === 'IN' || m.kind === 'ADJUST_IN') {
    let unitCost: number
    if (m.kind === 'ADJUST_IN' && onHand > 0) {
      unitCost = state.value / onHand // found stock is valued at the current average
    } else {
      if (!hasCost) throw new Error('Biaya per satuan harus diisi dan lebih dari nol.')
      unitCost = m.unitCost as number
    }
    const totalCost = round2(m.kind === 'ADJUST_IN' && onHand > 0 ? (state.value * quantity) / onHand : quantity * unitCost)
    return {
      unitCost: round4(totalCost / quantity),
      totalCost,
      after: { quantity: round4(onHand + quantity), value: round2(state.value + totalCost) },
    }
  }

  if (quantity > onHand) {
    throw new Error(`Stok tidak cukup: tersedia ${onHand}, diminta ${quantity}.`)
  }
  const totalCost = quantity === onHand ? round2(state.value) : round2((state.value * quantity) / onHand)
  return {
    unitCost: round4(totalCost / quantity),
    totalCost,
    after: { quantity: round4(onHand - quantity), value: round2(state.value - totalCost) },
  }
}
