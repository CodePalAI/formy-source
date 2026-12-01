import { expect, test, type Page } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import {
  API_BASE_URL,
  createPublicFormFixture,
  removePublicFormFixture,
  type OwnedPublicForm,
} from './helpers/owned-public-form'

test.setTimeout(180_000)

const fixtures = new Map<string, OwnedPublicForm[]>()
const ownedResponses = new Map<number, Set<string>>()
const reportLabel = '\u05e1\u05db\u05d5\u05dd \u05dc\u05d3\u05d5\u05d7'

function registerFixture(form: OwnedPublicForm) {
  const key = test.info().testId
  fixtures.set(key, [...(fixtures.get(key) || []), form])
}

async function waitForHydration(page: Page) {
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
}

test.afterEach(async ({ page, request }, testInfo) => {
  await page.close()
  for (const form of fixtures.get(testInfo.testId) || []) {
    const responseIds = ownedResponses.get(form.id)
    if (responseIds?.size) {
      const lookup = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers: form.headers })
      expect(lookup.ok()).toBe(true)
      expect(await lookup.json()).toMatchObject({
        id: form.id, slug: form.slug, title: form.title, workspace_id: form.workspace_id,
      })
      const submissions = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers: form.headers })
      expect(submissions.ok()).toBe(true)
      const { data, meta } = await submissions.json()
      expect(meta.total).toBe(responseIds.size)
      expect(data).toHaveLength(responseIds.size)
      for (const submission of data) {
        expect(submission.form_id).toBe(form.id)
        expect(responseIds.has(submission.submission_id), 'Refusing to remove an unowned response').toBe(true)
        const deleted = await request.delete(`${API_BASE_URL}/open/forms/${form.id}/submissions/${submission.id}`, {
          headers: form.headers,
        })
        expect(deleted.ok()).toBe(true)
      }
      ownedResponses.delete(form.id)
    }
    await removePublicFormFixture(request, form)
  }
  fixtures.delete(testInfo.testId)
})

function invoiceProperties(includeComputedChildren = true) {
  return [
    { id: 'invoice_date', type: 'date', name: '\u05ea\u05d0\u05e8\u05d9\u05da \u05d4\u05d7\u05e9\u05d1\u05d5\u05e0\u05d9\u05ea', required: true },
    {
      id: 'month', type: 'computed', name: '\u05d7\u05d5\u05d3\u05e9', mode: 'date_part',
      date_field: 'invoice_date', date_part: 'month', formula: 'MONTH({invoice_date})', decimal_places: 0, display_style: 'text',
    },
    { id: 'invoice_total', type: 'number', name: '\u05e1\u05db\u05d5\u05dd \u05d4\u05d7\u05e9\u05d1\u05d5\u05e0\u05d9\u05ea', required: true },
    {
      id: 'lines', type: 'repeater', name: he.editor.field_options.repeater.title, required: true,
      total_field: 'amount', total_must_equal: 'invoice_total',
      add_label: he.forms.repeaterInput.add, entry_label: he.forms.repeaterInput.entry, max_entries: 5,
      repeater: { fields: [
        { id: 'category', type: 'text', name: '\u05e1\u05e2\u05d9\u05e3 \u05ea\u05e7\u05e6\u05d9\u05d1\u05d9', required: true },
        { id: 'amount', type: 'number', name: '\u05e1\u05db\u05d5\u05dd', required: true },
        ...(includeComputedChildren ? [
          { id: 'report', type: 'computed', name: reportLabel, mode: 'number', formula: '-{amount}', hidden: true },
          { id: 'row_month', type: 'computed', name: '\u05d7\u05d5\u05d3\u05e9 \u05d4\u05e4\u05e8\u05d9\u05d8', mode: 'date_part', date_field: 'invoice_date', date_part: 'month', formula: 'MONTH({invoice_date})', hidden: true },
        ] : []),
      ] },
    },
  ]
}

