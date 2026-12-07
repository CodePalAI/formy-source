// Credit points (נקודות זיכוי) of an employee who is an Israeli resident, as
// the /tools/tax-credit-points-calculator page and its widget on
// /blog/form-101-explained count them: the resident points and the points for
// children, with the Form 101 items that claim them.
//
// Sources, read 2026-11-05:
// - The children's points: the Tax Authority's guide "מדריך הטבות במס להורים
//   עם ילדים קטנים", chapter "סיכום נקודות זיכוי ילדים לשנים 2026-2024" (page
//   updated 11.05.2026). CHILD_POINT_ROWS is its table, row by row.
// - The resident points: sections 34 and 36 of the Income Tax Ordinance (2
//   points, and a quarter for travel to work) and section 36א (half a point
//   more for a woman).
// - The value of a point: chapter ג of the Tax Authority's booklet "לוח עזר
//   לחישוב מס הכנסה ממשכורת ושכר עבודה" for 2026 (updated April 2026), 242 ₪
//   a month. The same booklet says the indexed amounts are not adjusted on
//   1 January of the tax years 2025 to 2027 (the Economic Efficiency Law of
//   26.12.2024).
// - The Form 101 items: part ח of Form 101 (0101/130, updated to 11.2025).
// - The page's notes on the points this module leaves out: the sections of
//   the Ordinance (Nevo, current version) and the Tax Authority's 2025 booklet
//   "דע זכויותיך" (page updated 05.07.2026).
//
// Points this module leaves out (new immigrants, discharged soldiers, combat
// reservists, degrees, a disabled child, a dependent spouse, alimony) depend on
// dates and documents the page sends the reader to the form or the assessing
// officer for.

export const CREDIT_POINTS_YEAR = 2026

export const CREDIT_POINTS_SOURCES = Object.freeze({
  childrenTable: 'https://www.gov.il/he/pages/tax-benefits-for-parents-with-small-children',
  childrenTableUpdated: '2026-05-11',
  booklet: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
  form101: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
  ordinance: 'https://www.nevo.co.il/law_html/law00/84255.htm',
  // "דע זכויותיך" 2025, for the new immigrants' 54 and 42 months.
  rightsBooklet: 'https://www.gov.il/BlobFolder/generalpage/income-tax-guide-knowyourright/he/Guides_IncomeTax_da-2025.pdf',
  readOn: '2026-11-05',
})

export const CREDIT_POINT_MONTHLY_VALUE = 242
export const CREDIT_POINT_ANNUAL_VALUE = CREDIT_POINT_MONTHLY_VALUE * 12

// 2 points for a resident and a quarter for travel to work; a woman has half a
// point more.
export const RESIDENT_POINTS = Object.freeze({ man: 2.25, woman: 2.75 })

// The age a child reaches during the tax year, as Form 101 counts it.
export const CHILD_AGE_BANDS = Object.freeze([
  Object.freeze({ key: 'born', label: 'נולדו בשנת המס' }),
  Object.freeze({ key: 'age1to2', label: 'גיל 1 עד 2' }),
  Object.freeze({ key: 'age3', label: 'גיל 3' }),
  Object.freeze({ key: 'age4to5', label: 'גיל 4 עד 5' }),
  Object.freeze({ key: 'age6to17', label: 'גיל 6 עד 17' }),
  Object.freeze({ key: 'age18', label: 'גיל 18' }),
])

// The Tax Authority's table, in its order. `who` repeats the row's own
// headings; `form101Items` are the part ח items where the parent lists the
// children.
export const CHILD_POINT_ROWS = Object.freeze({
  row1: Object.freeze({
    who: Object.freeze(['אישה נשואה', 'הורה החי בנפרד, ילדיו בחזקתו ומקבל את קצבת הילדים בגינם']),
    form101Items: Object.freeze([7]),
    points: Object.freeze({ born: 2.5, age1to2: 4.5, age3: 3.5, age4to5: 2.5, age6to17: 2, age18: 0.5 }),
  }),
  row2: Object.freeze({
    who: Object.freeze(['גבר נשוי', 'הורה החי בנפרד, ילדיו אינם בחזקתו או שאינו מקבל קצבת ילדים בגינם']),
    form101Items: Object.freeze([8]),
    points: Object.freeze({ born: 2.5, age1to2: 4.5, age3: 3.5, age4to5: 2.5, age6to17: 1, age18: 0 }),
  }),
  row3: Object.freeze({
    who: Object.freeze(['ילד להורה אחד']),
    form101Items: Object.freeze([7, 8]),
    points: Object.freeze({ born: 5, age1to2: 9, age3: 7, age4to5: 5, age6to17: 3, age18: 0.5 }),
  }),
})

