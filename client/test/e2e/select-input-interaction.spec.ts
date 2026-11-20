import { expect, test, type APIRequestContext, type Page, type TestInfo } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import en from '../../i18n/lang/en.json' with { type: 'json' }
import he from '../../i18n/lang/he.json' with { type: 'json' }
import { API_BASE_URL, createPublicFormFixture, removePublicFormFixture, type OwnedPublicForm } from './helpers/owned-public-form'
import { retryRateLimitedRequest } from './helpers/rate-limited-request'

const ownedForms = new Map<string, OwnedPublicForm>()
const observed = new Map<string, { writes: string[], errors: string[] }>()
const options = ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta']
test.setTimeout(120_000)

test.afterEach(async ({ page, request }, testInfo) => {
  await page.close()
  const owned = ownedForms.get(testInfo.testId)
  if (owned) {
    await removePublicFormFixture(request, owned)
    ownedForms.delete(testInfo.testId)
  }
  const activity = observed.get(testInfo.testId)
  if (activity) {
    expect(activity.writes).toEqual([])
    expect(activity.errors).toEqual([])
    observed.delete(testInfo.testId)
  }
})

async function openControls(
  page: Page,
  request: APIRequestContext,
  baseURL: string | undefined,
  testInfo: TestInfo,
  language: 'en' | 'he' = 'en',
) {
  const copy = language === 'he' ? he : en
  const ids = { single: randomUUID(), multiple: randomUUID(), disabled: randomUUID(), special: randomUUID() }
  const labels = language === 'he'
    ? {
        single: copy.forms.branding.created_with,
        multiple: copy.forms.branding.privacy_policy,
        disabled: copy.forms.branding.report_content,
        special: copy.forms.branding.create_your_own,
      }
    : { single: 'Searchable choice', multiple: 'Limited multiple choice', disabled: 'Read-only choice', special: 'Special names' }
  const field = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
    id, name, type: 'select', placeholder: language === 'he' ? copy.forms.select.search : 'Choose an option',
    required: false, hidden: false, disabled: false, without_dropdown: false, use_focused_selector: false,
    allow_creation: false, select: { options: options.map(name => ({ name })) }, ...extra,
  })
  const introduction = `<p>${`${Object.values(copy.forms.branding).join('. ')}. `.repeat(6)}</p>`
  const form = await createPublicFormFixture(request, baseURL, {
    title: `${copy.forms.branding.create_your_own} ${randomUUID()}`,
    theme: 'default', dark_mode: 'light', language: 'he', layout_rtl: true,
    auto_save: false, enable_partial_submissions: false,
    properties: [
      { id: randomUUID(), type: 'nf-text', name: copy.forms.branding.created_with, content: introduction },
      field(ids.single, labels.single),
      field(ids.multiple, labels.multiple, {
        type: 'multi_select', max_selection: 1, allow_creation: true,
        multi_select: { options: options.map(name => ({ name })) },
      }),
      field(ids.disabled, labels.disabled, { disabled: true }),
      field(ids.special, labels.special, {
        select: { options: ['constructor', 'toString', '__proto__'].map(name => ({ name })) },
      }),
    ],
  }, owned => ownedForms.set(testInfo.testId, owned))
  const saved = await retryRateLimitedRequest(() => request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers: form.headers }))
  expect(saved.ok(), `Saved control fixture HTTP ${saved.status()}`).toBe(true)
  const persisted = await saved.json()
  expect(persisted).toMatchObject({ language: 'he', layout_rtl: true })
  expect(persisted.properties[0]).toMatchObject({ type: 'nf-text', content: introduction })
  expect(persisted.properties.find((property: { id: string }) => property.id === ids.disabled)).toMatchObject({ disabled: true })

  const activity = { writes: [] as string[], errors: [] as string[] }
  observed.set(testInfo.testId, activity)
  page.on('pageerror', error => activity.errors.push(error.message))
  const origins = new Set([new URL(baseURL!).origin, new URL(API_BASE_URL).origin])
  await page.route('**/*', route => {
    const outgoing = route.request()
    const url = new URL(outgoing.url())
    if (/^https?:$/.test(url.protocol) && !origins.has(url.origin)) return route.abort('blockedbyclient')
    if (url.origin !== new URL(API_BASE_URL).origin) return route.continue()
    if (outgoing.method() === 'POST' && url.pathname === '/audit/events') {
      return route.fulfill({ status: 204, body: '' })
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(outgoing.method())) return route.continue()
    activity.writes.push(`${outgoing.method()} ${url.pathname}`)
    return route.abort('blockedbyclient')
  })
  await page.goto(`/forms/${form.slug}`)
  await page.waitForLoadState('networkidle')
  // The server-rendered triggers are visible before Vue hydrates them, and a
  // click that lands in between opens nothing.
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
  const trigger = (id: string) => page.locator(`button[id="${id}"]`)
  await expect(trigger(ids.single)).toBeVisible()
  return { form, ids, copy, trigger, persisted }
}