test('three RTL allocations stay horizontal and persist hidden calculations and the invoice month', async ({
  page, request, baseURL,
}, testInfo) => {
  test.setTimeout(240_000)
  const form = await createPublicFormFixture(request, baseURL, {
    title: `${he.editor.field_options.repeater.title} ${randomUUID()}`,
    theme: 'default',
    dark_mode: 'light',
    layout_rtl: true,
    width: 'full',
    editable_submissions: true,
    properties: invoiceProperties(),
  }, registerFixture)
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`/forms/${form.slug}?invoice_date=2026-09-09`)
  await expect(page.locator('input[name="invoice_total"]')).toBeEnabled({ timeout: 60_000 })
  await waitForHydration(page)
  await dismissOverlays(page)
  await expect(page.locator('#month .nf-computed-value')).toHaveText('9')
  await page.locator('input[name="invoice_total"]').fill('300')

  const categories = ['Office', 'Training', 'Supplies']
  const amounts = [100, 150, 50]
  for (let index = 0; index < categories.length; index++) {
    if (index) {
      await page.getByRole('button', { name: he.forms.repeaterInput.add, exact: true }).click()
      await expect(page.locator(`input[name="lines.${index}.category"]`)).toBeFocused()
      await expect(page.locator(`input[name="lines.${index}.category"]`)).toBeInViewport({ ratio: 1 })
    }
    await page.locator(`input[name="lines.${index}.category"]`).fill(categories[index])
    await page.locator(`input[name="lines.${index}.amount"]`).fill(String(amounts[index]))
  }
  const region = page.locator('#lines [role="region"]')
  const cards = region.locator(':scope > [role="group"]')
  await expect(cards).toHaveCount(3)
  await expect(region).toHaveCSS('direction', 'rtl')
  await expect(page.locator('[data-repeater-computed]')).toHaveCount(0)
  await expect(page.getByText(reportLabel, { exact: true })).toHaveCount(0)

  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await expect.poll(() => cards.evaluateAll(entries => {
      const tops = entries.map(entry => entry.getBoundingClientRect().top)
      return Math.max(...tops) - Math.min(...tops)
    })).toBeLessThanOrEqual(1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
    expect(await cards.first().evaluate(entry => entry.getBoundingClientRect().width)).toBeGreaterThanOrEqual(200)
    if (width === 1280) {
      for (const card of await cards.all()) await expect(card).toBeInViewport({ ratio: 1 })
    }
    if (width <= 390) {
      await expect(region).toHaveAttribute('tabindex', '0')
      await region.focus()
      await region.press('Home')
      await expect(page.locator('input[name="lines.0.category"]')).toBeInViewport({ ratio: 1 })
      await region.press('End')
      await expect(page.locator('input[name="lines.2.amount"]')).toBeInViewport({ ratio: 1 })
      await expect.poll(() => cards.last().evaluate(card => {
        const bounds = card.getBoundingClientRect()
        const container = card.parentElement!.getBoundingClientRect()
        return bounds.left >= container.left && bounds.right <= container.right
      })).toBe(true)
    }
    await page.screenshot({ path: testInfo.outputPath(`invoice-${width}.png`) })
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('button', { name: he.forms.dateInput.clearDate, exact: true }).click()
  await expect(page.locator('#month .nf-computed-value')).not.toHaveText('9')
  await page.locator('#invoice_date').click()
  await page.locator('.vc-day.in-month .vc-day-content').filter({ hasText: /^15$/ }).first().click()
  await page.keyboard.press('Escape')
  const dateText = await page.locator('#invoice_date').innerText()
  const dateParts = dateText.match(/15\/(\d{2})\/(\d{4})/)
  expect(dateParts).not.toBeNull()
  const selectedMonth = Number(dateParts![1])
  await expect(page.locator('#month .nf-computed-value')).toHaveText(String(selectedMonth))

  // A response-level date must not make an untouched fourth item count as filled.
  await page.getByRole('button', { name: he.forms.repeaterInput.add, exact: true }).click()
  const submitted = page.waitForResponse(response =>
    response.url() === `${API_BASE_URL}/forms/${form.slug}/answer` && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  const response = await submitted
  expect(response.ok(), await response.text()).toBe(true)
  const { submission_id: publicId } = await response.json()
  expect(typeof publicId).toBe('string')
  ownedResponses.set(form.id, new Set([publicId]))
  await expect(page.getByText('Done', { exact: true })).toBeVisible()

  const savedResponse = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers: form.headers })
  expect(savedResponse.ok()).toBe(true)
  const saved = await savedResponse.json()
  expect(saved.meta.total).toBe(1)
  expect(saved.data).toHaveLength(1)
  const record = saved.data[0]
  expect(record).toMatchObject({ form_id: form.id, submission_id: publicId })
  expect(record.data.month).toBe(selectedMonth)
  expect(record.data.lines).toEqual(amounts.map((amount, index) => ({
    category: categories[index], amount: String(amount), report: -amount, row_month: selectedMonth,
  })))

  const edited = await request.put(`${API_BASE_URL}/open/forms/${form.id}/submissions/${record.id}`, {
    headers: form.headers,
    data: {
      invoice_date: '2026-12-31', invoice_total: 60, month: 999,
      lines: [{ category: 'Office', amount: 40, report: 999 }, { category: 'Supplies', amount: 20, report: 999 }],
    },
  })

  expect(edited.ok(), await edited.text()).toBe(true)
  const reloadedResponse = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers: form.headers })
  expect(reloadedResponse.ok()).toBe(true)
  const reloaded = await reloadedResponse.json()
  expect(reloaded.meta.total).toBe(1)
  expect(reloaded.data[0].id).toBe(record.id)
  expect(reloaded.data[0].data.month).toBe(12)
  expect(reloaded.data[0].data.lines.map(entry => entry.report)).toEqual([-40, -20])
  expect(reloaded.data[0].data.lines.map(entry => entry.row_month)).toEqual([12, 12])
  expect(pageErrors).toEqual([])
})