// One more point for a parent with children under 19, and never more than one
// (the guide: "רק תוספת של 1 נ"ז לכל היותר").
export const EXTRA_POINT = Object.freeze({
  // Row 1, living separately: Form 101 item 6.
  separated: Object.freeze({ form101Item: 6, label: 'הורה במשפחה חד הורית החי בנפרד' }),
  // Row 2, living separately and sharing the children's upkeep: item 10.
  upkeep: Object.freeze({ form101Item: 10, label: 'השתתפות בכלכלת הילדים' }),
  // Row 3: item 9.
  onlyParent: Object.freeze({ form101Item: 9, label: 'הורה יחיד' }),
})

const MAX_CHILDREN_PER_BAND = 20

export function clampChildCount(value) {
  const count = Math.trunc(Number(value))
  if (!Number.isFinite(count) || count < 0) return 0
  return Math.min(count, MAX_CHILDREN_PER_BAND)
}

/**
 * The resident and children's points of one parent for the tax year.
 *
 * gender           'woman' or 'man'
 * row              'row1', 'row2' or 'row3' of the Tax Authority's table
 * children         counts by CHILD_AGE_BANDS key
 * separated        row 1 only: the parent lives separately, the children are
 *                  in their custody, they receive the child allowance and run
 *                  no joint household with another person (item 6)
 * sharesUpkeep     row 2 only: the parent lives separately and shares the
 *                  upkeep of children not in their custody (item 10)
 */
export function creditPoints({
  gender = 'woman',
  row = 'row1',
  children = {},
  separated = false,
  sharesUpkeep = false,
} = {}) {
  const residentPoints = RESIDENT_POINTS[gender] ?? RESIDENT_POINTS.woman
  const rowKey = Object.hasOwn(CHILD_POINT_ROWS, row) ? row : 'row1'
  const table = CHILD_POINT_ROWS[rowKey]

  const childLines = CHILD_AGE_BANDS
    .map(band => ({ ...band, count: clampChildCount(children?.[band.key]), perChild: table.points[band.key] }))
    .filter(line => line.count > 0)
    .map(line => ({ ...line, points: line.count * line.perChild }))
  const childCount = childLines.reduce((sum, line) => sum + line.count, 0)
  const childPoints = childLines.reduce((sum, line) => sum + line.points, 0)

  let extra = null
  if (childCount > 0) {
    if (rowKey === 'row3') extra = { key: 'onlyParent', ...EXTRA_POINT.onlyParent, points: 1 }
    else if (rowKey === 'row1' && separated) extra = { key: 'separated', ...EXTRA_POINT.separated, points: 1 }
    else if (rowKey === 'row2' && sharesUpkeep) extra = { key: 'upkeep', ...EXTRA_POINT.upkeep, points: 1 }
  }

  const total = residentPoints + childPoints + (extra ? extra.points : 0)
  return {
    row: rowKey,
    form101Items: table.form101Items,
    residentPoints,
    childLines,
    childCount,
    childPoints,
    extra,
    total,
    monthlyValue: total * CREDIT_POINT_MONTHLY_VALUE,
    annualValue: total * CREDIT_POINT_ANNUAL_VALUE,
  }
}

// The worked examples the page shows under "איך בדקנו את המחשבון". Each one is
// worked by hand from the table and the value of a point; the unit test checks
// that creditPoints() gives the same answer.
export const WORKED_CASES = Object.freeze([
  Object.freeze({
    id: 'married-mother',
    label: 'אישה נשואה, שני ילדים שימלאו להם 2 ו-8 ב-2026',
    input: Object.freeze({ gender: 'woman', row: 'row1', children: Object.freeze({ age1to2: 1, age6to17: 1 }) }),
    sum: '2.75 + 4.5 + 2',
    expected: Object.freeze({ total: 9.25, monthlyValue: 2238.5, annualValue: 26862 }),
  }),
  Object.freeze({
    id: 'married-father',
    label: 'גבר נשוי, אותם שני ילדים',
    input: Object.freeze({ gender: 'man', row: 'row2', children: Object.freeze({ age1to2: 1, age6to17: 1 }) }),
    sum: '2.25 + 4.5 + 1',
    expected: Object.freeze({ total: 7.75, monthlyValue: 1875.5, annualValue: 22506 }),
  }),
  Object.freeze({
    id: 'only-parent-mother',
    label: 'אם שהיא הורה יחיד, ילד אחד שימלאו לו 2 ב-2026',
    input: Object.freeze({ gender: 'woman', row: 'row3', children: Object.freeze({ age1to2: 1 }) }),
    sum: '2.75 + 9 + 1',
    expected: Object.freeze({ total: 12.75, monthlyValue: 3085.5, annualValue: 37026 }),
  }),
])

// Deterministic formatting (no Intl), so the server and the browser print the
// same text.
export function formatPoints(value) {
  const rounded = Math.round((Number(value) || 0) * 100) / 100
  return String(rounded)
}

export function formatShekels(value) {
  const amount = Math.round((Number(value) || 0) * 100) / 100
  const whole = Math.trunc(amount)
  const cents = Math.round((amount - whole) * 100)
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return cents ? `${grouped}.${String(cents).padStart(2, '0')}` : grouped
}
