import type { DashboardSummary, DashboardChartBucket, DashboardRecentEntry } from '../../../lib/db'
import type { DateRange } from '../index'

// Fallback data shown only when the app isn't running inside Electron (e.g. a
// plain browser preview during UI development) or no company is selected yet.
// Once connected to a real company, all of this is replaced by live queries.

export const MOCK_DASHBOARD_SUMMARY: Record<DateRange, DashboardSummary> = {
  month:   { income: 12400000,  expense: 4200000,  netProfit: 8200000,  transactionCount: 14, incomeTrend: 12, expenseTrend: -5, netProfitTrend: 8,  transactionTrend: 6  },
  quarter: { income: 38600000,  expense: 15100000, netProfit: 23500000, transactionCount: 41, incomeTrend: 9,  expenseTrend: 3,  netProfitTrend: 11, transactionTrend: 14 },
  year:    { income: 142000000, expense: 58300000, netProfit: 83700000, transactionCount: 168, incomeTrend: 18, expenseTrend: 7,  netProfitTrend: 22, transactionTrend: 20 },
}

export const MOCK_DASHBOARD_CHART: Record<DateRange, DashboardChartBucket[]> = {
  month: [
    { label: 'M1', pendapatan: 3200000, pengeluaran: 1100000 },
    { label: 'M2', pendapatan: 4100000, pengeluaran: 1400000 },
    { label: 'M3', pendapatan: 2800000, pengeluaran: 900000 },
    { label: 'M4', pendapatan: 2300000, pengeluaran: 800000 },
  ],
  quarter: [
    { label: 'Jan', pendapatan: 12400000, pengeluaran: 4200000 },
    { label: 'Feb', pendapatan: 9800000, pengeluaran: 5100000 },
    { label: 'Mar', pendapatan: 16400000, pengeluaran: 5800000 },
  ],
  year: [
    { label: 'Q1', pendapatan: 38600000, pengeluaran: 14200000 },
    { label: 'Q2', pendapatan: 42100000, pengeluaran: 15800000 },
    { label: 'Q3', pendapatan: 31400000, pengeluaran: 13600000 },
    { label: 'Q4', pendapatan: 29900000, pengeluaran: 14700000 },
  ],
}

export const MOCK_DASHBOARD_RECENT: DashboardRecentEntry[] = [
  { id: '1', date: '2025-05-08', description: 'Penerimaan jasa konsultasi', entry_number: 'JU-0005', is_posted: 1, amount: 3800000 },
  { id: '2', date: '2025-05-06', description: 'Pembayaran tagihan internet', entry_number: 'JU-0004', is_posted: 1, amount: 450000 },
  { id: '3', date: '2025-05-05', description: 'Penerimaan invoice #002', entry_number: 'JU-0003', is_posted: 0, amount: 2400000 },
  { id: '4', date: '2025-05-03', description: 'Biaya operasional kantor', entry_number: 'JU-0002', is_posted: 1, amount: 320000 },
  { id: '5', date: '2025-05-01', description: 'Penerimaan invoice #001', entry_number: 'JU-0001', is_posted: 1, amount: 5000000 },
]