test('blank rows, optional clearing, public response edits and item-row export work together', async ({
  page, request, baseURL,
}, testInfo) => {
  test.setTimeout(240_000)
  const properties = [
    {
      id: 'lines', type: 'repeater', name: he.editor.field_options.repeater.title, required: true,
      min_entries: 1, max_entries: 2,
      add_label: he.forms.repeaterInput.add, entry_label: he.forms.repeaterInput.entry,
      repeater: { fields: [
        { id: 'category', type: 'select', name: '\u05e1\u05e2\u05d9\u05e3 \u05ea\u05e7\u05e6\u05d9\u05d1\u05d9', required: true,
          select: { options: [{ id: 'office', name: 'Office' }, { id: 'training', name: 'Training' }] } },
        { id: 'amount', type: 'number', name: '\u05e1\u05db\u05d5\u05dd', required: true },
        { id: 'report', type: 'computed', name: reportLabel, mode: 'number', formula: '-{amount}', hidden: true },
      ] },
    },
    {
      id: 'optional', type: 'repeater', name: '\u05d4\u05e2\u05e8\u05d5\u05ea \u05e0\u05d5\u05e1\u05e4\u05d5\u05ea', required: false, min_entries: 1, max_entries: 1,
      add_label: he.forms.repeaterInput.add, entry_label: he.forms.repeaterInput.entry,
      repeater: { fields: [{ id: 'note', type: 'text', name: '\u05d4\u05e2\u05e8\u05d4', required: true }] },
    },
  ]
  const form = await createPublicFormFixture(request, baseURL, {
    title: `${he.editor.field_options.repeater.title} ${randomUUID()}`,
    theme: 'default', dark_mode: 'light', layout_rtl: true, editable_submissions: true, properties,
  }, registerFixture)
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/forms/${form.slug}`)
  await expect(page.locator('input[name="lines.0.amount"]')).toBeEnabled({ timeout: 60_000 })
  await waitForHydration(page)
  await dismissOverlays(page)

  await page.locator('#lines').getByRole('button', { name: he.forms.repeaterInput.add, exact: true }).click()
  const category = page.locator('[id="lines.1.category"]')
  await expect(category).toBeFocused()
  await expect(category).toBeInViewport({ ratio: 1 })
  await category.click()
  await page.getByRole('option', { name: 'Office', exact: true }).click()
  await page.locator('input[name="lines.1.amount"]').fill('100')
  await expect(page.locator('input[name="lines.0.amount"]')).not.toHaveAttribute('required')

  const optional = page.locator('#optional')
  const note = page.locator('input[name="optional.0.note"]')
  const remove = optional.getByRole('button', {
    name: he.forms.repeaterInput.remove_aria.replace('{entry}', `${he.forms.repeaterInput.entry} 1`), exact: true,
  })
  const undo = optional.getByRole('button', { name: he.forms.repeaterInput.undo, exact: true })
  await note.fill('First note')
  await remove.click()
  await expect(note).toHaveValue('')
  await undo.click()
  await expect(note).toHaveValue('First note')
  await remove.click()
  await note.fill('Replacement note')
  await expect(undo).toHaveCount(0)
  await remove.click()
  await expect(note).toHaveValue('')
  await expect(note).not.toHaveAttribute('required')
  await page.screenshot({ path: testInfo.outputPath('optional-cleared-mobile.png') })

  async function submitOwnedResponse(expectedId?: string): Promise<string> {
    const submitted = page.waitForResponse(response =>
      response.url() === `${API_BASE_URL}/forms/${form.slug}/answer` && response.request().method() === 'POST')
    await page.getByRole('button', { name: 'Submit', exact: true }).click()
    const response = await submitted
    expect(response.ok(), await response.text()).toBe(true)
    const { submission_id: id } = await response.json()
    expect(typeof id).toBe('string')
    const ids = ownedResponses.get(form.id) || new Set<string>()
    ids.add(id)
    ownedResponses.set(form.id, ids)
    if (expectedId) expect(id).toBe(expectedId)
    await expect(page.getByText('Done', { exact: true })).toBeVisible()
    return id
  }

  const publicId = await submitOwnedResponse()
  await page.goto(`/forms/${form.slug}?submission_id=${publicId}`)
  await expect(page.locator('input[name="lines.0.amount"]')).toHaveValue('100', { timeout: 60_000 })
  await waitForHydration(page)
  await page.locator('input[name="lines.0.amount"]').fill('125')
  await note.fill('Saved note')
  await submitOwnedResponse(publicId)

  // The old answer must remain clearable even after its input is removed.
  const source = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers: form.headers })
  expect(source.ok()).toBe(true)
  const definition = await source.json()
  expect(definition).toMatchObject({ id: form.id, title: form.title, workspace_id: form.workspace_id })
  const updated = await request.put(`${API_BASE_URL}/open/forms/${form.id}`, {
    headers: form.headers,
    data: { ...definition, properties: properties.map(property => property.id === 'optional'
      ? { ...property, repeater: { fields: [{ id: 'current_note', type: 'text', name: '\u05d4\u05e2\u05e8\u05d4 \u05de\u05e2\u05d5\u05d3\u05db\u05e0\u05ea', required: true }] } }
      : property) },
  })
  expect(updated.ok(), await updated.text()).toBe(true)

  await page.goto(`/forms/${form.slug}?submission_id=${publicId}`)
  await expect(page.locator('input[name="lines.0.amount"]')).toHaveValue('125', { timeout: 60_000 })
  await waitForHydration(page)
  const currentNote = page.locator('input[name="optional.0.current_note"]')
  await expect(currentNote).toHaveValue('')
  await remove.click()
  await expect(currentNote).not.toHaveAttribute('required')
  await submitOwnedResponse(publicId)

  const saved = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers: form.headers })
  expect(saved.ok()).toBe(true)
  const { data, meta } = await saved.json()
  expect(meta.total).toBe(1)
  expect(data[0]).toMatchObject({
    submission_id: publicId,
    data: { lines: [{ category: 'Office', amount: '125', report: -125 }], optional: [] },
  })

  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page)
  await page.goto(`/forms/${form.slug}/show/submissions`)
  await expect(page.getByTestId('submission-export-trigger')).toBeEnabled({ timeout: 60_000 })
  await dismissOverlays(page)
  await page.getByTestId('submission-export-trigger').click()
  const exportModal = page.getByTestId('submission-export-modal')
  await exportModal.getByTestId('submission-export-format')
    .getByRole('radio', { name: he.editor.export.formats.csv, exact: true }).click()
  await exportModal.getByTestId('submission-export-row-mode').getByRole('radio', {
    name: he.editor.export.rows_items.replace('{group}', properties[0].name), exact: true,
  }).click()
  const downloaded = page.waitForEvent('download')
  await exportModal.getByTestId('submission-export-submit').click()
  const download = await downloaded
  const stream = await download.createReadStream()
  expect(stream).not.toBeNull()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk))
  const csv = Buffer.concat(chunks).toString('utf8')
  expect(csv).toContain(reportLabel)
  expect(csv).toContain('-125')
  expect(csv).toContain('Office')
  expect(csv).not.toContain('Saved note')
  expect(csv.trim().split(/\r?\n/)).toHaveLength(2)
  await expect(exportModal.getByTestId('submission-export-result')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('updated-item-export.png') })
  expect(pageErrors).toEqual([])
})

test('the real editor offers distinct child types and saves a hidden per-item negation', async ({
  page, request, baseURL,
}, testInfo) => {
  test.setTimeout(240_000)
  const form = await createPublicFormFixture(request, baseURL, {
    title: `${he.editor.field_options.repeater.title} ${randomUUID()}`,
    theme: 'default',
    dark_mode: 'light',
    layout_rtl: true,
    properties: invoiceProperties(false),
  }, registerFixture)
  await login(page)
  await page.goto(`/forms/${form.slug}/edit`)
  await expect(page.locator('#form-editor')).toBeVisible({ timeout: 60_000 })
  await dismissOverlays(page)
  const row = page.locator('[role="listitem"]').filter({ hasText: he.editor.field_options.repeater.title }).first()
  await row.locator('.field-settings-button').click()
  const repeaterSettings = page.locator('[data-field-settings-group="type-repeater"]')
  await expect(repeaterSettings).toBeVisible({ timeout: 30_000 })
  await repeaterSettings.getByRole('button', { name: he.editor.field_options.repeater.add_field, exact: true }).click()
  const name = page.locator('input[name^="repeater_child_name_"]').last()
  await name.fill(reportLabel)
  const childId = (await name.getAttribute('name'))!.replace('repeater_child_name_', '')
  const type = page.locator(`[id="repeater_child_type_${childId}"]`)
  await type.click()
  const types = he.editor.field_options.repeater.child_types
  for (const label of [types.text, types.number, types.select, types.date, types.computed]) {
    await expect(page.getByRole('option', { name: label, exact: true })).toHaveCount(1)
  }
  await page.getByRole('option', { name: types.computed, exact: true }).click()
  const computedSettings = repeaterSettings.locator(`[data-field-settings-group="type-computed-${childId}"]`)
  await page.locator(`[id="computed-kind-${childId}"]`).click()
  await page.getByRole('option', { name: he.editor.field_options.computed.calculation_negate, exact: true }).click()
  await computedSettings.getByRole('button', { name: he.editor.field_options.computed.insert_reference, exact: true }).click()
  const amountName = he.editor.field_options.computed.reference_entry.replace('{name}', '\u05e1\u05db\u05d5\u05dd')
  await page.getByRole('menuitem', { name: amountName, exact: true }).click()
  await expect(page.locator(`[id="computed-kind-${childId}"]`))
    .toContainText(he.editor.field_options.computed.calculation_negate)
  await page.getByRole('checkbox', { name: he.editor.field_options.repeater.child_hidden, exact: true }).last().check()
  await expect(page.getByText(he.editor.field_options.repeater.hidden_computed_help, { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('hidden-item-calculation-editor.png'), fullPage: true })

  const saved = page.waitForResponse(response =>
    response.url() === `${API_BASE_URL}/open/forms/${form.id}` && response.request().method() === 'PUT')
  await page.getByTestId('save-form-button').click()
  const response = await saved
  expect(response.ok(), await response.text()).toBe(true)
  const { form: updated } = await response.json()
  const group = updated.properties.find(property => property.id === 'lines')
  expect(group.repeater.fields.find(field => field.id === childId)).toMatchObject({
    name: reportLabel, type: 'computed', formula: '-{amount}', hidden: true, required: false,
  })
  await expect(page).toHaveURL(/\/show\//, { timeout: 30_000 })
})

async function dismissOverlays(page: Page) {
  const consent = page.getByRole('button', { name: '\u05d4\u05db\u05e8\u05d7\u05d9\u05d5\u05ea \u05d1\u05dc\u05d1\u05d3', exact: true })
  if (await consent.isVisible()) await consent.click()
  const skip = page.locator('.formy-tour-skip')
  if (await skip.isVisible()) await skip.click()
}

async function login(page: Page) {
  await page.goto('/login')
  const email = page.locator('input[name="email"]')
  const password = page.locator('input[name="password"]')
  await expect(email).toBeEnabled({ timeout: 60_000 })
  await dismissOverlays(page)
  await expect(async () => {
    if (new URL(page.url()).pathname === '/home') return
    await email.fill('e2e@example.test')
    await password.fill('Abcd@1234')
    await page.locator('form button[type="submit"]').first().click()
    await expect(page).toHaveURL(/\/home$/, { timeout: 10_000 })
  }).toPass({ timeout: 90_000 })
  await expect(page.getByTestId('dashboard-form-grid')).toBeVisible({ timeout: 30_000 })
  await page.waitForLoadState('networkidle')
  await dismissOverlays(page)
}

async function mockGoogleAccount(page: Page) {
  const provider = {
    id: 91, provider: 'google', email: 'invoice-owner@example.test',
    scopes: ['https://www.googleapis.com/auth/drive.file'],
  }
  await page.route(`${API_BASE_URL}/content/feature-flags`, async route => {
    const response = await route.fetch()
    const flags = await response.json()
    await route.fulfill({ response, json: {
      ...flags, integrations_configured: { ...flags.integrations_configured, google_sheets: true },
    } })
  })
  await page.route(`${API_BASE_URL}/open/providers`, route => route.fulfill({ json: [provider] }))
  return provider
}

test('integration recovery preserves saved settings and rejects stale replies after deletion', async ({
  page, request, baseURL,
}, testInfo) => {
  const form = await createPublicFormFixture(request, baseURL, {
    title: `Invoice workflow ${randomUUID()}`,
    theme: 'default',
    dark_mode: 'light',
    properties: [{ id: 'invoice_amount', type: 'number', name: 'Invoice amount', required: false }],
  }, registerFixture)
  const endpoint = `${API_BASE_URL}/open/forms/${form.id}/integrations`
  const webhookUrl = 'https://example.com/invoice-workflow'
  const created = await request.post(endpoint, {
    headers: form.headers,
    data: {
      integration_id: 'webhook',
      status: 'active',
      data: { webhook_url: webhookUrl, webhook_headers: null },
      logic: null,
    },
  })
  expect(created.ok(), await created.text()).toBe(true)
  const { form_integration: integration } = await created.json()
  expect(integration.form_id).toBe(form.id)

  await login(page)
  let failList = true
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET' && failList) {
      await route.fulfill({ status: 503, json: { message: 'Temporarily unavailable' } })
    } else {
      await route.continue()
    }
  })
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  await page.goto(`/forms/${form.slug}/show/integrations`)
  await dismissOverlays(page)
  await expect(page.getByText(he.forms.integrations.load_error, { exact: true }))
    .toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(he.forms.integrations.empty_title, { exact: true })).toHaveCount(0)

  failList = false
  await page.getByRole('button', { name: he.common.retry, exact: true }).click()
  const edit = page.getByRole('button', { name: he.integrations.card.edit, exact: true })
  await expect(edit).toBeVisible()
  await edit.click()
  const dialog = page.getByRole('dialog', { name: /webhook/i })
  await expect(dialog).toHaveAccessibleName(/webhook/i)
  const url = dialog.locator('input[name="data.webhook_url"]')
  await expect(url).toHaveValue(webhookUrl)
  await url.fill('https://example.test/unsaved-destination')
  await dialog.getByRole('button', { name: he.common.close, exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(edit).toBeFocused()
  await edit.click()
  await expect(url).toHaveValue(webhookUrl)
  await dialog.getByRole('button', { name: he.common.close, exact: true }).click()

  await page.getByRole('switch', { name: he.integrations.card.pause, exact: true }).click()
  await expect(page.getByRole('switch', { name: he.integrations.card.resume, exact: true })).toBeVisible()
  await edit.click()
  await expect(dialog.getByRole('switch', { name: he.integrations.status_toggle_label, exact: true }))
    .toHaveAttribute('aria-checked', 'false')
  const saved = page.waitForResponse(response =>
    response.url() === `${endpoint}/${integration.id}` && response.request().method() === 'PUT')
  await url.press('Enter')
  const response = await saved
  expect(response.ok(), await response.text()).toBe(true)
  expect((await response.json()).form_integration).toMatchObject({
    id: integration.id,
    status: 'inactive',
    data: { webhook_url: webhookUrl },
  })
  await expect(dialog).toBeHidden()
  await page.screenshot({ path: testInfo.outputPath('saved-integration.png'), fullPage: true })

  const statusEndpoint = `${endpoint}/${integration.id}/status`
  const delayedStatusMessage = `Delayed status saved ${randomUUID()}`
  let releaseStatus!: () => void
  const holdStatus = new Promise<void>(resolve => { releaseStatus = resolve })
  let statusPrepared = false
  await page.route(statusEndpoint, async route => {
    const response = await route.fetch()
    expect(response.ok()).toBe(true)
    const body = await response.json()
    statusPrepared = true
    await holdStatus
    await route.fulfill({ response, json: { ...body, message: delayedStatusMessage } })
  })
  try {
    await page.getByRole('switch', { name: he.integrations.card.resume, exact: true }).click()
    await expect.poll(() => statusPrepared).toBe(true)
    await page.getByRole('button', { name: he.integrations.card.more_actions, exact: true }).click()
    await page.getByRole('menuitem', { name: he.integrations.card.delete, exact: true }).click()
    await page.getByRole('button', { name: he.common.yes, exact: true }).click()
    await expect(page.getByText(he.integrations.card.delete_success, { exact: true })).toBeVisible()
    await expect(edit).toHaveCount(0)

    releaseStatus()
    await expect(page.getByText(delayedStatusMessage, { exact: true })).toBeVisible()
    await expect(edit).toHaveCount(0)
    await expect(page.getByText(he.forms.integrations.empty_title, { exact: true })).toBeVisible()
    const remaining = await request.get(endpoint, { headers: form.headers })
    expect(remaining.ok()).toBe(true)
    expect(await remaining.json()).toEqual([])
  } finally {
    releaseStatus()
  }
  expect(pageErrors).toEqual([])
})

test('Sheets setup previews clean columns and follows its live destination without losing a draft', async ({
  page, request, baseURL,
}, testInfo) => {
  test.setTimeout(240_000)
  const form = await createPublicFormFixture(request, baseURL, {
    title: `${he.editor.field_options.repeater.title} ${randomUUID()}`,
    theme: 'default',
    dark_mode: 'light',
    layout_rtl: true,
    properties: invoiceProperties(),
  }, registerFixture)
  const endpoint = `${API_BASE_URL}/open/forms/${form.id}/integrations`
  const provider = await mockGoogleAccount(page)
  type MockConnection = {
    id: number
    form_id: number
    integration_id: string
    oauth_id: number
    status: string
    logic: null
    provider: typeof provider
    data: Record<string, unknown>
    last_event: { status: string; reason: string } | null
  }
  let connection: MockConnection | null = null
  let setupCompleted = false
  let statusLookupFails = false
  const writes: { status: string; data: Record<string, unknown> }[] = []

  // All Google-facing reads and writes are synthetic; this test never connects
  // an account or touches a spreadsheet outside the isolated local fixture.
  await page.route(`${endpoint}/google-sheets/destinations?*`, route => route.fulfill({ json: {
    spreadsheets: [{ spreadsheet_id: 'old-file', url: 'https://docs.google.com/spreadsheets/d/old-file/edit', form_titles: ['Previous invoice form'] }],
  } }))
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') {
      if (statusLookupFails) {
        await route.fulfill({ status: 503, json: { message: 'Status temporarily unavailable' } })
        return
      }
      if (connection && setupCompleted) {
        connection = {
          ...connection,
          data: {
            ...connection.data, setup_status: 'ready', spreadsheet_id: 'new-file', sheet_id: 7,
            spreadsheet_name: 'Current invoice spreadsheet', sheet_name: 'Current allocations',
            url: 'https://docs.google.com/spreadsheets/d/new-file/edit#gid=0',
            columns: [], technical_columns_hidden: true,
          },
          last_event: { status: 'success', reason: 'sheets_setup_ready' },
        }
      }
      await route.fulfill({ json: connection ? [connection] : [] })
      return
    }
    expect(route.request().method()).toBe('POST')
    const body = route.request().postDataJSON()
    writes.push(body)
    connection = {
      id: 90001, form_id: form.id, integration_id: 'google_sheets',
      oauth_id: provider.id, status: body.status, logic: null, provider,
      data: { ...body.data, setup_status: 'pending' }, last_event: null,
    }
    await route.fulfill({ status: 201, json: { message: 'Saved', form_integration: connection } })
  })
  await page.route(`${endpoint}/90001`, async route => {
    expect(route.request().method()).toBe('PUT')
    expect(connection).not.toBeNull()
    const body = route.request().postDataJSON()
    writes.push(body)
    connection = { ...connection!, status: body.status }
    await route.fulfill({ json: { message: 'Saved', form_integration: connection } })
  })

  await login(page)
  await page.goto(`/forms/${form.slug}/show/integrations?integration=google_sheets`)
  const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await expect(dialog).toHaveAccessibleName(/Google Sheets/)
  await dialog.getByRole('radio', { name: provider.email, exact: true }).click()
  await dialog.locator('[id="data.row_mode"]').getByRole('radio')
    .filter({ hasText: he.integrations.google_sheets.row_mode_items }).click()
  await dialog.locator('[id="data.item_header_style"]').click()
  await page.getByRole('option', { name: he.integrations.google_sheets.item_header_field, exact: true }).click()
  const technical = dialog.getByRole('switch', { name: he.integrations.google_sheets.technical_columns_label, exact: true })
  await expect(technical).toHaveAttribute('aria-checked', 'true')
  await technical.click()

  await dialog.getByRole('button', {
    name: he.integrations.google_sheets.row_preview_show_all.replace('{count}', '8'), exact: true,
  }).click()
  const headers = await dialog.locator('thead th').allTextContents()
  expect(headers).toContain(reportLabel)
  expect(headers).not.toContain(`${he.editor.field_options.repeater.title}: ${reportLabel}`)
  expect(headers).not.toContain(he.integrations.google_sheets.row_preview_response_ref)
  expect(headers).not.toContain(he.integrations.google_sheets.row_preview_item_number)
  await dialog.locator('[id="data.mode"]').getByRole('radio')
    .filter({ hasText: he.integrations.google_sheets.destination_existing }).click()
  await dialog.locator('[id="data.spreadsheet_id"]').click()
  await page.getByRole('option').filter({ hasText: 'Previous invoice form' }).click()
  await dialog.locator('[id="data.mode"]').getByRole('radio')
    .filter({ hasText: he.integrations.google_sheets.destination_new }).click()
  await dialog.locator('figure').scrollIntoViewIfNeeded()
  const reportingHeader = dialog.getByRole('columnheader', { name: reportLabel, exact: true })
  await reportingHeader.scrollIntoViewIfNeeded()
  await expect(reportingHeader).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: testInfo.outputPath('clean-sheets-column-preview.png') })

  await dialog.getByRole('button', { name: he.common.save, exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(writes[0]).toMatchObject({
    data: { mode: 'new', spreadsheet_id: null, sheet_id: null, row_mode: 'items', repeater_field_id: 'lines', item_header_style: 'field', show_technical_columns: false },
  })

  await page.getByRole('button', { name: he.integrations.card.edit, exact: true }).click()
  await expect(dialog.getByText(he.integrations.google_sheets.pending_title, { exact: true })).toBeVisible()
  const status = dialog.getByRole('switch', { name: he.integrations.status_toggle_label, exact: true })
  await status.click()
  await expect(dialog.getByText(he.integrations.google_sheets.paused_help, { exact: true })).toBeVisible()
  // Let the bounded automatic polling end; a slow queue must remain recoverable
  // without recreating the connection or throwing away settings in this window.
  await page.waitForTimeout(31_000)
  statusLookupFails = true
  await dialog.getByRole('button', { name: he.integrations.google_sheets.setup_refresh, exact: true }).click()
  await expect(dialog.getByText(he.integrations.google_sheets.setup_refresh_error, { exact: true })).toBeVisible()
  await expect(status).toHaveAttribute('aria-checked', 'false')
  statusLookupFails = false
  setupCompleted = true
  await dialog.getByRole('button', { name: he.integrations.google_sheets.setup_refresh, exact: true }).click()
  await expect(dialog.getByText('Current invoice spreadsheet', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByText('Current allocations', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('link', { name: he.integrations.google_sheets.locked_open, exact: true }))
    .toHaveAttribute('href', 'https://docs.google.com/spreadsheets/d/new-file/edit#gid=7')
  await expect(status).toHaveAttribute('aria-checked', 'false')
  await expect(technical).toHaveAttribute('aria-checked', 'false')
  await dialog.getByRole('button', { name: he.common.save, exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(writes[1].status).toBe('inactive')
})

test('failed Sheets destination and tab lookups recover without losing choices, and tab errors stay actionable', async ({
  page, request, baseURL,
}, testInfo) => {
  const form = await createPublicFormFixture(request, baseURL, {
    title: `Invoice destination recovery ${randomUUID()}`,
    theme: 'default', dark_mode: 'light', properties: invoiceProperties(),
  }, registerFixture)
  const endpoint = `${API_BASE_URL}/open/forms/${form.id}/integrations`
  const provider = await mockGoogleAccount(page)
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const tabError = 'This tab is no longer available. Choose another tab.'
  let directoryFails = true
  let tabsFail = true
  let connection: Record<string, unknown> | null = null
  const writes: { status: string; data: Record<string, unknown> }[] = []
  await page.route(`${endpoint}/google-sheets/destinations?*`, route => directoryFails
    ? route.fulfill({ status: 503, json: { message: 'Directory temporarily unavailable' } })
    : route.fulfill({ json: { spreadsheets: [{
      spreadsheet_id: 'existing-file',
      spreadsheet_name: 'Accounts 2026',
      form_titles: ['Existing invoice form'],
      url: 'https://docs.google.com/spreadsheets/d/existing-file/edit',
    }] } }))
  await page.route(`${endpoint}/google-sheets/destinations/existing-file/sheets?*`, route => tabsFail
    ? route.fulfill({ status: 503, json: { message: 'Tabs temporarily unavailable' } })
    : route.fulfill({ json: { sheets: [{ id: 0, name: 'First tab' }, { id: 7, name: 'Finance tab' }] } }))
  await page.route(endpoint, async route => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: connection ? [connection] : [] })
      return
    }
    expect(route.request().method()).toBe('POST')
    const body = route.request().postDataJSON()
    writes.push(body)
    if (writes.length === 1) {
      await route.fulfill({ status: 422, json: {
        message: 'Review the highlighted field.',
        errors: { 'data.sheet_id': [tabError] },
      } })
      return
    }
    connection = {
      id: 90002, form_id: form.id, integration_id: 'google_sheets', provider,
      oauth_id: provider.id, status: body.status, logic: null,
      data: { ...body.data, setup_status: 'ready', columns: [],
        url: 'https://docs.google.com/spreadsheets/d/existing-file/edit#gid=0' },
      last_event: null,
    }
    await route.fulfill({ status: 201, json: { message: 'Saved', form_integration: connection } })
  })

  await login(page)
  await page.goto(`/forms/${form.slug}/show/integrations?integration=google_sheets`)
  const dialog = page.getByRole('dialog', { name: 'Google Sheets', exact: true })
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await dialog.getByRole('radio', { name: provider.email, exact: true }).click()
  const status = dialog.getByRole('switch', { name: he.integrations.status_toggle_label, exact: true })
  await status.click()
  const retryDirectory = dialog.getByRole('button', { name: he.integrations.google_sheets.destinations_retry, exact: true })
  await expect(retryDirectory).toBeVisible({ timeout: 30_000 })
  directoryFails = false
  await retryDirectory.click()
  await dialog.locator('[id="data.mode"]').getByRole('radio')
    .filter({ hasText: he.integrations.google_sheets.destination_existing }).click()
  await dialog.locator('[id="data.spreadsheet_id"]').click()
  await expect(page.getByRole('option').filter({ hasText: 'Accounts 2026' })).toBeVisible()
  await page.getByRole('option').filter({ hasText: 'Existing invoice form' }).click()
  const tab = dialog.locator('[id="data.sheet_id"]')
  const retryTabs = dialog.getByRole('button', { name: he.integrations.google_sheets.tabs_retry, exact: true })
  await expect(retryTabs).toBeVisible()
  await expect(tab).toHaveCount(0)
  tabsFail = false
  await retryTabs.click()
  await tab.click()
  await page.getByRole('option', { name: 'Finance tab', exact: true }).click()
  await expect(status).toHaveAttribute('aria-checked', 'false')
  await dialog.getByRole('button', { name: he.common.save, exact: true }).click()
  await expect(dialog.getByText(tabError, { exact: true })).toBeVisible()
  await expect(tab).toHaveAttribute('aria-invalid', 'true')
  await expect(tab).toBeFocused()
  await page.setViewportSize({ width: 390, height: 900 })
  expect(await dialog.evaluate(element => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: testInfo.outputPath('recoverable-tab-validation.png') })
  await tab.click()
  await page.getByRole('option', { name: 'First tab', exact: true }).click()
  await expect(dialog.getByText(tabError, { exact: true })).toHaveCount(0)
  await dialog.getByRole('button', { name: he.common.save, exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(writes).toHaveLength(2)
  expect(writes[0]).toMatchObject({ status: 'inactive', data: { mode: 'existing', spreadsheet_id: 'existing-file', sheet_id: 7 } })
  expect(writes[1]).toMatchObject({ status: 'inactive', data: { mode: 'existing', spreadsheet_id: 'existing-file', sheet_id: 0 } })
  expect(pageErrors).toEqual([])
})
