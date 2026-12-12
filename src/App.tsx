import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AppLayout } from './components/Layout/AppLayout'
import { Dashboard } from './pages/Dashboard'
import { JournalEntry } from './pages/JournalEntry'
import { Ledger } from './pages/Ledger'
import { Parties } from './pages/Parties'
import { PartyCard } from './pages/Parties/PartyCard'
import { Recurring } from './pages/Recurring'
import { Tax } from './pages/Tax'
import { Payroll } from './pages/Payroll'
import { Periods } from './pages/Periods'
import { FixedAssets } from './pages/FixedAssets'
import { Inventory } from './pages/Inventory'
import { Sales } from './pages/Sales'
import { Budget } from './pages/Budget'
import { BankReconciliation } from './pages/BankReconciliation'
import { Reports } from './pages/Reports'
import { ReportHistory } from './pages/ReportHistory'
import { Companies } from './pages/Companies'
import { Import } from './pages/Import'
import { Email } from './pages/Email'
import { Settings } from './pages/Settings'
import { Guide } from './pages/Guide'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="journal" element={<JournalEntry />} />
          <Route path="ledger" element={<Ledger />} />
          <Route path="parties" element={<Parties />} />
          <Route path="parties/:partyId" element={<PartyCard />} />
          <Route path="recurring" element={<Recurring />} />
          <Route path="tax" element={<Tax />} />
          <Route path="payroll" element={<Payroll />} />
          <Route path="periods" element={<Periods />} />
          <Route path="fixed-assets" element={<FixedAssets />} />
          <Route path="inventory" element={<Inventory />} />
          <Route path="sales" element={<Sales />} />
          <Route path="budget" element={<Budget />} />
          <Route path="bank-reconciliation" element={<BankReconciliation />} />
          <Route path="reports" element={<Reports />} />
          <Route path="report-history" element={<ReportHistory />} />
          <Route path="companies" element={<Companies />} />
          <Route path="import" element={<Import />} />
          <Route path="email" element={<Email />} />
          <Route path="settings" element={<Settings />} />
          <Route path="guide" element={<Guide />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
