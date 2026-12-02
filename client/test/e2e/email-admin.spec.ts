import { expect, test as base, type APIRequestContext, type APIResponse, type BrowserContext, type Locator, type Page } from '@playwright/test'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const labels = he.admin.backoffice
const seededUser = { email: 'e2e@example.test', password: 'Abcd@1234', remember: false }

function assignedUrl(value: string | undefined, name: string) {
  if (!value) throw new Error(`${name} must name the assigned isolated stack`)
  const url = new URL(value)
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must use an explicitly assigned loopback HTTP URL`)
  }
  return url.origin
}

type EmailSession = {
  api: APIRequestContext
  state: Awaited<ReturnType<BrowserContext['storageState']>>
  capture: (response: Pick<APIResponse, 'ok' | 'url' | 'json'>) => void
}

const test = base.extend<{ emailQuota: void }, { emailSession: EmailSession }>({
  emailSession: [async ({ browser, playwright }, use) => {
    if (process.env.FORMY_EMAIL_E2E_SAFE !== 'log-transport-verified') {
      throw new Error('Verify the isolated API database and effective log mail transport, then set FORMY_EMAIL_E2E_SAFE=log-transport-verified. These tests send mail.')
    }
    const ui = assignedUrl(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL')
    const apiUrl = assignedUrl(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')
    const context = await browser.newContext({ baseURL: ui })
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      return [ui, apiUrl].includes(url.origin) || !['http:', 'https:'].includes(url.protocol) ? route.continue() : route.abort('blockedbyclient')
    })
    const page = await context.newPage()
    await page.goto('/login')
    const email = page.locator('input[name="email"]')
    const form = page.locator('form').filter({ has: email })
    await expect(form).toHaveAttribute('aria-busy', 'false', { timeout: 60_000 })
    const consent = page.getByRole('button', { name: 'הכרחיות בלבד', exact: true })
    if (await consent.isVisible()) await consent.click()
    await email.fill(seededUser.email)
    await page.locator('input[name="password"]').fill(seededUser.password)
    const login = page.waitForResponse(response => response.url() === `${apiUrl}/login` && response.request().method() === 'POST')
    await form.locator('button[type="submit"]').click()
    const response = await login
    expect(response.ok(), await response.text()).toBeTruthy()
    const { token } = await response.json()
    await expect(page).toHaveURL(/\/home$/, { timeout: 30_000 })
    const api = await playwright.request.newContext({
      baseURL: apiUrl,
      extraHTTPHeaders: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    })
    const endpoints = ['email-broadcasts', 'email-automations', 'email-segments', 'email-templates', 'email-suppressions']
    const owned = new Map(endpoints.map(endpoint => [endpoint, new Set<string>()]))
    const tracking: Promise<void>[] = []
    const failures: unknown[] = []
    const remember = async (response: Pick<APIResponse, 'ok' | 'url' | 'json'>) => {
      const url = new URL(response.url())
      const endpoint = url.pathname.match(/^\/admin\/(email-broadcasts|email-automations|email-segments|email-templates|email-suppressions)\/?$/)?.[1]
      if (!response.ok() || url.origin !== apiUrl || !endpoint) return
      const body: unknown = await response.json()
      if (!body || typeof body !== 'object') throw new Error(`Missing created fixture at ${url.pathname}`)
      const record = 'data' in body && body.data && typeof body.data === 'object' ? body.data : body
      const id = endpoint === 'email-suppressions'
        ? ('id' in record ? record.id : null)
        : ('uuid' in record ? record.uuid : null)
      if (typeof id !== 'string' && typeof id !== 'number') throw new Error(`Missing created fixture identifier at ${url.pathname}`)
      owned.get(endpoint)!.add(String(id))
    }
    const post = api.post.bind(api)
    api.post = async (url, options) => {
      const response = await post(url, options)
      await remember(response)
      return response
    }
    const capture: EmailSession['capture'] = response => {
      tracking.push(remember(response).catch(error => { failures.push(error) }))
    }
    const state = await context.storageState()
    await context.close()
    try {
      await use({ api, state, capture })
    } finally {
      await Promise.all(tracking)
      for (const [endpoint, ids] of owned) {
        for (const id of ids) {
          try {
            const quota = await api.get('/admin/email-broadcasts/options')
            if (quota.status() === 429 || Number(quota.headers()['x-ratelimit-remaining']) < 5) {
              await new Promise(resolve => setTimeout(resolve, (Number(quota.headers()['retry-after'] || 60) + 1) * 1000))
            }
            const path = `/admin/${endpoint}/${encodeURIComponent(id)}`
            if (endpoint === 'email-broadcasts') {
              const current = await api.get(path)
              if (current.ok()) {
                const value = await current.json()
                if ((value.data ?? value).status === 'sending') {
                  const stopped = await post(`${path}/transition`, { data: { action: 'stop' } })
                  expect(stopped.ok(), await stopped.text()).toBeTruthy()
                }
              } else if (current.status() !== 404) throw new Error(`Fixture read failed: ${current.status()} ${path}`)
            }
            const removed = await api.delete(path)
            expect([200, 204, 404], `${removed.status()} ${path}: ${await removed.text()}`).toContain(removed.status())
          } catch (error) { failures.push(error) }
        }
      }
      await api.dispose()
      if (failures.length) throw new AggregateError(failures, 'Email test fixture tracking or cleanup failed')
    }
  }, { scope: 'worker', timeout: 240_000 }],
  storageState: ({ emailSession }, use) => use(emailSession.state),
  emailQuota: [async ({ emailSession }, use) => {
    let response = await emailSession.api.get('/admin/email-broadcasts/options')
    const remaining = Number(response.headers()['x-ratelimit-remaining'])
    if (response.status() === 429 || (response.ok() && remaining < 40)) {
      // Reserve a workflow within the separate global-admin request budget.
      const delay = Number(response.headers()['retry-after'] || 60)
      await new Promise(resolve => setTimeout(resolve, (delay + 1) * 1000))
      response = await emailSession.api.get('/admin/email-broadcasts/options')
    }
    expect(response.ok(), await response.text()).toBeTruthy()
    expect(Number(response.headers()['x-ratelimit-remaining'])).toBeGreaterThanOrEqual(40)
    await use()
  }, { auto: true, timeout: 70_000 }],
})

test.setTimeout(90_000)
test.use({ actionTimeout: 15_000 })
test.beforeEach(async ({ context, page, emailSession }) => {
  const allowed = [assignedUrl(process.env.PLAYWRIGHT_BASE_URL, 'PLAYWRIGHT_BASE_URL'), assignedUrl(process.env.PLAYWRIGHT_API_BASE_URL, 'PLAYWRIGHT_API_BASE_URL')]
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    return allowed.includes(url.origin) || !['http:', 'https:'].includes(url.protocol) ? route.continue() : route.abort('blockedbyclient')
  })
  page.on('response', response => {
    if (response.request().method() === 'POST') emailSession.capture(response)
  })
})

async function choose(page: Page, control: Locator, label: string | RegExp, { multiple = false } = {}) {
  await control.click()
  const contentId = await control.getAttribute('aria-controls')
  expect(contentId).toBeTruthy()
  const content = page.locator(`[id="${contentId}"]`)
  await content.getByRole('option', { name: label, exact: true }).click()
  if (multiple) await page.keyboard.press('Escape')
  await expect(control).toHaveAttribute('aria-expanded', 'false')
  await expect(content).toBeHidden()
}

async function createTemplate(api: APIRequestContext, overrides: Record<string, unknown> = {}) {
  const response = await api.post('/admin/email-templates', {
    data: {
      key: `e2e.${randomUUID()}`,
      name: 'תבנית בדיקה מקומית',
      category: 'lifecycle',
      trigger_key: 'user.registered',
      body_format: 'blocks',
      default_locale: 'he',
      from_name: 'Formy local',
      from_email: 'local@example.test',
      reply_to: 'reply@example.test',
      content: {
        he: {
          subject: 'בדיקת מערכת הדואר',
          preheader: 'נשלח ליומן המקומי בלבד',
          blocks: [
            { type: 'paragraph', text: 'שלום {{ user.first_name }}' },
            { type: 'button', text: 'הסרה מהדיוור', url: '{{ unsubscribe_url }}' },
          ],
        },
      },
      ...overrides,
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return response.json()
}

async function publishTemplate(api: APIRequestContext, uuid: string) {
  const response = await api.patch(`/admin/email-templates/${uuid}/status`, { data: { status: 'active' } })
  expect(response.ok(), await response.text()).toBeTruthy()
}

type CohortPerson = { id: number, name: string, email: string }
type CohortKey = 'eligible' | 'opted_out' | 'blocked' | 'creator' | 'teammate' | 'deleted_form' | 'partial_form'
function cohortFixtures(): Record<CohortKey, CohortPerson> {
  const path = process.env.FORMY_EMAIL_E2E_FIXTURES
  if (!path) throw new Error('FORMY_EMAIL_E2E_FIXTURES must point to the owned synthetic fixture manifest')
  const manifest: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (!manifest || typeof manifest !== 'object' || !('users' in manifest) || !('prefix' in manifest)
    || typeof manifest.prefix !== 'string' || !manifest.users || typeof manifest.users !== 'object') {
    throw new Error('Invalid email workbench fixture manifest')
  }
  const users = manifest.users as Record<string, unknown>
  const prefix = manifest.prefix
  const person = (key: CohortKey): CohortPerson => {
    const value = users[key]
    if (!value || typeof value !== 'object' || !('id' in value) || !('name' in value) || !('email' in value)
      || typeof value.id !== 'number' || !Number.isInteger(value.id) || value.id < 1
      || typeof value.name !== 'string' || typeof value.email !== 'string'
      || !value.email.startsWith(prefix) || !value.email.endsWith('@example.test')) {
      throw new Error(`Invalid or non-synthetic fixture: ${key}`)
    }
    return { id: value.id, name: value.name, email: value.email }
  }
  return {
    eligible: person('eligible'), opted_out: person('opted_out'), blocked: person('blocked'),
    creator: person('creator'), teammate: person('teammate'), deleted_form: person('deleted_form'), partial_form: person('partial_form'),
  }
}

async function ownedCampaign(api: APIRequestContext, templateKey: string, people: CohortPerson[], overrides: Record<string, unknown> = {}) {
  const response = await api.post('/admin/email-broadcasts', {
    data: {
      name: `בדיקת שליחה ${randomUUID().slice(0, 8)}`,
      template_key: templateKey,
      audience_filter: { all: [{ key: 'user_ids', value: people.map(person => person.id) }] },
      throttle_per_minute: 60,
      ...overrides,
    },
  })
  expect(response.ok(), await response.text()).toBeTruthy()
  return response.json()
}

async function approveVisibleReview(page: Page, uuid: string) {
  await expect(page.getByTestId('broadcast-review-ready')).toBeVisible()
  await expect(page.getByTestId('broadcast-review-confirm')).toBeDisabled()
  await page.getByRole('checkbox', { name: labels.email_workbench.approval_acknowledgement, exact: true }).check()
  const sent = page.waitForResponse(response => response.url().endsWith(`/admin/email-broadcasts/${uuid}/transition`) && response.request().method() === 'POST')
  await page.getByTestId('broadcast-review-confirm').click()
  const response = await sent
  expect(response.ok(), await response.text()).toBeTruthy()
  expect(response.request().postDataJSON().review_fingerprint).toMatch(/^[a-f0-9]{64}$/)
  return response.json()
}

async function downloadCsv(page: Page, control: Locator) {
  const pending = page.waitForEvent('download')
  await control.click()
  const download = await pending
  const path = await download.path()
  if (!path) throw new Error('The CSV download did not produce a readable file')
  const content = readFileSync(path, 'utf8')
  await download.delete()
  return content
}

async function healthyPage(page: Page, soft = false) {
  const check = expect.configure({ soft })
  await check(page.getByRole('heading', { name: 'הלשונית לא נטענה', exact: true })).toHaveCount(0)
  if (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth > 1)) {
    const overflow = await page.evaluate(() => Array.from(document.body.querySelectorAll('*'))
      .map(element => {
        const bounds = element.getBoundingClientRect()
        const style = getComputedStyle(element)
        return {
          tag: element.tagName, class: element.getAttribute('class'), testid: element.getAttribute('data-testid'),
          left: bounds.left, right: bounds.right, width: bounds.width,
          display: style.display, minWidth: style.minWidth, grid: style.gridTemplateColumns,
        }
      })
      .filter(element => element.width > 0 && (element.left < -1 || element.right > innerWidth + 1))
      .slice(0, 50))
    await test.info().attach('layout-overflow.json', { body: JSON.stringify(overflow, null, 2), contentType: 'application/json' })
  }
  await check.poll(() => page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  )).toBeLessThanOrEqual(1)
}

async function captureFinishFix(page: Page, name: string, region?: Locator) {
  if (process.env.FORMY_EMAIL_CAPTURE !== '1') return
  const directory = resolve('../.impeccable/review')
  await mkdir(directory, { recursive: true })
  await page.evaluate(async () => { await document.fonts.ready })
  if (region) await region.screenshot({ path: resolve(directory, `${name}.png`), animations: 'disabled' })
  else {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: resolve(directory, `${name}.png`), fullPage: true, animations: 'disabled' })
  }
}

async function navigateSection(page: Page, route: string) {
  let link = page.locator(`a[href="${route}"]:visible`).first()
  if (await link.count() === 0) {
    await page.locator('a[href="/admin/emails"]:visible').first().click()
    if (route.endsWith('/new')) {
      await page.locator(`a[href="${route.slice(0, -4)}"]:visible`).first().click()
    }
    link = page.locator(`a[href="${route}"]:visible`).first()
  }
  await link.click()
  await expect(page).toHaveURL(new RegExp(`${route}$`))
}

test('automation trigger filter renders, selects, and returns to all triggers', async ({ page, emailSession }) => {
  const response = await emailSession.api.get('/admin/email-automations/options')
  expect(response.ok()).toBeTruthy()
  const { triggers } = await response.json()
  await page.goto('/admin/emails/automations')
  const control = page.getByTestId('automations-trigger')
  await expect(control).toBeVisible()
  await choose(page, control, triggers[0].label)
  await expect.poll(() => new URL(page.url()).searchParams.get('trigger')).toBe(triggers[0].key)
  await choose(page, control, labels.email_automations.trigger_all)
  await expect.poll(() => new URL(page.url()).searchParams.has('trigger')).toBe(false)
})

test('existing template content loads as an editable draft', async ({ page, emailSession }) => {
  const response = await emailSession.api.get('/admin/email-templates', { params: { per_page: 100 } })
  expect(response.ok()).toBeTruthy()
  const { data: templates } = await response.json()
  const template = templates.find((row: { key: string }) => row.key === 'lifecycle.user-registered')
  expect(template, 'Import the shipped email definitions into the isolated stack first').toBeTruthy()
  await page.goto(`/admin/emails/templates/${template.uuid}`)
  const subject = page.getByTestId('template-subject')
  await expect(subject).toBeVisible()
  await expect(subject).not.toHaveValue('')
  await subject.fill('טיוטה מקומית שלא נשמרה')
  await expect(page.getByTestId('template-dirty')).toBeVisible()
  await page.getByRole('tab', { name: labels.email_templates.tab_settings }).click()
  await choose(page, page.getByTestId('template-trigger'), labels.email_templates.manual_trigger)
  await expect(page.getByTestId('template-trigger')).toContainText(labels.email_templates.manual_trigger)
  page.once('dialog', dialog => dialog.dismiss())
  await page.locator('a[href="/admin/emails"]:visible').first().click()
  await expect(page).toHaveURL(new RegExp(`/templates/${template.uuid}$`))
  await expect(subject).toHaveValue('טיוטה מקומית שלא נשמרה')
  page.once('dialog', dialog => dialog.accept())
  await page.locator('a[href="/admin/emails"]:visible').first().click()
  await expect(page).toHaveURL(/\/admin\/emails$/)
})

test('new broadcast exposes its ad-hoc audience without a select runtime error', async ({ page }) => {
  await page.goto('/admin/emails/broadcasts/new')
  const segment = page.getByTestId('broadcast-segment')
  await expect(segment).toBeVisible()
  await choose(page, segment, labels.email_broadcasts.segment_none)
  await expect(page.getByTestId('broadcast-filter-builder')).toBeVisible()
  await page.getByTestId('broadcast-add-clause').click()
  await expect(page.getByTestId('broadcast-clause-0')).toBeVisible()
})

test('broadcast polling preserves edits and sending requires the saved version', async ({ page, emailSession }) => {
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const payload = {
    name: 'קמפיין מקומי',
    template_key: template.key,
    audience_filter: { all: [] },
    throttle_per_minute: 60,
    context: { announcement: { title: 'API-authored campaign content' } },
  }
  const response = await emailSession.api.post('/admin/email-broadcasts', { data: payload })
  expect(response.ok(), await response.text()).toBeTruthy()
  const broadcast = await response.json()
  await page.goto(`/admin/emails/broadcasts/${broadcast.uuid}`)
  const name = page.getByTestId('broadcast-name')
  await expect(name).toHaveValue(payload.name)
  await name.fill('שינויים שלא נשמרו')
  await expect(page.getByTestId('broadcast-dirty')).toBeVisible()
  await expect(page.getByTestId('broadcast-action-send')).toBeDisabled()
  await page.getByTestId('broadcast-test-email').fill(seededUser.email)
  await expect(page.getByTestId('broadcast-test-send')).toBeDisabled()
  await page.getByTestId('broadcast-scheduled-at').fill('2030-01-01T10:00')
  await expect(page.getByTestId('broadcast-schedule')).toBeDisabled()

  const polled = page.waitForResponse(
    response => response.url().endsWith(`/admin/email-broadcasts/${broadcast.uuid}`) && response.request().method() === 'GET',
    { timeout: 25_000 },
  )
  const changed = await emailSession.api.put(`/admin/email-broadcasts/${broadcast.uuid}`, {
    data: { ...payload, description: 'עדכון מקביל בשרת' },
  })
  expect(changed.ok(), await changed.text()).toBeTruthy()
  await polled
  await expect(name).toHaveValue('שינויים שלא נשמרו')
  const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/email-broadcasts/${broadcast.uuid}`))
  await page.getByTestId('broadcast-save').click()
  const savedResponse = await saved
  expect(savedResponse.ok(), await savedResponse.text()).toBeTruthy()
  expect((await savedResponse.json()).context).toEqual(payload.context)
  await expect(page.getByTestId('broadcast-dirty')).toBeHidden()
  await expect(page.getByTestId('broadcast-action-send')).toBeEnabled()
  await healthyPage(page)
})

