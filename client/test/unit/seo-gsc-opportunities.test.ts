import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const scriptPath = resolve(clientRoot, 'scripts/seo-gsc-opportunities.mjs')

describe('GSC opportunity triage', () => {
  it('tracks Form 101 query families without suggesting a competing solution page', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'formy-gsc-'))
    const csvPath = join(tempDir, 'queries.csv')

    try {
      writeFileSync(csvPath, [
        'Top queries,Clicks,Impressions,CTR,Position',
        'טופס 101,0,100,0%,42',
        'טופס 101 דיגיטלי,0,100,0%,42',
        'טופס 101 להדפסה,0,100,0%,42',
        'טופס 101 להורדה,0,100,0%,42',
        'טופס 101 2026,0,100,0%,42',
        'טופס 101 רשות המסים,0,100,0%,42',
        'טופס 101 עובד חדש,0,100,0%,42',
        'טופס 101 פנסיה,0,100,0%,42',
        'מסמכים לטופס 101,0,100,0%,42',
        'עדכון טופס 101,0,100,0%,42',
        'טופס 101 תיאום מס,0,100,0%,42',
        'לא הגשתי טופס 101,0,100,0%,42',
        'איך למלא טופס 101,0,100,0%,42',
      ].join('\n'), 'utf8')

      const output = execFileSync(process.execPath, [
        scriptPath,
        '--queries', csvPath,
        '--min-impressions', '1',
        '--top', '20',
      ], { cwd: clientRoot, encoding: 'utf8' })

      expect(output).toContain('intent:form-101-core')
      expect(output).toContain('intent:form-101-digital')
      expect(output).toContain('intent:form-101-print')
      expect(output).toContain('intent:form-101-2026')
      expect(output).toContain('intent:form-101-official-source')
      expect(output).toContain('intent:form-101-new-employee')
      expect(output).toContain('intent:form-101-pension')
      expect(output).toContain('intent:form-101-attachments')
      expect(output).toContain('intent:form-101-update-details')
      expect(output).toContain('intent:form-101-tax-benefits')
      expect(output).toContain('intent:form-101-not-submitted')
      expect(output).toContain('intent:form-101-how-to-fill')
      expect(output).toContain('canonical:/templates/form-101')
      expect(output).toContain('guide-only-if-demand-outgrows-template')
      expect(output).toContain('keep-current-year-intent-on-template')
      expect(output).toContain('cite-official-source-without-creating-gov-clone')
      expect(output).toContain('employee-onboarding-intent')
      expect(output).toContain('pension-recipient-intent')
      expect(output).toContain('attachments-intent')
      expect(output).toContain('mid-year-update-intent')
      expect(output).toContain('tax-benefits-intent')
      expect(output).toContain('late-or-missing-submission-intent')

      const form101Rows = output.split('\n').filter((line) => line.includes('טופס 101'))
      expect(form101Rows.length).toBe(13)
      for (const row of form101Rows) {
        expect(row).not.toContain('new-solution-page')
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('routes fresh exact-intent clusters to existing canonical pages', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'formy-gsc-'))
    const csvPath = join(tempDir, 'queries.csv')

    try {
      writeFileSync(csvPath, [
        'Top queries,Clicks,Impressions,CTR,Position',
        'טופס חכם,0,40,0%,42',
        'בניית טופס חכם,0,30,0%,42',
        'חתימה דיגיטלית חינם,0,30,0%,42',
        'חתימה על pdf,0,25,0%,42',
        'טפסי שירות לקוחות,0,30,0%,42',
        'טופס תלונות לקוחות,1,25,4%,18',
        'טופס בקשת חופשה,0,25,0%,42',
      ].join('\n'), 'utf8')

      const output = execFileSync(process.execPath, [
        scriptPath,
        '--queries', csvPath,
        '--min-impressions', '1',
        '--top', '10',
      ], { cwd: clientRoot, encoding: 'utf8' })

      expect(output).toContain('intent:smart-form-builder')
      expect(output).toContain('canonical:/features/ai-form-builder')
      expect(output).toContain('intent:digital-signature-feature')
      expect(output).toContain('canonical:/features/digital-signature')
      expect(output).toContain('intent:customer-service-solution')
      expect(output).toContain('canonical:/solutions/customer-service-forms')
      expect(output).toContain('intent:customer-complaint-template')
      expect(output).toContain('canonical:/templates/customer-complaint-form-template')
      expect(output).toContain('intent:leave-request-template')
      expect(output).toContain('canonical:/templates/leave-request-form-template')

      const canonicalRows = output.split('\n').filter((line) => (
        line.includes('טופס חכם') ||
        line.includes('בניית טופס חכם') ||
        line.includes('חתימה דיגיטלית חינם') ||
        line.includes('חתימה על pdf') ||
        line.includes('טפסי שירות לקוחות') ||
        line.includes('טופס תלונות לקוחות') ||
        line.includes('טופס בקשת חופשה')
      ))
      expect(canonicalRows.length).toBe(7)
      for (const row of canonicalRows) {
        expect(row).not.toContain('new-solution-page')
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('routes broader complaint and absence clusters to the pages that own them', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'formy-gsc-'))
    const csvPath = join(tempDir, 'queries.csv')

    try {
      writeFileSync(csvPath, [
        'Top queries,Clicks,Impressions,CTR,Position',
        'טפסי תלונות,0,30,0%,42',
        'דיווח היעדרות,0,30,0%,42',
      ].join('\n'), 'utf8')

      const output = execFileSync(process.execPath, [
        scriptPath,
        '--queries', csvPath,
        '--min-impressions', '1',
        '--top', '10',
      ], { cwd: clientRoot, encoding: 'utf8' })

      expect(output).toContain('intent:complaint-forms-solution')
      expect(output).toContain('canonical:/solutions/customer-service-forms')
      expect(output).toContain('intent:absence-reporting-type-hub')
      expect(output).toContain('canonical:/templates/types/absence_reporting_forms')

      const clusterRows = output.split('\n').filter((line) => (
        line.includes('טפסי תלונות') ||
        line.includes('דיווח היעדרות')
      ))
      expect(clusterRows.length).toBe(2)
      for (const row of clusterRows) {
        expect(row).not.toContain('new-solution-page')
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('routes updated page-impression clusters to existing pages', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'formy-gsc-'))
    const csvPath = join(tempDir, 'queries.csv')

    try {
      writeFileSync(csvPath, [
        'Top queries,Clicks,Impressions,CTR,Position',
        'טופס הזמנת רכש,1,5,20%,8',
        'טפסי בתי מרקחת,1,4,25%,10',
        'דיווח היעדרות תלמידים,1,4,25%,10',
        'טופס הערכת עובדים,0,18,0%,30',
        'אישור הורים לטיול,0,9,0%,30',
        'סקר משוב לקוחות,0,9,0%,30',
        'סקר שביעות רצון עובדים,0,7,0%,30',
        'חידוש מרשם,0,7,0%,30',
      ].join('\n'), 'utf8')

      const output = execFileSync(process.execPath, [
        scriptPath,
        '--queries', csvPath,
        '--min-impressions', '1',
        '--top', '12',
      ], { cwd: clientRoot, encoding: 'utf8' })

      expect(output).toContain('intent:purchase-order-template')
      expect(output).toContain('canonical:/templates/purchase-order-form-template')
      expect(output).toContain('intent:pharmacy-industry-hub')
      expect(output).toContain('canonical:/templates/industries/pharmacy_forms')
      expect(output).toContain('intent:student-absence-schools-solution')
      expect(output).toContain('canonical:/solutions/forms-for-schools')
      expect(output).toContain('intent:performance-evaluation-template')
      expect(output).toContain('canonical:/templates/performance-evaluation-form-template')
      expect(output).toContain('intent:field-trip-permission-template')
      expect(output).toContain('canonical:/templates/field-trip-permission-slip-form-template')
      expect(output).toContain('intent:customer-feedback-survey-template')
      expect(output).toContain('canonical:/templates/customer-feedback-and-survey-form-template')
      expect(output).toContain('intent:employee-feedback-survey-template')
      expect(output).toContain('canonical:/templates/employee-feedback-and-satisfaction-survey-template')
      expect(output).toContain('intent:prescription-refill-template')
      expect(output).toContain('canonical:/templates/prescription-refill-request-form-template')

      const canonicalRows = output.split('\n').filter((line) => (
        line.includes('טופס הזמנת רכש') ||
        line.includes('טפסי בתי מרקחת') ||
        line.includes('דיווח היעדרות תלמידים') ||
        line.includes('טופס הערכת עובדים') ||
        line.includes('אישור הורים לטיול') ||
        line.includes('סקר משוב לקוחות') ||
        line.includes('סקר שביעות רצון עובדים') ||
        line.includes('חידוש מרשם')
      ))
      expect(canonicalRows.length).toBe(8)
      for (const row of canonicalRows) {
        expect(row).not.toContain('new-solution-page')
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('classifies updated Pages-tab winners by URL family', () => {
    const tempDir = mkdtempSync(join(tmpdir(), 'formy-gsc-'))
    const csvPath = join(tempDir, 'pages.csv')

    try {
      writeFileSync(csvPath, [
        'Top pages,Clicks,Impressions,CTR,Position',
        'https://formy.co.il/templates/purchase-order-form-template,1,5,20%,12',
        'https://formy.co.il/templates/industries/student_absence_reporting_form,1,2,50%,12',
        'https://formy.co.il/templates/industries/pharmacy_forms,1,1,100%,12',
        'https://formy.co.il/templates/performance-evaluation-form-template,0,18,0%,35',
        'https://formy.co.il/features/ai-form-builder,0,15,0%,35',
      ].join('\n'), 'utf8')

      const output = execFileSync(process.execPath, [
        scriptPath,
        '--pages', csvPath,
        '--min-impressions', '1',
        '--top', '10',
      ], { cwd: clientRoot, encoding: 'utf8' })

      expect(output).toContain('/templates/purchase-order-form-template')
      expect(output).toContain('/templates/industries/student_absence_reporting_form')
      expect(output).toContain('/templates/industries/pharmacy_forms')
      expect(output).toContain('/templates/performance-evaluation-form-template')
      expect(output).toContain('/features/ai-form-builder')
      expect(output).toContain('family:template')
      expect(output).toContain('family:industry')
      expect(output).toContain('family:ai-builder')
    } finally {
      rmSync(tempDir, { recursive: true, force: true })
    }
  })
})