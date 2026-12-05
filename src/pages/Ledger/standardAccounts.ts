import type { Account, AccountType, NormalBalance } from '../../types/account.types'

// A small, optional starter chart of accounts. It is only ever inserted when the user asks for it
// (Daftar Akun → "Isi bagan akun standar"); nothing is created automatically.
function acc(companyId: string, code: string, name: string, type: AccountType, normal_balance: NormalBalance): Account {
  return {
    id: crypto.randomUUID(),
    company_id: companyId,
    code,
    name,
    type,
    is_header: 0,
    normal_balance,
    is_active: 1,
    created_at: new Date().toISOString(),
  }
}

export function standardAccounts(companyId: string): Account[] {
  return [
    acc(companyId, '1-1001', 'Kas', 'ASSET', 'DEBIT'),
    acc(companyId, '1-1002', 'Bank', 'ASSET', 'DEBIT'),
    acc(companyId, '1-1100', 'Piutang Usaha', 'ASSET', 'DEBIT'),
    acc(companyId, '1-1200', 'Persediaan Barang', 'ASSET', 'DEBIT'),
    acc(companyId, '1-2000', 'Peralatan Kantor', 'ASSET', 'DEBIT'),
    acc(companyId, '1-2100', 'Akumulasi Penyusutan Peralatan', 'ASSET', 'CREDIT'),
    acc(companyId, '2-1000', 'Utang Usaha', 'LIABILITY', 'CREDIT'),
    acc(companyId, '2-2000', 'Utang Bank Jangka Pendek', 'LIABILITY', 'CREDIT'),
    acc(companyId, '3-1000', 'Modal Pemilik', 'EQUITY', 'CREDIT'),
    acc(companyId, '4-1000', 'Pendapatan Jasa', 'INCOME', 'CREDIT'),
    acc(companyId, '5-1000', 'Harga Pokok Penjualan', 'EXPENSE', 'DEBIT'),
    acc(companyId, '5-2000', 'Beban Gaji', 'EXPENSE', 'DEBIT'),
    acc(companyId, '5-3000', 'Beban Sewa', 'EXPENSE', 'DEBIT'),
    acc(companyId, '5-4000', 'Beban Listrik & Air', 'EXPENSE', 'DEBIT'),
  ]
}