for (const language of ['en', 'he'] as const) {
  test(`public ${language} authored text drives language inference with the same stored language metadata`, async ({ page, request, baseURL }, testInfo) => {
    const controls = await openControls(page, request, baseURL, testInfo, language)
    const direction = language === 'he' ? 'rtl' : 'ltr'
    await expect(page.locator('html')).toHaveAttribute('lang', language)
    await expect(page.locator('html')).toHaveAttribute('dir', direction)
    await expect(page.locator('.open-complete-form')).toHaveAttribute('dir', direction)
    await expect(page.locator('.formy-branding-footer').getByRole('link', {
      name: controls.copy.forms.branding.privacy_policy, exact: true,
    })).toBeVisible()
    await controls.trigger(controls.ids.single).click()
    await expect(page.getByPlaceholder(controls.copy.forms.select.search, { exact: true })).toHaveAttribute('dir', direction)
    await testInfo.attach('public-form-language', {
      contentType: 'application/json',
      body: JSON.stringify({
        savedLanguage: controls.persisted.language, savedRtl: controls.persisted.layout_rtl,
        effectiveLanguage: await page.locator('html').getAttribute('lang'),
        effectiveDirection: await page.locator('.open-complete-form').getAttribute('dir'),
      }),
    })
  })

  test(`selected-value clearing is named and keyboard-operable in ${language}`, async ({ page, request, baseURL }, testInfo) => {
    const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo, language)
    const input = trigger(ids.single)
    await input.click()
    await page.getByRole('option', { name: 'Alpha', exact: true }).click()
    await expect(input).toContainText('Alpha')
    const clear = input.locator('..').locator('button').last()
    await expect.soft(clear).toHaveAccessibleName(copy.forms.submissions.clear_selection)
    await input.focus()
    await page.keyboard.press('Tab')
    await expect(clear).toBeFocused()
    await clear.press('Enter')
    await expect(input).not.toContainText('Alpha')
    await expect(input).toBeFocused()
  })
}

for (const width of [390, 1440]) {
  test(`Hebrew search-clear stays inside the dropdown at ${width}px`, async ({ page, request, baseURL }, testInfo) => {
    await page.setViewportSize({ width, height: 900 })
    const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo, 'he')
    await trigger(ids.single).click()
    const search = page.getByPlaceholder(copy.forms.select.search, { exact: true })
    await search.fill('Al')
    const clear = page.getByRole('button', { name: copy.forms.submissions.clear_search, exact: true })
    await expect(clear).toBeVisible()
    await expect(search).toHaveAttribute('dir', 'rtl')
    const buttonBox = await clear.boundingBox()
    const dropdownBox = await page.getByRole('listbox').boundingBox()
    expect(buttonBox).not.toBeNull()
    expect(dropdownBox).not.toBeNull()
    expect(buttonBox!.x).toBeGreaterThanOrEqual(dropdownBox!.x - 1)
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(dropdownBox!.x + dropdownBox!.width + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await page.screenshot({ path: testInfo.outputPath(`select-search-he-${width}.png`), animations: 'disabled' })
  })
}

test('a read-only dropdown is disabled and skipped during keyboard navigation', async ({ page, request, baseURL }, testInfo) => {
  const { ids, trigger } = await openControls(page, request, baseURL, testInfo)
  await expect.soft(trigger(ids.disabled)).toBeDisabled()
  await trigger(ids.multiple).focus()
  await page.keyboard.press('Tab')
  await expect(trigger(ids.special)).toBeFocused()
})

test('search Escape clears once before closing and restoring trigger focus', async ({ page, request, baseURL }, testInfo) => {
  const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo)
  const input = trigger(ids.single)
  await input.click()
  const search = page.getByPlaceholder(copy.forms.select.search, { exact: true })
  await search.fill('Al')
  await expect(page.getByRole('option', { name: 'Beta', exact: true })).toBeHidden()
  await search.press('Escape')
  await expect(page.getByRole('listbox')).toBeVisible()
  await expect(search).toHaveValue('')
  await expect(search).toBeFocused()
  await search.press('Escape')
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(input).toBeFocused()
})

