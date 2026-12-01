import { describe, expect, it } from 'vitest'
import { PTKP_STATUSES, finalMonthTax, jobCost, monthlyTerTax, progressiveTax, ptkpAmount, terCategory, terRate } from './pph21'

// Every expected number below is a worked example printed in PP 58/2023 (penjelasan) or PMK 168/2023 (lampiran).

describe('PTKP and TER category', () => {
  it('PTKP matches the amounts used in the PMK 168/2023 examples', () => {
    expect(ptkpAmount('TK/0')).toBe(54_000_000)
    expect(ptkpAmount('K/0')).toBe(58_500_000)
    expect(ptkpAmount('K/3')).toBe(72_000_000) // 54 jt + 4,5 jt married + 3 x 4,5 jt
    expect(ptkpAmount('TK/2')).toBe(63_000_000)
  })
  it('categories follow PP 58/2023 Pasal 2(4)', () => {
    const cat = Object.fromEntries(PTKP_STATUSES.map(s => [s, terCategory(s)]))
    expect(cat).toEqual({ 'TK/0': 'A', 'TK/1': 'A', 'K/0': 'A', 'TK/2': 'B', 'TK/3': 'B', 'K/1': 'B', 'K/2': 'B', 'K/3': 'C' })
  })
})

describe('TER tables (rates read from the Lampiran PP 58/2023)', () => {
  it('has the number of layers the Lampiran has, rates never decrease, and ends at 34%', () => {
    for (const c of ['A', 'B', 'C'] as const) {
      let prev = -1
      for (const g of [0, 1e6, 5e6, 6e6, 7e6, 8e6, 9e6, 10e6, 12e6, 15e6, 20e6, 30e6, 50e6, 80e6, 100e6, 200e6, 400e6, 800e6, 1.2e9, 1.5e9, 5e9]) {
        const r = terRate(c, g)
        expect(r).toBeGreaterThanOrEqual(prev)
        prev = r
      }
      expect(terRate(c, 5e9)).toBe(34)
    }
  })
  it('bracket edges: "sampai dengan" is inclusive, "di atas" starts just above', () => {
    expect(terRate('A', 5_400_000)).toBe(0)
    expect(terRate('A', 5_400_001)).toBe(0.25)
    expect(terRate('A', 5_650_000)).toBe(0.25)
    expect(terRate('A', 5_650_001)).toBe(0.5)
    expect(terRate('A', 1_400_000_000)).toBe(33)
    expect(terRate('A', 1_400_000_001)).toBe(34)
    expect(terRate('B', 6_200_000)).toBe(0)
    expect(terRate('B', 129_000_000)).toBe(25)
    expect(terRate('B', 129_000_001)).toBe(26)
    expect(terRate('C', 6_600_000)).toBe(0)
    expect(terRate('C', 6_600_001)).toBe(0.25)
  })
  it('category A matches the PMK 168/2023 examples', () => {
    const cases: [number, number][] = [
      [10_000_000, 2], [30_080_000, 13], [35_080_000, 14], [50_080_000, 18], [15_500_000, 7], [17_500_000, 8], [22_500_000, 9],
      [6_000_000, 0.75], [7_000_000, 1.25], [8_000_000, 1.5], [9_000_000, 1.75], [65_605_059, 21], [60_000_000, 20],
    ]
    for (const [gross, rate] of cases) expect(terRate('A', gross), `A ${gross}`).toBe(rate)
  })
  it('category B matches the PMK 168/2023 examples', () => {
    const cases: [number, number][] = [[6_300_000, 0.25], [8_945_000, 1], [8_495_000, 1], [10_545_000, 1.5], [17_090_000, 7], [20_034_000, 8], [55_500_000, 19]]
    for (const [gross, rate] of cases) expect(terRate('B', gross), `B ${gross}`).toBe(rate)
  })
  it('category C matches the PMK 168/2023 example', () => {
    expect(terRate('C', 30_000_000)).toBe(11)
    expect(terRate('C', 2_500_000)).toBe(0)
  })
  it('monthly tax = gross x rate, by the status\' category', () => {
    expect(monthlyTerTax('K/0', 10_000_000)).toEqual({ category: 'A', rate: 2, tax: 200_000 })
    expect(monthlyTerTax('K/0', 30_080_000).tax).toBe(3_910_400)
    expect(monthlyTerTax('TK/0', 6_300_000)).toMatchObject({ rate: 0.75, tax: 47_250 })
    expect(monthlyTerTax('K/1', 6_300_000)).toMatchObject({ category: 'B', rate: 0.25, tax: 15_750 })
    expect(monthlyTerTax('TK/0', 65_605_059).tax).toBe(13_777_062)
    expect(monthlyTerTax('K/0', 0).tax).toBe(0)
  })
})

