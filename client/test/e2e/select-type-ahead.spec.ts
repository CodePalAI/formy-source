import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { randomUUID } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import he from '../../i18n/lang/he.json' with { type: 'json' }
import {
  API_BASE_URL,
  createPublicFormFixture,
  removePublicFormFixture,
  type OwnedPublicForm,
} from './helpers/owned-public-form'

// Typing in a dropdown and pressing Enter, on a classic RTL form: the match
// the list highlights is the answer, a genuinely new value is added, and the
// typed fragment is never saved in place of the option it starts.
test.setTimeout(180_000)

// Invented labels shaped like real ones: several words, gershayim, shared prefixes.
const SUPPLIERS = [
  'אלפא שירותים', 'בטא הסעות', 'גמא ציוד משרדי', 'דלתא כיבוד וארוחות', 'אפסילון הדרכות',
  'זטא תקשורת', 'תשפ"ה', 'תשפ"ו', 'תשפ"ז', 'ע"י אומגה',
]
const GREEK = [
  'אלפא', 'בטא', 'גמא', 'דלתא', 'אפסילון', 'זטא', 'אטא', 'תטא', 'יוטא', 'קפא', 'למדא', 'מו',
  'נו', 'קסי', 'אומיקרון', 'פי', 'רו', 'סיגמא', 'טאו', 'יפסילון', 'פיי', 'כי', 'פסי', 'אומגה',
]
const BUDGET_LINES = [
  ...GREEK.map(letter => `פרויקט ${letter}`),
  ...['ב', 'ג', 'ד', 'ה', 'ו', 'ז'].map(letter => `שנת תשפ"${letter}`),
]
const DISTRICTS = ['צפון', 'חיפה', 'מרכז', 'תל אביב', 'ירושלים', 'דרום']

const fixtures = new Map<string, OwnedPublicForm>()
// Responses each test sent to the form it created, so cleanup removes exactly those.
const ownedResponses = new Map<number, number>()

const select = (id: string, name: string, options: string[], extra: Record<string, unknown> = {}) => ({
  id, name, type: 'select', required: false, hidden: false, disabled: false, without_dropdown: false,
  use_focused_selector: false, allow_creation: false, select: { options: options.map(option => ({ id: option, name: option })) },
  ...extra,
})

async function openForm(page: Page, request: APIRequestContext, baseURL: string | undefined) {
  const form = await createPublicFormFixture(request, baseURL, {
    title: `${he.forms.select.create} ${randomUUID()}`,
    theme: 'default', dark_mode: 'light', language: 'he', layout_rtl: true,
    auto_save: false, enable_partial_submissions: false,
    properties: [
      select('supplier', 'ספק', SUPPLIERS, { allow_creation: true }),
      select('district', 'מחוז', DISTRICTS),
      {
        id: 'items', type: 'repeater', name: 'שורות הוצאה', required: false, min_entries: 1, max_entries: 3,
        add_label: he.forms.repeaterInput.add, entry_label: he.forms.repeaterInput.entry,
        repeater: { version: 2, fields: [{
          id: 'line', type: 'select', name: 'סעיף', required: false, allow_creation: true,
          select: { options: BUDGET_LINES.map(option => ({ id: option, name: option })) },
        }] },
      },
    ],
  }, owned => fixtures.set(test.info().testId, owned))

  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(`/forms/${form.slug}`)
  await page.waitForLoadState('networkidle')
  await expect(page.locator('button[id="supplier"]')).toBeEnabled({ timeout: 60_000 })
  await expect.poll(() => page.locator('#__nuxt').evaluate(root =>
    Reflect.get(root, '__vue_app__')?.config.globalProperties.$nuxt?.isHydrating,
  ), { timeout: 60_000 }).toBe(false)
  return { form, errors }
}

// Purging the form removes the responses this test sent to it, once their
// count shows nobody else answered it.
async function purgeAnsweredForm(request: APIRequestContext, form: OwnedPublicForm, sent: number) {
  const { headers } = form
  const lookup = await request.get(`${API_BASE_URL}/open/forms/${form.slug}`, { headers })
  expect(lookup.ok()).toBe(true)
  const current = await lookup.json()
  expect(current).toMatchObject({ id: form.id, slug: form.slug, title: form.title, workspace_id: form.workspace_id })
  const submissions = await request.get(`${API_BASE_URL}/open/forms/${form.id}/submissions`, { headers })
  expect(submissions.ok()).toBe(true)
  expect((await submissions.json()).meta.total, 'Refusing to remove responses this test did not send').toBe(sent)
  const deleted = await request.delete(`${API_BASE_URL}/open/forms/${form.id}`, {
    headers, data: { expected_revision: current.definition_revision },
  })
  expect(deleted.ok(), `Soft deletion HTTP ${deleted.status()}`).toBe(true)
  const purged = await request.delete(`${API_BASE_URL}/open/forms/${form.slug}/force`, {
    headers, data: { expected_revision: (await deleted.json()).definition_revision },
  })
  expect(purged.ok(), `Permanent deletion HTTP ${purged.status()}`).toBe(true)
}