test('a completed local campaign keeps recipient filters usable when no recipients match', async ({ page, emailSession }) => {
  const person = cohortFixtures().eligible
  const template = await createTemplate(emailSession.api, { category: 'transactional' })
  await publishTemplate(emailSession.api, template.uuid)
  const created = await emailSession.api.post('/admin/email-broadcasts', {
    data: {
      name: 'בדיקת מסנני נמענים מקומית',
      template_key: template.key,
      audience_filter: { all: [{ key: 'user_ids', value: [person.id] }] },
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const campaign = await created.json()
  const reviewed = await emailSession.api.post(`/admin/email-broadcasts/${campaign.uuid}/review`, { data: { action: 'send' } })
  expect(reviewed.ok(), await reviewed.text()).toBeTruthy()
  const approval = await reviewed.json()
  expect(approval.can_proceed).toBe(true)
  const sent = await emailSession.api.post(`/admin/email-broadcasts/${campaign.uuid}/transition`, {
    data: { action: 'send', review_fingerprint: approval.fingerprint },
  })
  expect(sent.ok(), await sent.text()).toBeTruthy()
  expect(await sent.json()).toMatchObject({ status: 'sent', total_recipients: 1, sent_count: 1 })

  await page.goto(`/admin/emails/broadcasts/${campaign.uuid}`)
  await expect(page.getByTestId('broadcast-name')).toBeDisabled()
  const section = page.getByTestId('broadcast-recipients')
  await expect(section.getByRole('listitem')).toHaveCount(1)
  const status = page.getByTestId('broadcast-recipient-status')
  await choose(page, status, labels.email_broadcasts.recipient_status.failed)
  await expect(status).toBeVisible()
  await expect(section.getByRole('listitem')).toHaveCount(0)
  await expect(page.getByTestId('broadcast-recipients-empty')).toHaveText(labels.email_broadcasts.recipients_empty)
  const emptyCsv = await downloadCsv(page, page.getByTestId('broadcast-recipients-export'))
  expect(emptyCsv.trim().split(/\r?\n/)).toHaveLength(1)
  await choose(page, status, labels.email_broadcasts.status_all)
  await expect(section.getByRole('listitem')).toHaveCount(1)
  const csv = await downloadCsv(page, page.getByTestId('broadcast-recipients-export'))
  expect(csv).toMatch(/^\uFEFF/)
  expect(csv.trim().split(/\r?\n/)).toHaveLength(2)
  expect(csv).toContain(person.email)

  const recipientsPath = (url: URL) => url.pathname === `/admin/email-broadcasts/${campaign.uuid}/recipients`
  await page.route(recipientsPath, route => route.fulfill({
    status: 503,
    json: { message: 'Controlled recipient load failure' },
  }))
  await page.getByTestId('broadcast-recipients-refresh').click()
  await expect(page.getByTestId('broadcast-recipients-error')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('broadcast-recipients-empty')).toBeHidden()
  await page.unroute(recipientsPath)
  await section.getByRole('button', { name: labels.list.retry, exact: true }).click()
  await expect(page.getByTestId('broadcast-recipients-error')).toBeHidden()
  await expect(section.getByRole('listitem')).toHaveCount(1)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(status).toBeVisible()
  await healthyPage(page)
})

test('a campaign round-trips between saved and ad-hoc audiences without stale previews', async ({ page, emailSession }) => {
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const createdSegment = await emailSession.api.post('/admin/email-segments', {
    data: {
      key: `e2e.${randomUUID()}`,
      name: `קהל שמור ${randomUUID().slice(0, 8)}`,
      filter: { all: [{ key: 'user_ids', value: [1] }] },
    },
  })
  expect(createdSegment.ok(), await createdSegment.text()).toBeTruthy()
  const segment = await createdSegment.json()
  await page.goto('/admin/emails/broadcasts/new')
  await page.getByTestId('broadcast-name').fill('קמפיין עם קהל מתחלף')
  await choose(page, page.getByTestId('broadcast-template'), `${template.name} (${template.key})`)
  await choose(page, page.getByTestId('broadcast-segment'), new RegExp(`^${segment.name}`))
  await expect(page.getByTestId('broadcast-filter-builder')).toBeHidden()
  const created = page.waitForResponse(response => response.url().endsWith('/admin/email-broadcasts') && response.request().method() === 'POST')
  await page.getByTestId('broadcast-save').click()
  const createdResponse = await created
  expect(createdResponse.ok(), await createdResponse.text()).toBeTruthy()
  expect(createdResponse.request().postDataJSON().segment_uuid).toBe(segment.uuid)
  const campaign = await createdResponse.json()
  await expect(page).toHaveURL(new RegExp(`/broadcasts/${campaign.uuid}$`))
  await expect(page.getByTestId('broadcast-filter-builder')).toBeHidden()

  await choose(page, page.getByTestId('broadcast-segment'), labels.email_broadcasts.segment_none)
  await page.getByTestId('broadcast-add-clause').click()
  await choose(page, page.getByTestId('broadcast-clause-field-0'), labels.email_broadcasts.audience_fields.user_ids)
  await page.getByTestId('broadcast-clause-0').getByRole('textbox').fill('1')
  const updated = page.waitForResponse(response => response.url().endsWith(`/email-broadcasts/${campaign.uuid}`) && response.request().method() === 'PUT')
  await page.getByTestId('broadcast-save').click()
  const updatedResponse = await updated
  expect(updatedResponse.ok(), await updatedResponse.text()).toBeTruthy()
  expect(updatedResponse.request().postDataJSON()).toMatchObject({
    segment_uuid: null,
    audience_filter: { all: [{ key: 'user_ids', value: [1] }] },
  })
  await expect(page.getByTestId('broadcast-clause-0').getByRole('textbox')).toHaveValue('1')
  await page.getByTestId('broadcast-preview-refresh').click()
  await expect(page.getByTestId('broadcast-preview-count')).not.toHaveText('—')

  await choose(page, page.getByTestId('broadcast-segment'), new RegExp(`^${segment.name}`))
  await expect(page.getByTestId('broadcast-filter-builder')).toBeHidden()
  await expect(page.getByTestId('broadcast-preview-count')).toBeHidden()
  const previewed = page.waitForResponse(response => response.url().endsWith('/admin/email-broadcasts/preview') && response.request().method() === 'POST')
  await page.getByTestId('broadcast-preview-refresh').click()
  const previewResponse = await previewed
  expect(previewResponse.ok(), await previewResponse.text()).toBeTruthy()
  expect(previewResponse.request().postDataJSON()).toMatchObject({ template_key: template.key, segment_uuid: segment.uuid, page: 1, per_page: 10 })
  expect(previewResponse.request().postDataJSON()).not.toHaveProperty('filter')
  const savedAgain = page.waitForResponse(response => response.url().endsWith(`/email-broadcasts/${campaign.uuid}`) && response.request().method() === 'PUT')
  await page.getByTestId('broadcast-save').click()
  expect((await savedAgain).ok()).toBeTruthy()
  await expect(page.getByTestId('broadcast-dirty')).toBeHidden()
})

test('template save, preview, history and logged test delivery work with real query data', async ({ page, emailSession }) => {
  const template = await createTemplate(emailSession.api)
  const updatedSubject = `נושא מעודכן בעברית ${randomUUID().slice(0, 8)}`
  await page.goto(`/admin/emails/templates/${template.uuid}`)
  const subject = page.getByTestId('template-subject')
  await expect(subject).toHaveValue(template.content.he.subject)
  await subject.fill(updatedSubject)
  await expect(page.getByTestId('template-test')).toBeDisabled()
  await expect(page.getByTestId('template-publish')).toBeDisabled()
  const updated = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/email-templates/${template.uuid}`))
  await page.getByTestId('template-save').click()
  const updateResponse = await updated
  expect(updateResponse.ok(), await updateResponse.text()).toBeTruthy()
  await expect(page.getByTestId('template-dirty')).toBeHidden()
  await expect(page.getByTestId('preview-subject')).toContainText(updatedSubject)
  await page.getByTestId('preview-device-mobile').click()
  await expect(page.getByTestId('preview-frame')).toHaveAttribute('sandbox', '')
  await page.getByTestId('template-history').click()
  await expect(page.getByTestId('version-list')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('version-list')).toBeHidden()
  await page.getByTestId('template-test').click()
  await page.getByTestId('test-email').fill(seededUser.email)
  const tested = page.waitForResponse(response => response.url().endsWith(`/email-templates/${template.uuid}/test`))
  await page.getByTestId('test-send').click()
  const sent = await tested
  expect(sent.ok(), await sent.text()).toBeTruthy()
  expect((await sent.json()).sent).toBe(true)
  await expect(page.getByTestId('test-email')).toBeHidden()
  await navigateSection(page, '/admin/emails')
  await page.getByRole('button').filter({ hasText: updatedSubject }).click()
  const drawer = page.getByRole('dialog')
  await expect(drawer.getByRole('heading', { name: labels.emails.timeline, exact: true })).toBeVisible()
  await drawer.locator(`a[href="/admin/emails/templates/${template.uuid}"]`).click()
  await expect(subject).toHaveValue(updatedSubject)
  await page.getByTestId('template-history').click()
  const reverted = page.waitForResponse(response => response.url().includes(`/email-templates/${template.uuid}/rollback`))
  await page.getByTestId('rollback-1').click()
  expect((await reverted).ok()).toBeTruthy()
  await expect(page.getByTestId('version-list')).toBeHidden()
  await expect(subject).toHaveValue(template.content.he.subject)
  await expect(page.getByTestId('template-dirty')).toBeHidden()
  await healthyPage(page)
})

test('invalid Liquid remains an editable draft with Hebrew diagnostics and no publish action', async ({ page, emailSession }) => {
  const template = await createTemplate(emailSession.api)
  await page.goto(`/admin/emails/templates/${template.uuid}`)
  await page.getByTestId('template-subject').fill('{% if user.first_name %}שלום')
  const saved = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/email-templates/${template.uuid}`))
  await page.getByTestId('template-save').click()
  const response = await saved
  expect(response.ok(), await response.text()).toBeTruthy()
  expect((await response.json()).status).toBe('draft')
  await expect(page.getByTestId('template-dirty')).toBeHidden()
  await expect(page.getByTestId('template-validation')).toContainText('תחביר Liquid אינו תקין')
  await expect(page.getByTestId('template-publish')).toBeDisabled()
  await expect(page.getByTestId('template-subject')).toBeEditable()
})

test('template preview recovers from a request error and honors its own color scheme', async ({ page, emailSession }) => {
  const template = await createTemplate(emailSession.api, {
    body_format: 'html',
    content: {
      he: {
        subject: 'תצוגה מקדימה',
        html: '<style>body{--preview-mode:light}@media screen and (prefers-color-scheme: dark) and (min-width:1px){body{--preview-mode:dark}}</style><p>שלום</p><a href="{{ unsubscribe_url }}">הסרה</a>',
      },
    },
  })
  await page.goto(`/admin/emails/templates/${template.uuid}`)
  const subject = page.getByTestId('template-subject')
  const frame = page.getByTestId('preview-frame')
  await expect(frame).toHaveAttribute('srcdoc', /שלום/)
  await page.route('**/admin/email-templates/preview', route => route.fulfill({
    status: 503,
    contentType: 'application/json',
    body: JSON.stringify({ message: 'Temporary preview failure' }),
  }), { times: 1 })
  await subject.fill('תצוגה זמנית לא זמינה')
  await expect(page.getByTestId('preview-error')).toBeVisible()
  await subject.fill('תצוגה תקינה מחדש')
  await expect(page.getByTestId('preview-error')).toBeHidden()
  await expect(frame).toHaveAttribute('srcdoc', /שלום/)
  await page.getByTestId('preview-scheme-dark').click()
  await expect.poll(() => page.frameLocator('[data-testid="preview-frame"]').locator('body')
    .evaluate(body => getComputedStyle(body).getPropertyValue('--preview-mode'))).toBe('dark')
  await page.getByTestId('preview-scheme-light').click()
  await expect.poll(() => page.frameLocator('[data-testid="preview-frame"]').locator('body')
    .evaluate(body => getComputedStyle(body).getPropertyValue('--preview-mode'))).toBe('light')
})

test('automation goal clearing, midnight quiet hours and step editing survive save', async ({ page, emailSession }) => {
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const optionsResponse = await emailSession.api.get('/admin/email-automations/options')
  const options = await optionsResponse.json()
  await page.goto('/admin/emails/automations/new')
  await page.getByTestId('automation-name').fill('מסע בדיקה בעברית')
  await page.getByTestId('automation-key').fill(`e2e.${randomUUID()}`)
  const goal = page.getByTestId('automation-goal')
  await choose(page, goal, options.triggers[0].label)
  await expect(page.getByTestId('automation-goal-window')).toBeVisible()
  await choose(page, goal, labels.email_automations.goal_none)
  await expect(page.getByTestId('automation-goal-window')).toBeHidden()
  await choose(page, page.getByTestId('automation-quiet-mode'), labels.email_automations.quiet_mode.custom)
  await choose(page, page.getByTestId('automation-quiet-start'), '00:00')
  await choose(page, page.getByTestId('automation-quiet-end'), '08:00')
  await page.getByTestId('automation-add-step').click()
  await page.getByRole('menuitem', { name: labels.email_automations.step_type.send, exact: true }).click()
  await choose(page, page.getByTestId('automation-step-template-0'), `${template.name} (${template.key})`)
  for (const trigger of options.triggers.slice(0, 3)) {
    await choose(page, page.getByTestId('automation-exit-events'), trigger.label, { multiple: true })
  }
  const saved = page.waitForResponse(response => response.url().endsWith('/admin/email-automations') && response.request().method() === 'POST')
  await page.getByTestId('automation-save').click()
  const response = await saved
  expect(response.ok(), await response.text()).toBeTruthy()
  const automation = await response.json()
  expect(automation.quiet_hours).toEqual({ enabled: true, start: 0, end: 8 })
  expect(automation.goal_event).toBeNull()
  await expect(page).toHaveURL(new RegExp(`/automations/${automation.uuid}$`))
  await expect(page.getByTestId('automation-quiet-start')).toContainText('00:00')
  await expect(page.getByTestId('automation-dirty')).toBeHidden()
  await page.getByTestId('automation-name').fill('לא להפעיל לפני שמירה')
  await page.getByTestId('automation-status-menu').click()
  await expect(page.getByRole('menuitem').filter({ hasText: labels.email_automations.status.active })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await healthyPage(page)
})

test('saving automation metadata preserves its existing event filters', async ({ page, emailSession }) => {
  const created = await emailSession.api.post('/admin/email-automations', {
    data: {
      key: `e2e.${randomUUID()}`,
      name: 'מסע עם תנאי כניסה',
      trigger_event: 'user.registered',
      trigger_filters: { stage: 'review' },
      exit_events: [],
      reentry_policy: 'once',
      steps: [{ type: 'wait', wait_minutes: 60 }],
    },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const automation = await created.json()
  await page.goto(`/admin/emails/automations/${automation.uuid}`)
  await page.getByTestId('automation-name').fill('שם חדש בלי שינוי הקהל')
  const updated = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/email-automations/${automation.uuid}`))
  await page.getByTestId('automation-save').click()
  const response = await updated
  expect(response.ok(), await response.text()).toBeTruthy()
  expect(response.request().postDataJSON().trigger_filters).toEqual({ stage: 'review' })
  expect((await response.json()).trigger_filters).toEqual({ stage: 'review' })
  await expect(page.getByTestId('automation-dirty')).toBeHidden()

  const runsPath = (url: URL) => url.pathname === `/admin/email-automations/${automation.uuid}/runs`
  await page.route(runsPath, route => route.fulfill({
    status: 503,
    json: { message: 'Controlled run history failure' },
  }))
  await expect(page.getByTestId('automation-runs-error')).toBeVisible({ timeout: 25_000 })
  await expect(page.getByTestId('automation-runs-empty')).toBeHidden()
  await page.unroute(runsPath)
  await page.getByTestId('automation-runs-error').getByRole('button', { name: labels.list.retry, exact: true }).click()
  await expect(page.getByTestId('automation-runs-error')).toBeHidden()
  await expect(page.getByTestId('automation-runs-empty')).toBeVisible()
})

test('restoring a shipped shadow journey replaces an explicitly discarded draft', async ({ page, emailSession }) => {
  const listing = await emailSession.api.get('/admin/email-automations', { params: { per_page: 100 } })
  expect(listing.ok(), await listing.text()).toBeTruthy()
  const { data } = await listing.json()
  const automation = data.find((item: { is_system: boolean, is_customized: boolean, status: string }) =>
    item.is_system && !item.is_customized && item.status === 'shadow',
  )
  expect(automation, 'Import shipped shadow automations into this isolated local stack').toBeTruthy()
  await page.goto(`/admin/emails/automations/${automation.uuid}`)
  const name = page.getByTestId('automation-name')
  await expect(name).toHaveValue(automation.name)
  await name.fill(`${automation.name} - בדיקת שחזור`)
  const updated = page.waitForResponse(response => response.request().method() === 'PUT' && response.url().endsWith(`/email-automations/${automation.uuid}`))
  await page.getByTestId('automation-save').click()
  const updateResponse = await updated
  expect(updateResponse.ok(), await updateResponse.text()).toBeTruthy()
  await expect(page.getByTestId('automation-restore')).toBeVisible()
  await name.fill('טיוטה שיש להחליף בשחזור')
  await expect(page.getByTestId('automation-dirty')).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  const restored = page.waitForResponse(response => response.url().endsWith(`/email-automations/${automation.uuid}/restore-shipped`))
  await page.getByTestId('automation-restore').click()
  const restoreResponse = await restored
  expect(restoreResponse.ok(), await restoreResponse.text()).toBeTruthy()
  await expect(name).toHaveValue(automation.name)
  await expect(page.getByTestId('automation-dirty')).toBeHidden()
  await expect(page.getByTestId('automation-restore')).toBeHidden()
})

test('suppression creation, exact scope filtering and confirmed removal work together', async ({ page }) => {
  const address = `e2e-${randomUUID()}@example.test`
  await page.goto('/admin/emails/suppressions')
  for (const scope of ['optional', 'all'] as const) {
    await page.getByTestId('suppressions-new').click()
    await page.getByTestId('suppression-email').fill(address)
    await choose(page, page.getByTestId('suppression-scope-select'), labels.email_suppressions.scope[scope])
    const saved = page.waitForResponse(response => response.url().endsWith('/admin/email-suppressions') && response.request().method() === 'POST')
    await page.getByTestId('suppression-save').click()
    const response = await saved
    expect(response.ok(), await response.text()).toBeTruthy()
    await expect(page.getByTestId('suppression-email')).toBeHidden()
  }
  const rows = page.getByTestId('suppressions-list').getByRole('listitem').filter({ hasText: address })
  await expect(rows).toHaveCount(2)
  await choose(page, page.getByTestId('suppressions-scope'), labels.email_suppressions.scope.all)
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(labels.email_suppressions.blocks_everything)
  await expect(page).toHaveURL(/scope=all/)
  await choose(page, page.getByTestId('suppressions-scope'), labels.email_suppressions.scope.optional)
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText(labels.email_suppressions.blocks_optional)
  await choose(page, page.getByTestId('suppressions-scope'), labels.email_suppressions.scope_all)
  await expect(rows).toHaveCount(2)
  expect(new URL(page.url()).searchParams.has('scope')).toBe(false)
  for (const count of [1, 0]) {
    page.once('dialog', dialog => dialog.accept())
    await rows.first().getByRole('button', { name: labels.email_suppressions.remove, exact: true }).click()
    await expect(rows).toHaveCount(count)
  }
  await healthyPage(page)
})

test('segment creation and editing do not confuse a failed load with a new audience', async ({ page }) => {
  await page.goto('/admin/emails/segments/new')
  await page.getByTestId('segment-name').fill('קהל בדיקה')
  await page.getByTestId('segment-key').fill(`e2e.${randomUUID()}`)
  await page.getByTestId('segment-preview-refresh').click()
  await expect(page.getByTestId('segment-preview-count')).not.toContainText('—')
  const saved = page.waitForResponse(response => response.url().endsWith('/admin/email-segments') && response.request().method() === 'POST')
  await page.getByTestId('segment-save').click()
  const response = await saved
  expect(response.ok(), await response.text()).toBeTruthy()
  const segment = await response.json()
  await expect(page).toHaveURL(new RegExp(`/segments/${segment.uuid}$`))
  await expect(page.getByTestId('segment-name')).toHaveValue('קהל בדיקה')
  await expect(page.getByTestId('segment-dirty')).toBeHidden()
  await page.getByTestId('segment-description').fill('טיוטה שתימחק עם הקהל')
  await page.getByTestId('segment-delete').click()
  await page.getByTestId('segment-confirm-delete').click()
  await expect(page).toHaveURL(/\/admin\/emails\/segments$/)
  await page.goto(`/admin/emails/segments/${randomUUID()}`)
  await expect(page.getByTestId('segment-load-error')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('segment-save')).toBeDisabled()
  await expect(page.getByTestId('segment-delete')).toBeHidden()
})

test('audience ID, range, boolean and multi-select clauses round-trip through the real editor', async ({ page }) => {
  const filterLabel = (key: keyof typeof labels.email_broadcasts.audience_fields) => labels.email_broadcasts.audience_fields[key]
  await page.goto('/admin/emails/segments/new')
  await page.getByTestId('segment-name').fill('קהל עם כללים')
  await page.getByTestId('segment-key').fill(`e2e.${randomUUID()}`)

  await page.getByTestId('segment-add-clause').click()
  const ids = page.getByTestId('segment-clause-0')
  await choose(page, page.getByTestId('segment-clause-field-0'), filterLabel('user_ids'))
  await ids.getByRole('textbox').fill('1, 2')
  await expect(ids.getByRole('textbox')).toHaveValue('1, 2')
  await choose(page, page.getByTestId('segment-clause-field-0'), filterLabel('user_ids'))
  await expect(ids.getByRole('textbox')).toHaveValue('1, 2')

  await page.getByTestId('segment-add-clause').click()
  await expect(ids.getByRole('textbox')).toHaveValue('1, 2')
  const range = page.getByTestId('segment-clause-1')
  await choose(page, page.getByTestId('segment-clause-field-1'), filterLabel('forms_count'))
  await range.getByRole('spinbutton').first().fill('1')
  await expect(range.getByRole('spinbutton').first()).toHaveValue('1')

  await page.getByTestId('segment-add-clause').click()
  await expect(ids.getByRole('textbox')).toHaveValue('1, 2')
  await expect(range.getByRole('spinbutton').first()).toHaveValue('1')
  await choose(page, page.getByTestId('segment-clause-field-2'), filterLabel('is_admin'))
  await choose(page, page.getByTestId('segment-clause-value-2'), labels.email_broadcasts.boolean_no)
  await expect(page.getByTestId('segment-clause-value-2')).toContainText(labels.email_broadcasts.boolean_no)
  await page.getByTestId('segment-add-clause').click()
  await choose(page, page.getByTestId('segment-clause-field-3'), filterLabel('plan'))
  await choose(page, page.getByTestId('segment-clause-value-3'), labels.users.plan_free, { multiple: true })
  await expect(page.getByTestId('segment-clause-value-3')).toContainText(labels.users.plan_free)
  await page.getByTestId('segment-preview-refresh').click()
  await expect(page.getByTestId('segment-preview-count')).toHaveText('0')
  await expect(ids.getByRole('textbox')).toHaveValue('1, 2')
  await expect(range.getByRole('spinbutton').first()).toHaveValue('1')
  const saved = page.waitForResponse(response => response.url().endsWith('/admin/email-segments') && response.request().method() === 'POST')
  await page.getByTestId('segment-save').click()
  const response = await saved
  expect(response.ok(), await response.text()).toBeTruthy()
  const segment = await response.json()
  expect(segment.filter).toEqual({
    all: [
      { key: 'user_ids', value: [1, 2] },
      { key: 'forms_count', value: { min: 1 } },
      { key: 'is_admin', value: false },
      { key: 'plan', value: ['free'] },
    ],
  })
  await expect(page).toHaveURL(new RegExp(`/segments/${segment.uuid}$`))
  await expect(page.getByTestId('segment-clause-0').getByRole('textbox')).toHaveValue('1, 2')
  await expect(page.getByTestId('segment-dirty')).toBeHidden()
})

test('no-form shortcut targets only the reviewed eligible account and opens its actual message evidence', async ({ page, emailSession }) => {
  const people = cohortFixtures()
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/admin/emails')
  await page.getByTestId('emails-cohort-no_forms').click()
  await expect(page).toHaveURL(/\/broadcasts\/new\?audience=no_forms$/)
  await expect(page.getByTestId('broadcast-clause-0').getByRole('spinbutton').last()).toHaveValue('0')
  await page.getByTestId('broadcast-add-clause').click()
  await choose(page, page.getByTestId('broadcast-clause-field-1'), labels.email_broadcasts.audience_fields.user_ids)
  const scope = [people.eligible, people.opted_out, people.blocked, people.creator]
  await page.getByTestId('broadcast-clause-1').getByRole('textbox').fill(scope.map(person => person.id).join(', '))
  await page.getByTestId('broadcast-name').fill('הזמנה ליצור טופס ראשון — בדיקה מקומית')
  await choose(page, page.getByTestId('broadcast-template'), `${template.name} (${template.key})`)
  const checked = page.waitForResponse(response => response.url().endsWith('/admin/email-broadcasts/preview') && response.request().method() === 'POST')
  await page.getByTestId('broadcast-preview-refresh').click()
  const checkedResponse = await checked
  expect(checkedResponse.ok(), await checkedResponse.text()).toBeTruthy()
  const checkedAudience = await checkedResponse.json()
  expect(checkedAudience).toMatchObject({ matched_count: 3, eligible_count: 1, excluded_count: 2 })
  expect(checkedAudience.recipients.data.filter((person: { eligible: boolean }) => person.eligible).map((person: { email: string }) => person.email)).toEqual([people.eligible.email])
  await expect(page.getByTestId('broadcast-eligible-count')).toHaveText('1')

  const saved = page.waitForResponse(response => response.url().endsWith('/admin/email-broadcasts') && response.request().method() === 'POST')
  await page.getByTestId('broadcast-save').click()
  const saveResponse = await saved
  expect(saveResponse.ok(), await saveResponse.text()).toBeTruthy()
  const campaign = await saveResponse.json()
  await expect(page).toHaveURL(new RegExp(`/broadcasts/${campaign.uuid}$`))
  const transitions: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith(`/email-broadcasts/${campaign.uuid}/transition`)) transitions.push(request.postData() || '')
  })
  await page.getByTestId('broadcast-action-send').click()
  await expect(page.getByTestId('broadcast-review-ready')).toBeVisible()
  await expect(page.getByTestId('review-eligible-count')).toHaveText('1')
  await expect(page.frameLocator('[data-testid="broadcast-review-message"] [data-testid="preview-frame"]').locator('body')).toContainText(people.eligible.name.split(' ')[0])
  expect(transitions).toHaveLength(0)
  const sent = await approveVisibleReview(page, campaign.uuid)
  expect(sent).toMatchObject({ status: 'sent', sent_count: 1 })
  expect(transitions).toHaveLength(1)
  const outcomes = await emailSession.api.get(`/admin/email-broadcasts/${campaign.uuid}/recipients`)
  expect(outcomes.ok(), await outcomes.text()).toBeTruthy()
  const rows = (await outcomes.json()).data
  expect(rows.filter((row: { status: string }) => row.status === 'sent').map((row: { email: string }) => row.email)).toEqual([people.eligible.email])
  expect(rows.some((row: { email: string }) => row.email === people.creator.email || row.email === people.blocked.email)).toBe(false)
  await expect(page.getByTestId('broadcast-counter-sent')).toContainText('1')
  const firstMessage = rows.find((row: { email: string }) => row.email === people.eligible.email)
  expect(firstMessage.message_uuid).toBeTruthy()
  const detailPage = page.context().waitForEvent('page')
  await page.getByRole('link', { name: labels.email_workbench.inspect_recipient_message.replace('{email}', people.eligible.email), exact: true }).click()
  const inspected = await detailPage
  await expect(inspected.getByTestId('email-timeline')).toBeVisible()
  await expect(inspected.getByText(labels.email_workbench.accepted_not_delivered, { exact: true })).toBeVisible()
  await expect(inspected.getByTestId('email-copy-link')).toBeVisible()
  await healthyPage(inspected)
  await inspected.close()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/admin/emails?q=${encodeURIComponent(people.eligible.email)}`)
  const ledger = page.getByTestId('emails-table')
  await expect(ledger.locator('tbody tr').first()).toBeVisible()
  await expect(page.getByTestId('email-health-strip')).toBeHidden()
  await page.getByTestId('emails-toggle-health').click()
  await expect(page.getByTestId('email-health-strip')).toBeVisible()
  await page.getByTestId('emails-toggle-health').click()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(ledger.locator('tbody tr').first()).toBeInViewport()
  const headers = await ledger.locator('th').evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect()
    return { left: rect.left, right: rect.right }
  }))
  expect(headers).toHaveLength(2)
  expect(headers.every(header => header.left >= 0 && header.right <= 390)).toBe(true)
  await healthyPage(page)
})

