import type { BalanceSheetData, CashFlowData, PpnData, ProfitLossData, TrialBalanceRow } from '../../../lib/db'

// What a report shows before a company is selected or its data has loaded: all zeros, no lines.

export const EMPTY_PROFIT_LOSS: ProfitLossData = {
  income: [], totalIncome: 0, expenses: [], totalExpenses: 0, netIncome: 0, pph: { amount: 0, label: null },
}

export const EMPTY_BALANCE_SHEET: BalanceSheetData = {
  currentAssets: [], totalCurrentAssets: 0, nonCurrentAssets: [], totalNonCurrentAssets: 0, totalAssets: 0,
  currentLiabilities: [], totalCurrentLiabilities: 0, nonCurrentLiabilities: [], totalNonCurrentLiabilities: 0, totalLiabilities: 0,
  equity: [], totalEquity: 0, totalLiabilitiesEquity: 0,
}

export const EMPTY_CASH_FLOW: CashFlowData = {
  hasCashAccounts: true, netIncome: 0, otherActivities: 0, netChange: 0, openingBalance: 0, closingBalance: 0,
}

export const EMPTY_TRIAL_BALANCE: TrialBalanceRow[] = []

export const EMPTY_PPN: PpnData = {
  keluaran: [], totalKeluaran: 0, masukan: [], totalMasukan: 0, kurangLebih: 0, hasAccountsTagged: true,
}