test.afterEach(async ({ page, request }, testInfo) => {
  await page.close()
  const form = fixtures.get(testInfo.testId)
  if (!form) return
  const sent = ownedResponses.get(form.id)
  if (sent) await purgeAnsweredForm(request, form, sent)
  else await removePublicFormFixture(request, form)
  ownedResponses.delete(form.id)
  fixtures.delete(testInfo.testId)
})

function dropdown(page: Page, id: string) {
  const trigger = page.locator(`button[id="${id}"]`)
  const listbox = page.locator(`[id="${id}-listbox"]`)
  const search = listbox.locator('input[type="text"]')
  return {
    trigger,
    listbox,
    search,
    createRow: page.locator(`[id="${id}-create-option"]`),
    // The row the search box points at, as assistive technology reads it.
    async active() {
      const target = await search.getAttribute('aria-activedescendant')
      return target ? (await page.locator(`[id="${target}"]`).innerText()).trim() : null
    },
    async open() {
      // A cold dev server can reload the page the first time a popover's code
      // loads; retry the click until the search box really has focus.
      await expect(async () => {
        if (!(await listbox.isVisible())) await trigger.click()
        await expect(search).toBeFocused({ timeout: 2_000 })
      }).toPass({ timeout: 30_000 })
    },
  }
}

async function typeAndWait(control: ReturnType<typeof dropdown>, text: string, active: string | null) {
  await control.search.pressSequentially(text)
  await expect.poll(() => control.active()).toEqual(active)
}

async function shot(target: Page | Locator, name: string) {
  await target.screenshot({ path: test.info().outputPath(name), animations: 'disabled' })
  await test.info().attach(name, { path: test.info().outputPath(name), contentType: 'image/png' })
}