test('a changed saved campaign invalidates a list-launched review before any send', async ({ page, emailSession }) => {
  const people = cohortFixtures()
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const campaign = await ownedCampaign(emailSession.api, template.key, [people.eligible])
  await page.goto(`/admin/emails/broadcasts?q=${encodeURIComponent(campaign.name)}`)
  await page.getByTestId(`broadcast-menu-${campaign.uuid}`).click()
  await page.getByRole('menuitem', { name: labels.email_workbench.review_action.send, exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/broadcasts/${campaign.uuid}\\?action=send$`))
  await expect(page.getByTestId('broadcast-review-ready')).toBeVisible()
  const changedName = `גרסה מעודכנת ${randomUUID().slice(0, 8)}`
  const changed = await emailSession.api.put(`/admin/email-broadcasts/${campaign.uuid}`, {
    data: { name: changedName, template_key: template.key, audience_filter: campaign.audience_filter, throttle_per_minute: 60 },
  })
  expect(changed.ok(), await changed.text()).toBeTruthy()
  await page.getByRole('checkbox', { name: labels.email_workbench.approval_acknowledgement, exact: true }).check()
  const attempted = page.waitForResponse(response => response.url().endsWith(`/email-broadcasts/${campaign.uuid}/transition`) && response.request().method() === 'POST')
  await page.getByTestId('broadcast-review-confirm').click()
  const rejected = await attempted
  expect([409, 422]).toContain(rejected.status())
  expect(await rejected.json()).toMatchObject({ code: 'review_stale' })
  await expect(page.getByTestId('broadcast-review-error')).toContainText(labels.email_workbench.review_stale)
  const unchanged = await emailSession.api.get(`/admin/email-broadcasts/${campaign.uuid}`)
  expect((await unchanged.json()).data).toMatchObject({ status: 'draft', sent_count: 0, audience_locked_at: null })
  await page.getByTestId('broadcast-review-refresh').click()
  await expect(page.getByTestId('broadcast-review-ready')).toContainText(changedName)
  const sent = await approveVisibleReview(page, campaign.uuid)
  expect(sent).toMatchObject({ status: 'sent', sent_count: 1 })
})

test('scheduling preserves reviewed configuration and saving a later edit returns it to draft', async ({ page, emailSession }) => {
  const people = cohortFixtures()
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const campaign = await ownedCampaign(emailSession.api, template.key, [people.eligible])
  await page.goto(`/admin/emails/broadcasts/${campaign.uuid}`)
  const { local, instant } = await page.evaluate(() => {
    const date = new Date(Date.now() + 86_400_000)
    date.setSeconds(0, 0)
    const pad = (value: number) => String(value).padStart(2, '0')
    return { local: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`, instant: date.toISOString() }
  })
  await page.getByTestId('broadcast-scheduled-at').fill(local)
  await page.getByTestId('broadcast-schedule').click()
  await expect(page.getByTestId('broadcast-review-membership')).toHaveText(labels.email_workbench.membership.at_start)
  const scheduled = await approveVisibleReview(page, campaign.uuid)
  expect(scheduled.status).toBe('scheduled')
  expect(new Date(scheduled.scheduled_at).getTime()).toBe(new Date(instant).getTime())
  await expect(page.getByText(labels.email_workbench.scheduled_edit_title, { exact: true })).toBeVisible()
  await page.getByTestId('broadcast-name').fill('טיוטה לאחר שינוי מועד')
  const saved = page.waitForResponse(response => response.url().endsWith(`/email-broadcasts/${campaign.uuid}`) && response.request().method() === 'PUT')
  await page.getByTestId('broadcast-save').click()
  const response = await saved
  expect(response.ok(), await response.text()).toBeTruthy()
  expect(await response.json()).toMatchObject({ status: 'draft', scheduled_at: null, audience_locked_at: null })
})

