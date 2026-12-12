// The journal of disposing of a fixed asset (selling it or scrapping it), as pure arithmetic in whole cents:
//   debit  proceeds account          what was received (left out when nothing was)
//   debit  accumulated depreciation  all of it, so the asset's own account is cleared
//   credit asset account             the acquisition cost
//   gain: credit / loss: debit       the difference, on one gain/loss account the user chooses
// Debits and credits are equal by construction, whatever the amounts.

export type DisposalRole = 'PROCEEDS' | 'ACCUM' | 'ASSET' | 'GAIN_LOSS'
export type DisposalLine = { role: DisposalRole; type: 'DEBIT' | 'CREDIT'; amount: number }

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export function computeDisposal(input: { cost: number; accumulated: number; proceeds: number }) {
  const cost = cents(input.cost)
  const accumulated = cents(input.accumulated)
  const proceeds = cents(input.proceeds)
  if (!Number.isFinite(proceeds) || proceeds < 0) throw new Error('Hasil pelepasan harus berupa angka nol atau lebih.')
  if (!Number.isFinite(accumulated) || accumulated < 0 || accumulated > cost + 0.005) throw new Error('Akumulasi penyusutan tidak masuk akal terhadap harga perolehan.')

  const bookValue = cents(cost - accumulated)
  const gainLoss = cents(proceeds - bookValue) // positive: gain, negative: loss

  const lines: DisposalLine[] = []
  if (proceeds > 0) lines.push({ role: 'PROCEEDS', type: 'DEBIT', amount: proceeds })
  if (accumulated > 0) lines.push({ role: 'ACCUM', type: 'DEBIT', amount: accumulated })
  lines.push({ role: 'ASSET', type: 'CREDIT', amount: cost })
  if (gainLoss > 0) lines.push({ role: 'GAIN_LOSS', type: 'CREDIT', amount: gainLoss })
  if (gainLoss < 0) lines.push({ role: 'GAIN_LOSS', type: 'DEBIT', amount: -gainLoss })

  return { cost, accumulated, proceeds, bookValue, gainLoss, lines }
}