test('Enter picks the highlighted match, adds new answers and never saves a typed fragment', async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const { form, errors } = await openForm(page, request, baseURL)
  const supplier = dropdown(page, 'supplier')
  const createLabel = (text: string) => `${he.forms.select.create} ${text}`

  // A prefix of a multi-word option, then Enter: the whole option.
  await supplier.open()
  await typeAndWait(supplier, 'דלתא כי', 'דלתא כיבוד וארוחות')
  await expect(supplier.createRow).toBeVisible()
  await shot(supplier.listbox, 'creation-prefix-highlight.png')
  await supplier.search.press('Enter')
  await expect(supplier.listbox).toBeHidden()
  await expect(supplier.trigger).toContainText('דלתא כיבוד וארוחות')
  await expect(supplier.trigger).toBeFocused()

  // The habit people learned before: type, ArrowDown, Enter. The first arrow
  // press starts at the top of the list, so it still picks the first match.
  await supplier.open()
  await typeAndWait(supplier, 'אלפא', 'אלפא שירותים')
  await supplier.search.press('ArrowDown')
  await expect.poll(() => supplier.active()).toBe('אלפא שירותים')
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toContainText('אלפא שירותים')

  // A fast typist presses Enter before the search debounce has run.
  await supplier.open()
  await supplier.search.pressSequentially('גמא', { delay: 0 })
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toContainText('גמא ציוד משרדי')

  // Typed without gershayim: the existing option, and no row offering a copy.
  await supplier.open()
  await typeAndWait(supplier, 'תשפז', 'תשפ"ז')
  await expect(supplier.createRow).toBeHidden()
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toContainText('תשפ"ז')

  // Typing the current answer and pressing Enter keeps it.
  await supplier.open()
  await typeAndWait(supplier, 'תשפ"ז', 'תשפ"ז')
  await supplier.search.press('Enter')
  await expect(supplier.listbox).toBeHidden()
  await expect(supplier.trigger).toContainText('תשפ"ז')

  // A genuinely new name: the create row is the target.
  await supplier.open()
  await typeAndWait(supplier, 'אומיקרון הפקות', createLabel('אומיקרון הפקות'))
  await shot(supplier.listbox, 'creation-new-value-create-row.png')
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toContainText('אומיקרון הפקות')

  // The typed prefix itself, chosen deliberately with the arrow key.
  await supplier.open()
  await typeAndWait(supplier, 'בטא', 'בטא הסעות')
  await supplier.search.press('ArrowDown')
  await expect.poll(() => supplier.active()).toBe('בטא הסעות')
  await supplier.search.press('ArrowDown')
  await expect.poll(() => supplier.active()).toBe(createLabel('בטא'))
  await expect(supplier.createRow).toHaveClass(/bg-gray-100/)
  await expect(supplier.listbox).toHaveAccessibleName('ספק')
  await shot(supplier.listbox, 'creation-arrow-to-create-row-rtl.png')
  const axe = await new AxeBuilder({ page }).include(`[id="supplier-listbox"]`)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  const violations = axe.violations.map(({ id, impact, nodes }) => ({ id, impact, targets: nodes.map(node => node.target) }))
  writeFileSync(test.info().outputPath('axe-open-dropdown.json'), JSON.stringify(violations, null, 2))
  // The listbox wraps its own search box, which axe flagged before this
  // behaviour existed. Anything else is new.
  const preExisting = ['aria-required-children']
  expect(violations.filter(violation => !preExisting.includes(violation.id))).toEqual([])
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toHaveText(/^\s*בטא\s*$/)

  // Back to an option for the stored answer.
  await supplier.open()
  await typeAndWait(supplier, 'תשפז', 'תשפ"ז')
  await supplier.search.press('Enter')

  // A dropdown that takes no new answers: a prefix selects, a miss does nothing.
  const district = dropdown(page, 'district')
  await district.open()
  await typeAndWait(district, 'ירו', 'ירושלים')
  await expect(district.createRow).toHaveCount(0)
  await shot(district.listbox, 'searchable-prefix-highlight.png')
  await district.search.press('Enter')
  await expect(district.trigger).toContainText('ירושלים')
  await district.open()
  await district.search.pressSequentially('ממממ')
  await expect(district.listbox.getByRole('option')).toHaveCount(0)
  await district.search.press('Enter')
  await expect(district.listbox).toBeVisible()
  await district.search.press('Escape')
  await district.search.press('Escape')
  await expect(district.trigger).toContainText('ירושלים')

  // Inside a repeated item: thirty options, a prefix and a new value.
  const first = dropdown(page, 'items.0.line')
  await first.open()
  await typeAndWait(first, 'פרויקט אומ', 'פרויקט אומיקרון')
  await shot(first.listbox, 'repeater-prefix-highlight.png')
  await first.search.press('Enter')
  await expect(first.trigger).toContainText('פרויקט אומיקרון')
  await page.locator('#items').getByRole('button', { name: he.forms.repeaterInput.add, exact: true }).click()
  const second = dropdown(page, 'items.1.line')
  await second.open()
  await typeAndWait(second, 'שנת תשפח', createLabel('שנת תשפח'))
  await second.search.press('Enter')
  await expect(second.trigger).toContainText('שנת תשפח')

  const answer = page.waitForRequest(outgoing =>
    outgoing.url() === `${API_BASE_URL}/forms/${form.slug}/answer` && outgoing.method() === 'POST')
  const response = page.waitForResponse(incoming =>
    incoming.url() === `${API_BASE_URL}/forms/${form.slug}/answer` && incoming.request().method() === 'POST')
  await page.getByRole('button', { name: 'Submit', exact: true }).click()
  const payload = (await answer).postDataJSON()
  const result = await response
  expect(result.ok(), await result.text()).toBe(true)
  ownedResponses.set(form.id, 1)
  expect(payload).toMatchObject({
    supplier: 'תשפ"ז',
    district: 'ירושלים',
    items: [{ line: 'פרויקט אומיקרון' }, { line: 'שנת תשפח' }],
  })
  expect(errors).toEqual([])
})

test('on a phone, the highlighted match and the create row read right to left', async ({ page, request, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { errors } = await openForm(page, request, baseURL)
  const supplier = dropdown(page, 'supplier')

  await supplier.open()
  await typeAndWait(supplier, 'אפס', 'אפסילון הדרכות')
  await shot(page, 'mobile-prefix-highlight.png')
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toContainText('אפסילון הדרכות')

  await supplier.open()
  await typeAndWait(supplier, 'זטא', 'זטא תקשורת')
  await supplier.search.press('ArrowDown')
  await supplier.search.press('ArrowDown')
  await expect.poll(() => supplier.active()).toBe(`${he.forms.select.create} זטא`)
  await expect(supplier.search).toHaveAttribute('dir', 'rtl')
  const row = await supplier.createRow.boundingBox()
  const list = await supplier.listbox.boundingBox()
  expect(row && list && row.x >= list.x - 1 && row.x + row.width <= list.x + list.width + 1).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391)
  await shot(page, 'mobile-create-row-highlight-rtl.png')
  await supplier.search.press('Enter')
  await expect(supplier.trigger).toContainText('זטא')
  await expect(supplier.trigger).not.toContainText('תקשורת')
  expect(errors).toEqual([])
})