test('resumption reviews outstanding locked recipients instead of a changed saved audience', async ({ page, emailSession }) => {
  const people = cohortFixtures()
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const initial = [people.eligible, people.teammate]
  const created = await emailSession.api.post('/admin/email-segments', {
    data: { key: `e2e.${randomUUID()}`, name: 'קהל לבדיקת חידוש', filter: { all: [{ key: 'user_ids', value: initial.map(person => person.id) }] } },
  })
  expect(created.ok(), await created.text()).toBeTruthy()
  const segment = await created.json()
  const campaign = await ownedCampaign(emailSession.api, template.key, initial, { segment_uuid: segment.uuid, throttle_per_minute: 1 })
  await page.goto(`/admin/emails/broadcasts/${campaign.uuid}`)
  await page.getByTestId('broadcast-action-send').click()
  const started = await approveVisibleReview(page, campaign.uuid)
  expect(started).toMatchObject({ status: 'sending', total_recipients: 2, sent_count: 1 })
  await page.getByTestId('broadcast-action-pause').click()
  await expect(page.getByTestId('broadcast-status')).toHaveText(labels.email_broadcasts.status.paused)
  const updated = await emailSession.api.put(`/admin/email-segments/${segment.uuid}`, {
    data: { key: segment.key, name: segment.name, filter: { all: [{ key: 'user_ids', value: [...initial, people.deleted_form].map(person => person.id) }] } },
  })
  expect(updated.ok(), await updated.text()).toBeTruthy()
  await page.getByTestId('broadcast-action-resume').click()
  await expect(page.getByTestId('broadcast-review-membership')).toHaveText(labels.email_workbench.membership.locked)
  await expect(page.getByTestId('review-eligible-count')).toHaveText('1')
  const resumed = await approveVisibleReview(page, campaign.uuid)
  expect(resumed).toMatchObject({ status: 'sending', total_recipients: 2, sent_count: 1 })
  const outcomes = await emailSession.api.get(`/admin/email-broadcasts/${campaign.uuid}/recipients`)
  expect((await outcomes.json()).data.map((row: { email: string }) => row.email).sort()).toEqual(initial.map(person => person.email).sort())
  await page.getByTestId('broadcast-action-stop').click()
  const stopped = page.waitForResponse(response => response.url().endsWith(`/email-broadcasts/${campaign.uuid}/transition`) && response.request().method() === 'POST')
  await page.getByTestId('broadcast-confirm-stop').click()
  expect((await stopped).ok()).toBeTruthy()
  await expect(page.getByTestId('broadcast-status')).toHaveText(labels.email_broadcasts.status.cancelled)
  await expect(page.getByTestId('broadcast-action-resume')).toHaveCount(0)
})