describe('progressive tax (Pasal 17(1)(a))', () => {
  it('layers: 5% to 60 jt, 15% to 250 jt, 25% to 500 jt, 30% to 5 miliar, 35% above', () => {
    expect(progressiveTax(0)).toBe(0)
    expect(progressiveTax(5_600_000)).toBe(280_000)
    expect(progressiveTax(54_300_000)).toBe(2_715_000)
    expect(progressiveTax(60_000_000)).toBe(3_000_000)
    expect(progressiveTax(150_000_000)).toBe(16_500_000)
    expect(progressiveTax(382_860_000)).toBe(64_715_000)
    expect(progressiveTax(500_000_000)).toBe(3_000_000 + 28_500_000 + 62_500_000)
    expect(progressiveTax(5_000_000_000)).toBe(3_000_000 + 28_500_000 + 62_500_000 + 1_350_000_000)
    expect(progressiveTax(6_000_000_000)).toBe(3_000_000 + 28_500_000 + 62_500_000 + 1_350_000_000 + 350_000_000)
  })
  it('biaya jabatan: 5% of gross, capped at Rp500.000 a month', () => {
    expect(jobCost(120_000_000, 12)).toBe(6_000_000)
    expect(jobCost(450_960_000, 12)).toBe(6_000_000)
    expect(jobCost(62_000_000, 4)).toBe(2_000_000)
    expect(jobCost(3_000_000, 12)).toBe(150_000)
  })
})

describe('last month (PMK 168/2023 worked examples)', () => {
  it('Tuan R, K/0, Rp10 jt x 12, pension Rp100 rb: December = Rp515.000 (PP 58/2023)', () => {
    const r = finalMonthTax({ status: 'K/0', grossYear: 120_000_000, pensionYear: 1_200_000, zakatYear: 0, months: 12, annualise: false, withheldBefore: 200_000 * 11 })
    expect(r).toMatchObject({ jobCost: 6_000_000, neto: 112_800_000, ptkp: 58_500_000, pkp: 54_300_000, taxYear: 2_715_000, toWithhold: 515_000 })
  })
  it('Tuan A, K/0, Rp450,96 jt: Rp14.595.000 in December, Rp64.715.000 for the year', () => {
    const r = finalMonthTax({ status: 'K/0', grossYear: 450_960_000, pensionYear: 1_200_000, zakatYear: 2_400_000, months: 12, annualise: false, withheldBefore: 50_120_000 })
    expect(r).toMatchObject({ neto: 441_360_000, pkp: 382_860_000, taxYear: 64_715_000, toWithhold: 14_595_000 })
  })
  it('Tuan B starts in September but was resident all year: no annualising, a refund of Rp2.975.000', () => {
    const r = finalMonthTax({ status: 'TK/0', grossYear: 62_000_000, pensionYear: 400_000, zakatYear: 0, months: 4, annualise: false, withheldBefore: 3_255_000 })
    expect(r).toMatchObject({ jobCost: 2_000_000, neto: 59_600_000, pkp: 5_600_000, taxYear: 280_000, toWithhold: -2_975_000 })
  })
  it('Tuan C becomes a resident in September: net income annualised, tax prorated 4/12, Rp580.000', () => {
    const r = finalMonthTax({ status: 'TK/0', grossYear: 62_000_000, pensionYear: 0, zakatYear: 3_100_000, months: 4, annualise: true, withheldBefore: 3_255_000 })
    expect(r).toMatchObject({ neto: 56_900_000, netoAnnualised: 170_700_000, pkp: 116_700_000, taxYear: 11_505_000, taxDue: 3_835_000, toWithhold: 580_000 })
  })
  it('Tuan D leaves in August (8 months): annualised 12/8, prorated 8/12, Rp1.200.000', () => {
    const r = finalMonthTax({ status: 'TK/0', grossYear: 140_000_000, pensionYear: 0, zakatYear: 0, months: 8, annualise: true, withheldBefore: 9_800_000 })
    expect(r).toMatchObject({ jobCost: 4_000_000, neto: 136_000_000, netoAnnualised: 204_000_000, pkp: 150_000_000, taxYear: 16_500_000, taxDue: 11_000_000, toWithhold: 1_200_000 })
  })
  it('Tuan B (K/3 pensioner example): income below PTKP means nil tax', () => {
    const r = finalMonthTax({ status: 'K/3', grossYear: 32_500_000, pensionYear: 0, zakatYear: 0, months: 12, annualise: false, withheldBefore: 0 })
    expect(r.pkp).toBe(0)
    expect(r.toWithhold).toBe(0)
  })
  it('taxable income is rounded down to whole thousands', () => {
    const r = finalMonthTax({ status: 'TK/0', grossYear: 100_000_555, pensionYear: 0, zakatYear: 0, months: 12, annualise: false, withheldBefore: 0 })
    expect(r.pkp % 1000).toBe(0)
    expect(r.pkp).toBe(Math.floor((100_000_555 - 5_000_000 - 54_000_000) / 1000) * 1000)
  })
})
