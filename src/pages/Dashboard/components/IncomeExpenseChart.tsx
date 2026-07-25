import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts'
import type { TooltipContentProps } from 'recharts'
import { formatIDR } from '../../../utils/currency'
import { useTranslation } from '../../../lib/i18n'
import type { DashboardChartBucket } from '../../../lib/db'

function CustomTooltip({ active, payload, label }: Partial<TooltipContentProps<number, string>>) {
  if (!active || !payload?.length) return null
  return (
    <div style={{
      background: 'var(--card-bg)', border: '1px solid var(--border)',
      borderRadius: 8, padding: '10px 14px', fontSize: 13,
    }}>
      <div style={{ fontWeight: 600, marginBottom: 6, color: 'var(--text-primary)' }}>{label}</div>
      {payload.map((p) => (
        <div key={p.name} style={{ color: p.color, marginBottom: 2 }}>
          {p.name}: {formatIDR(Number(p.value ?? 0))}
        </div>
      ))}
    </div>
  )
}

export function IncomeExpenseChart({ data }: { data: DashboardChartBucket[] }) {
  const { t, language } = useTranslation()
  return (
    <div style={{
      background: 'var(--card-bg)', border: '1px solid var(--border)',
      borderRadius: 12, padding: '20px 24px',
    }}>
      <h2 style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 20 }}>
        {t('Pendapatan vs Pengeluaran', 'Income vs Expense')}
      </h2>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} barGap={4}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 12, fill: 'var(--text-secondary)' }} axisLine={false} tickLine={false} />
          <YAxis
            tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
            axisLine={false} tickLine={false}
            tickFormatter={(v) => `${(v / 1000000).toFixed(0)}${language === 'id' ? 'jt' : 'M'}`}
          />
          <Tooltip content={<CustomTooltip />} cursor={{ fill: 'var(--border)', opacity: 0.3 }} />
          <Legend wrapperStyle={{ fontSize: 13 }} />
          <Bar dataKey="pendapatan" name={t('Pendapatan', 'Income')} fill="var(--income)" radius={[4,4,0,0]} />
          <Bar dataKey="pengeluaran" name={t('Pengeluaran', 'Expense')} fill="var(--expense)" radius={[4,4,0,0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