test('an unavailable audience shortcut cannot silently become an all-user send', async ({ page }) => {
  await page.goto('/admin/emails/broadcasts/new?audience=missing-preset')
  await expect(page.getByText(labels.email_workbench.audience_link_unavailable, { exact: true })).toBeVisible()
  await expect(page.getByTestId('broadcast-preview-refresh')).toBeDisabled()
  await expect(page.getByTestId('broadcast-save')).toBeDisabled()
  await page.getByRole('button', { name: labels.email_workbench.use_custom_audience, exact: true }).click()
  await expect(page.getByTestId('broadcast-preview-refresh')).toBeEnabled()
})

test('several listed campaigns share one named deletion confirmation and remove only its target', async ({ page, emailSession }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const template = await createTemplate(emailSession.api)
  const prefix = `בדיקת מחיקה ${randomUUID().slice(0, 8)}`
  const campaigns = []
  for (const suffix of ['A', 'B', 'C']) {
    campaigns.push(await ownedCampaign(emailSession.api, template.key, [cohortFixtures().eligible], { name: `${prefix} · ${suffix}` }))
  }
  await page.goto(`/admin/emails/broadcasts?q=${encodeURIComponent(prefix)}`)
  for (const campaign of campaigns) await expect(page.getByTestId(`broadcast-menu-${campaign.uuid}`)).toBeVisible()
  await page.getByTestId(`broadcast-menu-${campaigns[0].uuid}`).click()
  await page.getByRole('menuitem', { name: labels.email_broadcasts.remove, exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByRole('dialog')).toContainText(campaigns[0].name)
  await page.getByRole('dialog').getByRole('button', { name: labels.email_workbench.cancel, exact: true }).click()

  await page.getByTestId(`broadcast-menu-${campaigns[1].uuid}`).click()
  await page.getByRole('menuitem', { name: labels.email_broadcasts.remove, exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toHaveCount(1)
  await expect(page.getByTestId('broadcast-confirm-delete')).toHaveCount(1)
  await expect(dialog).toContainText(campaigns[1].name)
  await expect(dialog).not.toContainText(campaigns[0].name)
  await captureFinishFix(page, 'email-delete-confirmation-desktop', dialog)
  const deleted = page.waitForResponse(response => response.request().method() === 'DELETE' && response.url().endsWith(`/admin/email-broadcasts/${campaigns[1].uuid}`))
  await page.getByTestId('broadcast-confirm-delete').click()
  expect((await deleted).ok()).toBe(true)
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId(`broadcast-menu-${campaigns[1].uuid}`)).toHaveCount(0)
  for (const campaign of [campaigns[0], campaigns[2]]) {
    await expect(page.getByTestId(`broadcast-menu-${campaign.uuid}`)).toBeVisible()
    expect((await emailSession.api.get(`/admin/email-broadcasts/${campaign.uuid}`)).ok()).toBe(true)
  }
  await healthyPage(page)
})

test('collapsed mobile targeting exposes and recovers catalogue and campaign read failures', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  for (const path of ['options', 'summary']) {
    await page.route(`**/admin/email-broadcasts/${path}`, route => route.fulfill({
      status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Controlled read-failure regression' }),
    }))
  }
  await page.goto('/admin/emails')
  const toggle = page.getByTestId('emails-targeting-toggle')
  const error = page.getByTestId('emails-rail-errors')
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toHaveAttribute('aria-describedby', 'email-targeting-errors')
  await expect(page.locator('#email-targeting-tools')).toBeHidden()
  await expect(error).toContainText(labels.email_workbench.catalogue_error)
  await expect(error).toContainText(labels.email_workbench.campaign_error)
  await expect(page.locator('table')).toBeVisible()
  await captureFinishFix(page, 'email-rail-errors-mobile')
  await healthyPage(page)

  for (const path of ['options', 'summary']) await page.unroute(`**/admin/email-broadcasts/${path}`)
  const recovered = Promise.all(['options', 'summary'].map(path =>
    page.waitForResponse(response => response.url().endsWith(`/admin/email-broadcasts/${path}`) && response.ok()),
  ))
  await page.getByTestId('emails-rail-retry').click()
  await recovered
  await expect(error).toHaveCount(0)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(page.getByTestId('emails-cohort-no_forms')).toBeVisible()
  await expect(page.getByText(labels.email_workbench.campaign_error, { exact: true })).toHaveCount(0)
})

test('controlled uncertain test outcomes retain exact evidence and require a decision before repeating', async ({ page, emailSession, context }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const people = cohortFixtures()
  const template = await createTemplate(emailSession.api)
  await publishTemplate(emailSession.api, template.uuid)
  const campaign = await ownedCampaign(emailSession.api, template.key, [people.eligible])
  const logged = await emailSession.api.post(`/admin/email-broadcasts/${campaign.uuid}/test`, { data: { email: people.eligible.email } })
  expect(logged.ok(), await logged.text()).toBe(true)
  const accepted = await logged.json()
  expect(accepted).toMatchObject({ sent: true, outcome: 'accepted' })
  expect(accepted.message_uuid).toBeTruthy()

  let outcome: 'uncertain' | 'unknown' | 'refused' | 'accepted' = 'uncertain'
  let attempts = 0
  // Only the UI response is controlled; the inspected message above is a real,
  // isolated log-transport send. No provider uncertainty is being simulated.
  await page.route(`**/admin/email-broadcasts/${campaign.uuid}/test`, route => {
    attempts++
    if (outcome === 'unknown') return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Controlled ambiguous response' }) })
    if (outcome === 'refused') return route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ message: labels.email_workbench.test_refused }) })
    return route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(outcome === 'accepted' ? accepted : { sent: false, outcome: 'uncertain', reason: 'transport_failure', message_uuid: accepted.message_uuid }),
    })
  })
  await page.goto(`/admin/emails/broadcasts/${campaign.uuid}`)
  const address = page.getByTestId('broadcast-test-email')
  const send = page.getByTestId('broadcast-test-send')
  const result = page.getByTestId('broadcast-test-result')
  const decision = page.getByRole('checkbox', { name: labels.email_workbench.test_retry_acknowledgement, exact: true })
  await address.fill(people.eligible.email)
  await send.click()
  await expect(result).toContainText(labels.email_workbench.test_result_title.uncertain)
  await expect(result).toContainText(people.eligible.email)
  await expect(send).toBeDisabled()
  await expect(decision).not.toBeChecked()
  await captureFinishFix(page, 'email-test-uncertain-mobile', result)
  await address.fill(people.teammate.email)
  await expect(result).toContainText(people.eligible.email)
  await expect(result).not.toContainText(people.teammate.email)
  const inspect = page.getByTestId('broadcast-test-inspect')
  expect(new URL((await inspect.getAttribute('href'))!, page.url()).searchParams.get('message')).toBe(accepted.message_uuid)
  const popup = context.waitForEvent('page')
  await inspect.click()
  const evidence = await popup
  await expect(evidence.getByTestId('email-timeline')).toBeVisible()
  expect(new URL(evidence.url()).searchParams.get('message')).toBe(accepted.message_uuid)
  await evidence.close()
  expect(attempts).toBe(1)

  outcome = 'unknown'
  await decision.check()
  await expect(send).toBeEnabled()
  await send.click()
  await expect(result).toContainText(labels.email_workbench.test_result_title.unknown)
  await expect(result).toContainText(labels.email_workbench.test_unknown)
  await expect(send).toBeDisabled()
  await expect(decision).not.toBeChecked()
  expect(attempts).toBe(2)
  expect(new URL((await inspect.getAttribute('href'))!, page.url()).searchParams.get('q')).toBe(people.teammate.email)
  await captureFinishFix(page, 'email-test-request-unknown-mobile', result)

  outcome = 'refused'
  await decision.check()
  await send.click()
  await expect(result).toContainText(labels.email_workbench.test_result_title.refused)
  await expect(decision).toHaveCount(0)
  await expect(send).toBeEnabled()
  expect(attempts).toBe(3)

  outcome = 'accepted'
  await address.fill(people.eligible.email)
  await send.click()
  await expect(result).toContainText(labels.email_workbench.test_result_title.accepted)
  await expect(result).toContainText(labels.email_workbench.accepted_not_delivered)
  await expect(decision).toHaveCount(0)
  expect(attempts).toBe(4)
  await healthyPage(page)
})

