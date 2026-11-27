import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { workflowJob, workflowStepCommand } from '../utils/workflow'

const workflow = readFileSync(resolve(__dirname, '../../../.github/workflows/deploy-prod.yml'), 'utf8')
const command = workflowStepCommand(workflowJob(workflow, 'smoke'), 'Sitemap smoke')
const python = command.split("<<'PY'\n")[1]?.split('\nPY')[0]
if (!python) throw new Error('Missing production sitemap smoke program')

type Row = { path: string, lastmod?: string }

function sitemapRows(): Row[] {
  const paths = [
    '/', '/pricing', '/templates', '/integrations',
    ...Array.from({ length: 31 }, (_, i) => `/features/fixture-${i}`),
    ...Array.from({ length: 8 }, (_, i) => `/solutions/fixture-${i}`),
    '/templates/product-feedback-feature-evaluation-survey-template',
    ...Array.from({ length: 74 }, (_, i) => `/templates/fixture-${i}`),
    '/templates/industries/real_estate_forms',
    '/templates/industries/human_resources_forms',
    ...Array.from({ length: 40 }, (_, i) => `/templates/industries/fixture-${i}`),
    '/integrations/how-to-integrate-google-sheets-with-your-form',
  ]
  return paths.map(path => ({ path, lastmod: '2026-01-01' }))
}

function smoke(rows: Row[]) {
  const directory = mkdtempSync(join(tmpdir(), 'formy-sitemap-smoke-'))
  try {
    const file = join(directory, 'sitemap.xml')
    writeFileSync(file, `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${
      rows.map(row => `<url><loc>https://formy.co.il${row.path}</loc>${
        row.lastmod === undefined ? '' : `<lastmod>${row.lastmod}</lastmod>`
      }</url>`).join('')
    }</urlset>`)
    return spawnSync('python3', ['-c', python!, file], { encoding: 'utf8' })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('production sitemap smoke uses truthful optional modification dates', () => {
  it('accepts unknown per-page dates without dropping those URLs', () => {
    const rows = sitemapRows()
    delete rows[rows.length - 1].lastmod
    const result = smoke(rows)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('1 unknown dates')
    expect(result.stdout).toContain(`${rows.length} URLs`)
  })

  it.each(['2026-01-02', '2026-01-02T12:30:45Z', '2026-01-02T12:30:45.123+02:00'])('accepts valid known dates: %s', (lastmod) => {
    const rows = sitemapRows()
    rows[0].lastmod = lastmod
    expect(smoke(rows).status).toBe(0)
  })

  it.each(['not-a-date', '2026-02-30', '20260101', '2026-01-02T12:30:45', '9999-01-01'])('rejects invalid or future dates: %s', (lastmod) => {
    const rows = sitemapRows()
    rows[0].lastmod = lastmod
    const result = smoke(rows)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('invalid sitemap lastmod')
  })

  it('still catches complete loss of known source dates', () => {
    const result = smoke(sitemapRows().map(({ path }) => ({ path })))
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('lost all known modification dates')
  })

  it('still requires important URLs', () => {
    const result = smoke(sitemapRows().filter(row => row.path !== '/pricing'))
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('missing required paths')
  })

  it('still enforces existing family coverage floors', () => {
    const result = smoke(sitemapRows().filter(row => row.path !== '/solutions/fixture-0'))
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('solution URLs: 7 < 8')
  })
})