test('search can be cleared with Tab and Enter or Space without selecting an option', async ({ page, request, baseURL }, testInfo) => {
  const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo)
  const input = trigger(ids.single)
  await input.click()
  const search = page.getByPlaceholder(copy.forms.select.search, { exact: true })
  for (const key of ['Enter', 'Space']) {
    await search.fill('Al')
    await search.press('ArrowDown')
    const clear = page.getByRole('listbox').locator('button, [role="button"]').first()
    await expect(clear).toHaveAccessibleName(copy.forms.submissions.clear_search)
    await search.press('Tab')
    await expect(clear).toBeFocused()
    await clear.press(key)
    await expect(page.getByRole('listbox')).toBeVisible()
    await expect(search).toHaveValue('')
    await expect(search).toBeFocused()
    await expect(input).not.toContainText('Alpha')
  }
  await search.fill('zzzzzzzz')
  await expect(page.getByRole('option', { name: 'Alpha', exact: true })).toBeHidden()
  const clear = page.getByRole('button', { name: copy.forms.submissions.clear_search, exact: true })
  await search.press('Tab')
  await expect(clear).toBeFocused()
  await clear.press('Escape')
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(input).toBeFocused()
})

test('opening another dropdown keeps focus on the new control', async ({ page, request, baseURL }, testInfo) => {
  const { ids, trigger } = await openControls(page, request, baseURL, testInfo)
  await trigger(ids.single).click()
  await trigger(ids.special).click()
  await expect(trigger(ids.single)).toHaveAttribute('aria-expanded', 'false')
  const dropdown = page.locator(`[id="${ids.special}-listbox"]`)
  await expect(dropdown).toBeVisible()
  await expect(dropdown).toBeFocused()
})

test('a keyboard choice returns focus to the trigger', async ({ page, request, baseURL }, testInfo) => {
  const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo)
  const input = trigger(ids.single)
  await input.click()
  const search = page.getByPlaceholder(copy.forms.select.search, { exact: true })
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(input).toContainText('Alpha')
  await expect(page.getByRole('listbox')).toBeHidden()
  await expect(input).toBeFocused()
})

test('selecting a searched single choice clears its query before reopening', async ({ page, request, baseURL }, testInfo) => {
  const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo)
  const input = trigger(ids.single)
  await input.click()
  const search = page.getByPlaceholder(copy.forms.select.search, { exact: true })
  await search.fill('Al')
  await expect(page.getByRole('option', { name: 'Beta', exact: true })).toBeHidden()
  await page.getByRole('option', { name: 'Alpha', exact: true }).click()
  await expect(input).toBeFocused()
  await input.click()

  await expect(search).toHaveValue('')
  await expect(page.getByRole('option', { name: 'Beta', exact: true })).toBeVisible()
})

test('a capped multiple choice announces unavailable options and still allows deselection', async ({ page, request, baseURL }, testInfo) => {
  const { ids, trigger } = await openControls(page, request, baseURL, testInfo)
  await trigger(ids.multiple).click()
  const first = page.getByRole('option', { name: 'Alpha', exact: true })
  const second = page.getByRole('option', { name: 'Beta', exact: true })
  await first.click()
  await expect(first).toHaveAttribute('aria-selected', 'true')
  await expect(second).toHaveAttribute('aria-disabled', 'true')
  await first.click()
  await expect(first).toHaveAttribute('aria-selected', 'false')
  await expect(second).not.toHaveAttribute('aria-disabled', 'true')
  await second.click()
  await expect(second).toHaveAttribute('aria-selected', 'true')
})

test('creating a custom choice cannot bypass the selection cap', async ({ page, request, baseURL }, testInfo) => {
  const { ids, copy, trigger } = await openControls(page, request, baseURL, testInfo)
  const input = trigger(ids.multiple)
  await input.click()
  await page.getByRole('option', { name: 'Alpha', exact: true }).click()
  const search = page.getByPlaceholder(copy.forms.select.searchOrTypeToCreateNew, { exact: true })
  await search.fill('Brand new choice')
  await expect(page.getByRole('option', { name: 'Alpha', exact: true })).toBeHidden()
  const create = page.locator('[role="option"][id$="-create-option"]')
  await expect.soft(create).toHaveAttribute('aria-disabled', 'true')
  await search.press('Enter')
  await expect(input).toContainText('Alpha')
  await expect(input).not.toContainText('Brand new choice')
  await search.fill('')
  await page.getByRole('option', { name: 'Alpha', exact: true }).click()
  await search.fill('Brand new choice')
  await expect(page.getByRole('option', { name: 'Alpha', exact: true })).toBeHidden()
  await expect(create).not.toHaveAttribute('aria-disabled', 'true')
  await search.press('Enter')
  await expect(input).toContainText('Brand new choice')
  await expect(input).not.toContainText('Alpha')
})

test('ordinary choices named constructor, toString and __proto__ can all be selected', async ({ page, request, baseURL }, testInfo) => {
  const { ids, trigger } = await openControls(page, request, baseURL, testInfo)
  const input = trigger(ids.special)
  for (const value of ['constructor', 'toString', '__proto__']) {
    await input.click()
    await page.getByRole('option', { name: value, exact: true }).click()
    await expect(input).toContainText(value)
  }
})