test('a late test response cannot attach an outcome or notification to another campaign', async ({ page, emailSession }) => {
  const person = cohortFixtures().eligible
  const template = await createTemplate(emailSession.api)
  const first = await ownedCampaign(emailSession.api, template.key, [person])
  const second = await ownedCampaign(emailSession.api, template.key, [person])
  let release = () => {}
  let received = () => {}
  const pending = new Promise<void>(resolve => { release = resolve })
  const requested = new Promise<void>(resolve => { received = resolve })
  await page.route(`**/admin/email-broadcasts/${first.uuid}/test`, async route => {
    received()
    await pending
    await route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
  })
  await page.goto(`/admin/emails/broadcasts/${first.uuid}`)
  await page.getByTestId('broadcast-test-email').fill(person.email)
  await page.getByTestId('broadcast-test-send').click()
  await requested
  const late = page.waitForResponse(response => response.url().endsWith(`/admin/email-broadcasts/${first.uuid}/test`))
  await navigateSection(page, '/admin/emails/broadcasts')
  await page.locator(`a[href="/admin/emails/broadcasts/${second.uuid}"]`).first().click()
  await expect(page.getByTestId('broadcast-name')).toHaveValue(second.name)
  release()
  await late
  await expect(page.getByTestId('broadcast-test-result')).toHaveCount(0)
  await expect(page.getByText(labels.email_workbench.test_result_title.unknown, { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('broadcast-test-email')).toHaveValue('')
})

for (const width of [1280, 390]) {
  test(`all email sections and new editors remain usable in Hebrew at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const errors: string[] = []
    const apiErrors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      const path = new URL(response.url()).pathname
      if (/\/admin\/emails?(?:\/|-|$)/.test(path) && response.status() >= 400) {
        apiErrors.push(`${response.status()} ${path}`)
      }
    })
    await page.goto('/admin/emails')
    for (const [route, ready] of [
      ['/admin/emails', 'emails-nav-log'],
      ['/admin/emails/templates', 'templates-new'],
      ['/admin/emails/automations', 'automations-new'],
      ['/admin/emails/broadcasts', 'broadcasts-new'],
      ['/admin/emails/segments', 'segments-new'],
      ['/admin/emails/suppressions', 'suppressions-new'],
      ['/admin/emails/templates/new', 'template-subject'],
      ['/admin/emails/automations/new', 'automation-name'],
      ['/admin/emails/broadcasts/new', 'broadcast-name'],
      ['/admin/emails/segments/new', 'segment-name'],
    ]) {
      if (new URL(page.url()).pathname !== route) await navigateSection(page, route)
      await expect(page.getByTestId(ready), route).toBeVisible()
      if (route === '/admin/emails') {
        await expect(page.locator('table, [data-testid="backoffice-empty"]')).toBeVisible()
      } else if (!route.endsWith('/new')) {
        const prefix = route.split('/').at(-1)
        await expect(page.locator(`[data-testid="${prefix}-list"], [data-testid="${prefix}-empty"]`)).toBeVisible()
      }
      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
      await healthyPage(page)
      const overflowingTitles = await page.getByTestId('email-row-title').evaluateAll(elements =>
        elements.flatMap(element => {
          const title = element.getBoundingClientRect()
          const parent = element.parentElement?.getBoundingClientRect()
          return !parent || title.width <= 0 || title.left < parent.left - 1 || title.right > parent.right + 1
            ? [element.textContent?.trim() || 'Empty row title']
            : []
        }),
      )
      expect(overflowingTitles, route).toEqual([])
    }
    expect(errors).toEqual([])
    expect(apiErrors).toEqual([])
  })
}

test('capture the email operations desk and protected review at desktop and mobile sizes', async ({ page, emailSession }) => {
  test.skip(process.env.FORMY_EMAIL_CAPTURE !== '1', 'Explicit batched design evidence, not a repeated screenshot loop')
  test.setTimeout(180_000)
  const people = cohortFixtures()
  const template = await createTemplate(emailSession.api, {
    name: 'הטופס הראשון שלך · בדיקה מקומית',
    content: {
      he: {
        subject: 'הטופס הבא שלך מתחיל ברעיון אחד',
        preheader: 'נתוני בדיקה מקומיים. לא נשלחה הודעה ללקוח.',
        blocks: [
          { type: 'paragraph', text: 'שלום {{ user.first_name }},' },
          { type: 'paragraph', text: 'יש לך רעיון לשאלון, הרשמה או מסמך לחתימה? אפשר להתחיל מטופס ריק או לבחור תבנית ולשנות אותה.' },
          { type: 'paragraph', text: 'זו הודעת בדיקה מקומית של מסוף הניהול, ולא דיוור ללקוחות.' },
          { type: 'button', text: 'העדפות דיוור', url: '{{ unsubscribe_url }}' },
        ],
      },
    },
  })
  await publishTemplate(emailSession.api, template.uuid)
  const example = await ownedCampaign(emailSession.api, template.key, [people.eligible, people.creator, people.teammate], { name: 'בדיקת מסירה מקומית' })
  const reviewed = await emailSession.api.post(`/admin/email-broadcasts/${example.uuid}/review`, { data: { action: 'send' } })
  expect(reviewed.ok(), await reviewed.text()).toBeTruthy()
  const proof = await reviewed.json()
  expect(proof.can_proceed).toBe(true)
  const sent = await emailSession.api.post(`/admin/email-broadcasts/${example.uuid}/transition`, { data: { action: 'send', review_fingerprint: proof.fingerprint } })
  expect(sent.ok(), await sent.text()).toBeTruthy()
  expect(await sent.json()).toMatchObject({ sent_count: 3 })
  const outcomes = await emailSession.api.get(`/admin/email-broadcasts/${example.uuid}/recipients`)
  expect(outcomes.ok()).toBeTruthy()
  const messageUuid = (await outcomes.json()).data[0].message_uuid
  const draft = await ownedCampaign(emailSession.api, template.key, Object.values(people), {
    name: 'יוצרים ללא טפסים · בדיקה מקומית',
    audience_filter: { all: [{ key: 'forms_count', value: { max: 0 } }, { key: 'user_ids', value: Object.values(people).map(person => person.id) }] },
  })
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const directory = resolve('../.impeccable/review')
  await mkdir(directory, { recursive: true })
  const measurements: unknown[] = []
  const capture = async (name: string) => {
    await page.waitForLoadState('networkidle')
    await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0) })
    await page.screenshot({ path: resolve(directory, `${name}.png`), fullPage: true, animations: 'disabled' })
    measurements.push(await page.evaluate(name => {
      const visible = (element: Element) => element.getClientRects().length > 0
      const modal = Array.from(document.querySelectorAll('[role="dialog"]')).find(visible)
      const root = modal || document.querySelector('.email-workbench') || document.body
      const sample = (selector: string, pseudo: string | null = null) => Array.from(root.querySelectorAll(selector)).filter(visible).slice(0, 12).map(element => {
        const style = getComputedStyle(element, pseudo)
        return {
          text: (element.getAttribute('placeholder') || element.textContent || '').trim().slice(0, 80),
          color: style.color, background: style.backgroundColor, size: style.fontSize, lineHeight: style.lineHeight,
          font: style.fontFamily, padding: style.padding, width: element.getBoundingClientRect().width,
        }
      })
      return {
        name, viewport: { width: innerWidth, height: innerHeight }, documentWidth: document.documentElement.scrollWidth,
        headings: sample('h2,h3'), copy: sample('p'), placeholders: sample('input[placeholder],textarea[placeholder]', '::placeholder'),
      }
    }, name))
    await healthyPage(page, true)
  }
  for (const viewport of [{ name: 'desktop', width: 1440, height: 1000 }, { name: 'mobile', width: 390, height: 844 }]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.goto(`/admin/emails?q=${encodeURIComponent(people.eligible.email.split('.eligible@')[0])}`)
    await expect(page.getByTestId('email-workbench')).toBeVisible()
    await expect(page.locator('table')).toBeVisible()
    await capture(`emails-${viewport.name}`)
    await page.goto(`/admin/emails?message=${messageUuid}`)
    await expect(page.getByTestId('email-timeline')).toBeVisible()
    await capture(`email-inspector-${viewport.name}`)
    await page.getByTestId('email-timeline').evaluate(element => element.scrollIntoView({ block: 'end' }))
    await page.getByRole('dialog').screenshot({ path: resolve(directory, `email-inspector-evidence-${viewport.name}.png`), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await page.goto(`/admin/emails/broadcasts/${draft.uuid}`)
    await page.getByTestId('broadcast-preview-refresh').click()
    await expect(page.getByTestId('broadcast-eligible-count')).toHaveText('3')
    await capture(`email-composer-${viewport.name}`)
    await page.getByTestId('broadcast-action-send').click()
    await expect(page.getByTestId('broadcast-review-ready')).toBeVisible()
    await capture(`email-review-${viewport.name}`)
    await page.getByTestId('broadcast-review-message').evaluate(element => element.scrollIntoView({ block: 'start' }))
    await page.getByRole('dialog').screenshot({ path: resolve(directory, `email-review-message-${viewport.name}.png`), animations: 'disabled' })
    await page.getByRole('dialog').getByRole('button', { name: labels.email_workbench.cancel, exact: true }).click()
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(`/admin/emails/broadcasts/${example.uuid}`)
  await expect(page.getByTestId('broadcast-recipients')).toBeVisible()
  await capture('email-outcomes-desktop')
  await page.evaluate(() => localStorage.setItem('nuxt-color-mode', 'dark'))
  await page.goto('/admin/emails')
  await expect(page.locator('html')).toHaveClass(/dark/)
  await capture('emails-light-policy')
  await page.evaluate(() => localStorage.setItem('nuxt-color-mode', 'light'))
  await writeFile(resolve(directory, 'email-measurements.json'), JSON.stringify(measurements, null, 2))
  expect(errors).toEqual([])
})
