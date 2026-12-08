// The how-to scenes. Each one is a real job done in the real product on a
// local stack with demo data only. Narration is plain Hebrew for business
// owners; it states only what the screen shows, and follows
// docs/competitive/positioning-and-claims.md (for example: the user shares the
// link over WhatsApp themselves; Formy does not send WhatsApp messages).

import { readFileSync, writeFileSync } from 'node:fs'
import { wait } from './recorder.mjs'

// Signed-in setup that is not part of the video: open the creation wizard for
// a template and save the form, returning the created form.
export async function createFromTemplate(page, base, api, slug) {
  await page.goto(`${base}/forms/create?template=${slug}`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('create-method-predefined').click()
  const created = page.waitForResponse((response) => response.url() === `${api}/open/forms` && response.request().method() === 'POST')
  await page.getByTestId('save-form-button').click()
  const { form } = await (await created).json()
  await page.waitForURL(/\/forms\/[^/]+\/show/, { timeout: 30000 }).catch(() => {})
  return form
}

async function waitForCreatedForm(page, api) {
  const response = await page.waitForResponse((r) => r.url() === `${api}/open/forms` && r.request().method() === 'POST', { timeout: 30000 })
  return (await response.json()).form
}


async function pickToday(s, id) {
  await s.click(s.page.locator(`[id="${id}"]`), { after: 500 })
  await s.click(s.page.locator('.vc-day.is-today .vc-day-content').first(), { after: 300 })
  await s.page.keyboard.press('Escape')
  await wait(300)
}

async function chooseOption(s, id, name, { after = 400 } = {}) {
  const field = s.page.locator(`[id="${id}"]`)
  if (await field.getAttribute('role') === 'radiogroup') {
    await s.click(field.getByText(name, { exact: true }).first(), { after })
    return
  }
  await s.click(field, { after: 500 })
  await s.click(s.page.getByRole('option', { name, exact: true }).first(), { after })
}

// The signature field asks for consent first; accepting it reveals the pad.
async function signField(s, id) {
  const wrapper = s.page.locator(`[id="${id}"]`)
  const consent = wrapper.locator('input[type="checkbox"]')
  if (await consent.count()) await s.click(consent, { after: 700 })
  await s.sign(wrapper.locator('canvas'))
}

function publicUrl(base, form, prefill = {}) {
  const query = new URLSearchParams(prefill).toString()
  return `${base}/forms/${form.slug}${query ? `?${query}` : ''}`
}

// Local mail is written to the Laravel log, so a signing request's link is
// read from there instead of an inbox.
async function latestSigningLink(logFile, after, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const log = readFileSync(logFile, 'utf8').slice(after)
    const links = [...log.matchAll(/https?:\/\/[^\s"'<>]+\/signing\/[A-Za-z0-9._~-]+/g)].map((m) => m[0].replace(/&amp;/g, '&'))
    if (links.length) return links.at(-1)
    await wait(1000)
  }
  throw new Error('no signing link was logged')
}

async function openFormSettings(s, section) {
  await s.click(s.page.getByRole('button', { name: 'הגדרות', exact: true }).first(), { after: 900 })
  await s.click(s.page.getByRole('dialog').getByRole('button', { name: section }).first(), { after: 900 })
}

// Waits for the editor to save the form (create or update) and returns it.
async function waitForSavedForm(page, api) {
  const response = await page.waitForResponse((r) => r.url().startsWith(`${api}/open/forms`)
    && ['POST', 'PUT'].includes(r.request().method()) && r.ok(), { timeout: 30000 })
  return (await response.json()).form
}

async function openTemplateEditor(s, base, slug) {
  await s.goto(`${base}/forms/create?template=${slug}`, { settle: 1200 })
  await s.page.getByTestId('create-method-predefined').click()
  await s.page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
  await s.settle(800)
}

// Adds a field from the "add field" panel and names it in the settings panel.
async function addField(s, type, name) {
  const { page } = s
  const back = page.getByRole('button', { name: 'חזרה להוספת שדה' })
  if (await back.isVisible().catch(() => false)) await s.click(back, { after: 600 })
  const tile = page.getByRole('button', { name: type, exact: true }).first()
  // The rail offers six common types; the rest are in the full catalogue.
  if (!await tile.isVisible().catch(() => false)) {
    await s.click(page.getByRole('button', { name: /^כל השדות/ }).first(), { after: 900 })
  }
  await s.click(tile, { after: 900 })
  if (name) {
    const input = page.getByLabel('שם השדה', { exact: true }).first()
    await s.scrollTo(input, 500, { block: 'center' })
    await s.type(input, name, { delay: 45, clear: true })
    await wait(150)
  }
}

// Fills and submits one work-completion response without recording it, so a
// scene can start from a form that already has signed responses.
async function submitWorkCompletion(browser, base, form, { client, job, provider = 'העסק של נועה' }) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL' })
  try {
    const page = await context.newPage()
    await page.goto(`${base}/forms/${form.slug}`, { waitUntil: 'networkidle' })
    for (const name of ['הכרחיות בלבד']) {
      const button = page.getByRole('button', { name, exact: true })
      if (await button.count()) await button.first().click().catch(() => {})
    }
    await page.locator('[name="work-completion-provider-name"]').fill(provider)
    await page.locator('[name="work-completion-client-name"]').fill(client)
    await page.locator('[name="work-completion-work-description"]').fill(job)
    await page.locator('[id="work-completion-date"]').click()
    await page.locator('.vc-day.is-today .vc-day-content').first().click()
    await page.keyboard.press('Escape')
    await page.locator('[id="work-completion-satisfaction"]').click()
    await page.getByRole('option', { name: 'כן, לשביעות רצוני המלאה', exact: true }).click()
    const signature = page.locator('[id="work-completion-signature"]')
    await signature.locator('input[type="checkbox"]').click()
    const canvas = signature.locator('canvas')
    await canvas.scrollIntoViewIfNeeded()
    const box = await canvas.boundingBox()
    await page.mouse.move(box.x + 30, box.y + 60)
    await page.mouse.down()
    for (const [x, y] of [[60, 25], [95, 70], [130, 30], [170, 65], [210, 40]]) await page.mouse.move(box.x + x, box.y + y, { steps: 6 })
    await page.mouse.up()
    await page.getByRole('button', { name: form.submit_button_text || 'שליחת אישור', exact: true }).click()
    try {
      await page.getByText(/^תודה/).first().waitFor({ timeout: 20000 })
    } catch (error) {
      await page.screenshot({ path: `${process.env.TMPDIR || '/tmp'}/how-to-submit-error.png`, fullPage: true }).catch(() => {})
      throw error
    }
  } finally {
    await context.close()
  }
}

// -- create-form-with-ai: the AI onboarding video --------------------------
// A brand-new account describes its first form in one sentence, the AI builds
// it, the editor's assistant changes and publishes it, and a respondent signs
// up from a phone. The model is real (the stack needs an OpenAI key and a
// queue worker, see README.md), so the scene checks what it made and fails
// the take when the screen would not match the narration.

const AI_FORM_PROMPT = 'טופס הרשמה לסדנת קרמיקה למתחילים: שם מלא, טלפון, אימייל, בחירת מועד (5, 12 או 19 בנובמבר), מספר משתתפים והערות.'
const AI_FORM_TITLE = 'הרשמה לסדנת קרמיקה למתחילים'
const AI_CHANGE_PROMPT = 'תוסיפו שאלה אם יש רגישות לחומרים, ואם עונים כן – שדה לפרט'
const AI_PUBLISH_PROMPT = 'תפרסמו את הטופס'
// The overlay's steps change at these seconds of its own counter (questions,
// then validation and logic); the time-lapse keeps 0.9 s around each one the
// generation reaches, and no frame whose counter is past AI_LAST_SECOND. A
// generation still running then fails the take: the video has to show it
// ready, and the overlay's "still working" hint comes at 45 s.
const AI_STEP_SECONDS = [11, 22]
const AI_TICK_BEFORE = 0.3
const AI_TICK_AFTER = 0.6
const AI_LAST_SECOND = 40
const AI_GENERATION_MS = 150000
const AI_TURN_MS = 120000
// The overlay holds "הטופס מוכן!" this long before it hands over to the editor.
const AI_READY_HOLD = 0.85

const round3 = (value) => Math.round(value * 1000) / 1000

// A cut logged after the fact: the span is known only once the wait is over.
function cutSpan(s, reason, from, to) {
  if (!(to - from > 0.05)) return
  const event = s.mark('cut', { reason })
  event.t = round3(from)
  event.end = round3(to)
}

// The generation as a time-lapse. Records the overlay's counter as it ticks
// until the form is ready, then cuts everything but the press and the first
// steps, 0.9 s around each step change, and the ready state with the real
// time it took. Returns that time (s).
async function generationTimelapse(s, { pressedAt, keepAfterPress = 1.4 }) {
  const { page } = s
  const overlay = page.getByTestId('ai-generation-overlay')
  await overlay.waitFor({ state: 'visible', timeout: 15000 })
  const ticks = new Map()
  const deadline = Date.now() + AI_GENERATION_MS
  let readyAt = null
  let seconds = null
  while (readyAt === null) {
    if (Date.now() > deadline) throw new Error(`the form was not generated in ${AI_GENERATION_MS / 1000} s`)
    const state = await overlay.evaluate((node) => ({
      ready: node.classList.contains('is-complete'),
      text: node.querySelector('.ai-elapsed')?.textContent || '',
    })).catch(() => null)
    if (!state) {
      const error = await page.locator('[role="alert"]').first().innerText().catch(() => '')
      throw new Error(`the generation overlay closed before the form was ready${error ? `: ${error.slice(0, 200)}` : ''}`)
    }
    const counter = Number((state.text.match(/\d+/) || [])[0])
    if (Number.isFinite(counter) && !ticks.has(counter)) ticks.set(counter, s.now())
    if (state.ready) {
      readyAt = s.now()
      seconds = Number.isFinite(counter) ? counter : Math.round(readyAt - pressedAt)
      break
    }
    if (counter > AI_LAST_SECOND && !process.env.HOW_TO_AI_SLOW_OK) {
      throw new Error(`the form was not ready after ${AI_LAST_SECOND} s, so the take cannot show it ready: record again (the model's latency varies), or set HOW_TO_AI_SLOW_OK=1 to keep a take that cuts from the steps to the editor`)
    }
    await wait(30)
  }

  const keep = [[pressedAt, pressedAt + keepAfterPress]]
  for (const second of AI_STEP_SECONDS) {
    const at = ticks.get(second)
    if (at === undefined || second + AI_TICK_AFTER > AI_LAST_SECOND || at + AI_TICK_AFTER > readyAt) continue
    keep.push([at - AI_TICK_BEFORE, at + AI_TICK_AFTER])
  }
  const showReady = seconds <= AI_LAST_SECOND
  if (showReady) keep.push([readyAt - 0.35, readyAt + AI_READY_HOLD])
  else console.warn(`  ! the generation took ${seconds} s: its ready state is not kept (nothing past ${AI_LAST_SECOND} s is)`)
  keep.sort((a, b) => a[0] - b[0])
  const merged = []
  for (const span of keep) {
    const last = merged.at(-1)
    if (last && span[0] <= last[1] + 0.2) last[1] = Math.max(last[1], span[1])
    else merged.push([...span])
  }
  // Until the overlay hands over to the editor.
  while (s.now() < readyAt + AI_READY_HOLD) await wait(20)
  for (let i = 1; i < merged.length; i += 1) cutSpan(s, 'generation', merged[i - 1][1], merged[i][0])
  return { seconds, keptReady: showReady, editorFrom: merged.at(-1)[1] }
}

// What the narration says the generated form has ("עם כל מה שביקשתם"): the
// title, an intro and the six questions in order, with the three real dates.
function checkGeneratedForm(form) {
  const problems = []
  const blocks = form?.properties || []
  if ((form?.title || '').trim() !== AI_FORM_TITLE) problems.push(`the title is "${form?.title}"`)
  if (blocks.length !== 7) problems.push(`${blocks.length} blocks, not 7`)
  const questions = blocks.filter((block) => !String(block.type).startsWith('nf-'))
  const expected = [['text', /שם/], ['phone_number', /טלפון/], ['email', /מייל/], ['select', /מועד/], ['number', /משתתפים/], ['text', /הערות/]]
  expected.forEach(([type, name], i) => {
    const block = questions[i]
    if (!block || block.type !== type || !name.test(block.name || '')) {
      problems.push(`question ${i + 1} is ${block ? `${block.type} "${block.name}"` : 'missing'}, not ${type} ${name}`)
    }
  })
  const dates = (questions[3]?.select?.options || []).map((option) => option.name || '')
  const onDay = (day) => dates.some((date) => new RegExp(`(^|\\D)${day}(\\D|$)`).test(date) && /נובמבר/.test(date))
  if (dates.length !== 3 || !['5', '12', '19'].every(onDay)) problems.push(`the dates are ${JSON.stringify(dates)}`)
  const help = blocks.map((block) => `${block.help || ''} ${block.content || ''} ${block.placeholder || ''}`).join(' ')
  if (/טרם|יש לעדכן|יעודכנו/.test(help)) problems.push('a help text says something is still missing')
  if (problems.length) throw new Error(`the generated form is not the one the narration describes: ${problems.join('; ')}`)
  return { title: form.title, blocks: blocks.map((block) => `${block.type} "${block.name}"${block.select?.options ? ` [${block.select.options.map((o) => o.name).join(' | ')}]` : ''}`) }
}

// The reply to the change request: applied, and exactly the three rows the
// narration describes (two added fields and the condition between them).
async function checkChangeReply(reply) {
  const status = await reply.locator('[data-testid^="ai-chat-status-"]').first().innerText().catch(() => '')
  const rows = (await reply.locator('[data-testid^="ai-chat-outcome-"] li').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim())
  const added = rows.filter((row) => row.startsWith('נוסף'))
  const conditions = rows.filter((row) => row.startsWith('התנאים עודכנו'))
  if (!/הוחלו/.test(status) || rows.length !== 3 || added.length !== 2 || conditions.length !== 1 || !added.some((row) => /בחירה/.test(row))) {
    throw new Error(`the assistant's reply is not the clean one the narration describes: "${status}" ${JSON.stringify(rows)}`)
  }
  return { status, rows }
}

// The published form the phone fills: the date choice and the sensitivity
// question with its detail field, hidden until "כן".
function checkPublishedForm(form) {
  const blocks = (form?.properties || []).filter((block) => !String(block.type).startsWith('nf-'))
  const byType = (type, name) => blocks.find((block) => block.type === type && (!name || name.test(block.name || '')))
  const fields = {
    name: byType('text', /שם/),
    phone: byType('phone_number'),
    email: byType('email'),
    date: byType('select', /מועד/),
    participants: byType('number'),
    sensitivity: blocks.find((block) => block.type === 'select' && (block.select?.options || []).some((option) => option.name === 'כן')),
  }
  fields.detail = blocks.find((block) => block !== fields.sensitivity && block.hidden && block.logic && JSON.stringify(block.logic).includes(fields.sensitivity?.id ?? '\u0000'))
  const missing = Object.entries(fields).filter(([, block]) => !block).map(([key]) => key)
  if (missing.length) throw new Error(`the published form lacks ${missing.join(', ')}: ${blocks.map((block) => `${block.type} "${block.name}"`).join(', ')}`)
  fields.date12 = (fields.date.select.options || []).map((option) => option.name).find((name) => /(^|\D)12(\D|$)/.test(name))
  return fields
}

// A turn of the editor's assistant: the press, a moment of "עובדים על זה…",
// then a cut to its settled reply (`ready`: the element to wait for).
async function assistantTurn(s, { ready, thinking = 0.75, enter = false }) {
  const { page } = s
  if (enter) await s.press('Enter')
  else await s.click(page.getByTestId('ai-chat-send'), { after: 0 })
  await page.getByTestId('ai-chat-thinking').waitFor({ state: 'visible', timeout: 10000 })
  await wait(thinking * 1000)
  const replied = s.cut('assistant')
  await page.getByTestId('ai-chat-thinking').waitFor({ state: 'detached', timeout: AI_TURN_MS })
  if (!await ready.waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false)) {
    const said = await page.getByTestId('ai-chat-message-assistant').last().innerText().catch(() => '')
    throw new Error(`the assistant did not answer as the narration says: "${said.replace(/\s+/g, ' ').slice(0, 300)}"`)
  }
  await s.still(ready)
  await s.still(page.getByTestId('ai-chat-prompt'))
  return replied
}

// Until a scroller stops moving (a smooth scroll the page started itself).
async function scrollSettled(page, selector, { timeout = 2000 } = {}) {
  const scroller = page.locator(selector).first()
  const deadline = Date.now() + timeout
  let last = null
  let since = Date.now()
  while (Date.now() < deadline) {
    const top = await scroller.evaluate((node) => node.scrollTop).catch(() => null)
    if (top !== last) { last = top; since = Date.now() } else if (Date.now() - since >= 150) return
    await wait(30)
  }
}

// Brings the pointer onto a control without pressing it, so the press after
// a cut needs no glide across the screen (inside the cut), or so it is on its
// way during the calm a line ends on. Not an action: the calm keeps counting.
async function aim(s, locator) {
  const { x, y } = await s.center(locator, { scroll: false })
  await s.movePointer(x, y)
}

export const scenes = [
  {
    slug: 'form-with-signature-from-template',
    title: 'איך יוצרים טופס דיגיטלי עם חתימה מתבנית',
    subtitle: 'טופס אישור ביצוע עבודה בעברית — מתבנית מוכנה ועד קישור שאפשר לשלוח ללקוח',
    thumbnail: { headline: 'טופס עם חתימה', accent: 'מתבנית מוכנה' },
    closing: {
      title: 'הטופס מוכן לחתימה',
      subtitle: 'שולחים ללקוח את הקישור, והוא ממלא וחותם מהטלפון או מהמחשב',
      cue: 'שולחים ללקוח את הקישור, והוא ממלא וחותם מהטלפון או מהמחשב.',
    },
    parts: ({ base, api }, shared) => [{
      kind: 'desktop',
      prepare: async (s) => {
        await s.goto(`${base}/templates/my-templates`)
      },
      body: async (s) => {
        const { page } = s
        s.chapter('בחירת תבנית')
        s.say('בעמוד התבניות מחפשים את הטופס שצריך — כאן: אישור על ביצוע עבודה.')
        await s.pause(600)
        await s.type(page.getByLabel('חיפוש בכל גלריית התבניות'), 'אישור ביצוע עבודה')
        await s.pause(1200)
        const card = page.getByTestId('gallery-template-work-completion-confirmation-form-template')
        await s.hover(card.locator('h4'))
        await s.click(card.getByRole('button'), { after: 1400 })
        s.say('אפשר לעיין בטופס לפני שבוחרים בו. בסופו כבר מחכה שדה חתימה ללקוח.')
        const dialog = page.getByRole('dialog')
        const signatureLabel = dialog.getByText('חתימת הלקוח לאישור ביצוע העבודה').first()
        await s.scrollTo(signatureLabel, 900, { block: 'center' })
        await s.focus(signatureLabel, { label: 'שדה החתימה בתצוגה המקדימה' })
        await s.pause(1700)
        s.chapter('יצירת הטופס')
        s.say('לוחצים "יצירת טופס מהתבנית".')
        const created = waitForCreatedForm(page, api).catch(() => null)
        await s.click(page.getByTestId('gallery-preview-use'), { after: 1800 })
        s.say('התבנית שבחרנו כבר מסומנת. ממשיכים איתה לעורך.')
        await s.click(page.getByTestId('create-method-predefined'), { after: 2200 })
        await page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
        await s.settle(800)
        s.say('בעורך אפשר לשנות כל שאלה, להוסיף שדות או למחוק אותם.')
        await s.focus(page.locator('[data-testid="form-editor-preview"], .form-editor-preview').first(), { label: 'הטופס בעורך' })
        await s.pause(2600)
        s.chapter('שדה החתימה')
        s.say('שדה החתימה בסוף הטופס הוא שדה חובה: בלי חתימה אי אפשר לשלוח.')
        const preview = page.getByText('חתימת הלקוח לאישור ביצוע העבודה').last()
        await s.scrollTo(preview, 1000, { block: 'center' })
        await s.focus(preview, { label: 'שדה החתימה' })
        await s.hover(preview)
        await s.pause(2200)
        shared.thumbnailShot = await s.shot()
        s.chapter('פרסום')
        s.say('לוחצים "פרסום" — והטופס עולה לאוויר עם קישור משלו.')
        await s.click(page.getByTestId('save-form-button'), { after: 600 })
        shared.form = await created
        await page.waitForURL(/\/forms\/[^/]+\/show/, { timeout: 30000 }).catch(() => {})
        await s.settle(1200)
        const link = page.getByText('שיתוף הטופס').first()
        if (await link.isVisible().catch(() => false)) await s.hover(link)
        s.say('הקישור מוכן לשליחה ללקוח: בוואטסאפ, במייל או בהודעה.')
        await s.focus(page.getByText(/formy\.co\.il\/forms\//).first(), { label: 'קישור הטופס' })
        await s.pause(3200)
      },
    }],
  },
  {
    slug: 'send-form-for-signature-whatsapp',
    title: 'איך שולחים טופס לחתימה בוואטסאפ',
    subtitle: 'משתפים את הקישור לטופס בוואטסאפ, והלקוח ממלא וחותם מהטלפון',
    thumbnail: { headline: 'שולחים לחתימה', accent: 'בוואטסאפ' },
    closing: {
      title: 'החתימה התקבלה',
      subtitle: 'התשובה החתומה נשמרת בטופס, ואפשר להוריד אותה כ-PDF',
      cue: 'התשובה החתומה נשמרת בטופס, ואפשר להוריד אותה כ-PDF.',
    },
    parts: ({ base, api }, shared) => [
      {
        kind: 'desktop',
        prepare: async (s) => {
          shared.form = await createFromTemplate(s.page, base, api, 'work-completion-confirmation-form-template')
          await s.goto(`${base}/forms/${shared.form.slug}/show/share`)
        },
        body: async (s) => {
          const { page } = s
          s.chapter('שיתוף הקישור')
          s.say('הטופס פורסם. בעמוד השיתוף מחכה הקישור שלו.')
          await s.hover(page.getByRole('heading', { name: 'שיתוף הטופס' }))
          await s.focus(page.getByText(/formy\.co\.il\/forms\//).first(), { label: 'קישור הטופס' })
          await s.pause(1600)
          s.say('לוחצים "שיתוף בוואטסאפ".')
          page.context().once('page', async (popup) => {
            shared.whatsAppUrl = popup.url()
            await wait(400)
            await popup.close().catch(() => {})
          })
          await s.click(page.getByRole('button', { name: 'שיתוף בוואטסאפ' }), { after: 1200 })
          s.say('וואטסאפ נפתח עם הודעה מוכנה וקישור לטופס. בוחרים את הלקוח ושולחים.')
          await s.pause(3200)
          s.say('את ההודעה שולחים מהוואטסאפ שלכם, כמו כל הודעה אחרת.')
          await s.pause(3000)
        },
      },
      {
        kind: 'phone',
        label: { title: 'מה הלקוח רואה', note: 'פותח את הקישור מהוואטסאפ, ממלא וחותם' },
        storageState: null,
        prepare: async (s) => {
          await s.goto(publicUrl(base, shared.form, {
            'work-completion-provider-name': 'סטודיו נועה',
            'work-completion-work-description': 'תכנון והתקנת ספרייה בסלון',
          }), { settle: 1200 })
        },
        body: async (s) => {
          const { page } = s
          s.chapter('הלקוח ממלא וחותם')
          s.say('הלקוח פותח את הטופס בטלפון. פרטי העבודה כבר מולאו בקישור.')
          await s.focus(page.locator('[name="work-completion-provider-name"]'), { label: 'פרטים שמולאו מראש' })
          await s.pause(2200)
          await s.type(page.locator('[name="work-completion-client-name"]'), 'יעל לוי')
          await pickToday(s, 'work-completion-date')
          s.say('ממלא את הפרטים שלו ומאשר שהעבודה בוצעה.')
          await chooseOption(s, 'work-completion-satisfaction', 'כן, לשביעות רצוני המלאה')
          s.say('חותם באצבע על המסך.')
          await s.focus(page.locator('[id="work-completion-signature"]'), { label: 'שדה החתימה' })
          await signField(s, 'work-completion-signature')
          shared.thumbnailShot = await s.shot()
          shared.thumbnailPortrait = true
          await s.pause(800)
          s.say('ושולח.')
          await s.click(page.getByRole('button', { name: shared.form.submit_button_text || 'שליחת אישור', exact: true }), { after: 600 })
          await page.getByText(/^תודה/).first().waitFor({ timeout: 20000 })
          await s.pause(2600)
        },
      },
    ],
  },
  {
    slug: 'signing-round-rental-agreement',
    title: 'חוזה שכירות דיגיטלי: המשכיר והשוכר חותמים מרחוק',
    subtitle: 'המשכיר ממלא וחותם, והשוכר מקבל קישור במייל וחותם מהטלפון',
    thumbnail: { headline: 'חוזה שכירות', accent: 'בשתי חתימות' },
    closing: {
      title: 'שני הצדדים חתמו',
      subtitle: 'כל שלב בסבב מתועד, ושליחה לכמה חותמים נספרת כמסמך אחד',
      cue: 'כל שלב בסבב מתועד, ושליחה לכמה חותמים נספרת כמסמך אחד.',
    },
    parts: ({ base, api, apiLog }, shared) => [
      {
        kind: 'desktop',
        prepare: async (s) => {
          shared.form = await createFromTemplate(s.page, base, api, 'rental-agreement-form-template')
          await s.goto(`${base}/forms/${shared.form.slug}/edit`, { settle: 1500 })
        },
        body: async (s) => {
          const { page } = s
          s.chapter('הגדרת סבב החתימות')
          s.say('יש לנו טופס חוזה שכירות. רוצים שגם השוכר יחתום אחרי המשכיר? פותחים את ההגדרות.')
          await s.pause(1200)
          await openFormSettings(s, 'שליחה ותגובות')
          const dialog = page.getByRole('dialog')
          s.say('בקטע "סבב חתימות" מפעילים את הסבב.')
          const toggle = dialog.getByRole('switch', { name: 'הפעלת סבב חתימות' })
          await s.click(toggle, { after: 1200 })
          s.say('מוסיפים שלב: מה נדרש — חתימה, ולמי לשלוח.')
          await s.click(dialog.getByRole('button', { name: 'הוספת שלב' }), { after: 1000 })
          await s.type(dialog.getByLabel('שם השלב'), 'חתימת השוכר')
          await s.click(dialog.getByLabel('מה נדרש מהם'), { after: 700 })
          await s.click(page.getByRole('option', { name: 'חתימה', exact: true }), { after: 700 })
          await s.type(dialog.getByLabel('כתובת מייל'), 'tenant@example.com', { delay: 35 })
          await s.type(dialog.getByLabel('שם (רשות)'), 'אורי השוכר')
          s.say('שומרים את הסבב.')
          await s.click(dialog.getByRole('button', { name: 'שמירת הסבב' }), { after: 1800 })
          await s.pause(1200)
        },
      },
      {
        kind: 'desktop',
        storageState: null,
        prepare: async (s) => {
          await s.goto(publicUrl(base, shared.form, {
            'rental-agreement-landlord-name': 'משה ישראלי',
            'rental-agreement-landlord-id': '000000018',
            'rental-agreement-tenant-name': 'אורי השוכר',
            'rental-agreement-tenant-id': '000000026',
            'rental-agreement-property-address': 'רחוב הדקל 5, דירה 3, חיפה',
            'rental-agreement-property-type': 'דירה',
            'rental-agreement-purpose': 'מגורים',
            'rental-agreement-start-date': '2026-11-01',
            'rental-agreement-end-date': '2027-10-31',
            'rental-agreement-rent-amount': '4800',
          }), { settle: 1500 })
        },
        body: async (s) => {
          const { page } = s
          s.chapter('המשכיר ממלא וחותם')
          s.say('המשכיר פותח את הטופס. כאן הפרטים כבר מולאו, והוא רק חותם.')
          await s.focus(page.locator('[name="rental-agreement-landlord-name"]'), { label: 'פרטים שמולאו מראש' })
          await s.pause(1500)
          await s.scrollBy(500, 1200)
          await signField(s, 'rental-agreement-landlord-signature')
          s.say('שולח — והטופס יוצא לשלב הבא בסבב.')
          shared.logOffset = readFileSync(apiLog, 'utf8').length
          await s.click(page.getByRole('button', { name: 'שמירת הסכם השכירות', exact: true }), { after: 1500 })
          await s.settle(800)
          await s.pause(2600)
        },
      },
      {
        kind: 'phone',
        label: { title: 'מה השוכר רואה', note: 'מקבל קישור במייל וחותם מהטלפון' },
        storageState: null,
        prepare: async (s) => {
          shared.signingLink = await latestSigningLink(apiLog, shared.logOffset)
          await s.goto(shared.signingLink.replace(/^https?:\/\/[^/]+/, base), { settle: 1500 })
        },
        body: async (s) => {
          const { page } = s
          s.chapter('השוכר חותם')
          s.say('השוכר מקבל מייל עם קישור אישי, ורואה את החוזה שהמשכיר מילא.')
          await s.focus(page.locator('main').first(), { label: 'החוזה שהמשכיר מילא' })
          await s.pause(2400)
          await s.scrollBy(700, 1400)
          s.say('הוא קורא, חותם באצבע ומאשר.')
          await s.focus(page.locator('canvas').first(), { label: 'שדה החתימה' })
          await s.sign(page.locator('canvas').first())
          shared.thumbnailShot = await s.shot()
          shared.thumbnailPortrait = true
          await s.click(page.getByRole('checkbox', { name: /עיינתי במה שמוצג/ }), { after: 700 })
          await s.click(page.getByRole('button', { name: 'חתימה ואישור', exact: true }), { after: 1500 })
          await s.settle(800)
          await s.pause(2600)
        },
      },
    ],
  },
  {
    slug: 'digital-health-declaration',
    title: 'הצהרת בריאות דיגיטלית לחוג או לקייטנה',
    subtitle: 'מתבנית מוכנה, עם שדה חתימה של ההורה — וההורה ממלא מהטלפון',
    thumbnail: { headline: 'הצהרת בריאות', accent: 'דיגיטלית' },
    closing: {
      title: 'ההצהרה נמסרה',
      subtitle: 'כל ההצהרות נשמרות במקום אחד, ואפשר להוריד כל אחת כ-PDF',
      cue: 'כל ההצהרות נשמרות במקום אחד, ואפשר להוריד כל אחת כ-PDF.',
    },
    parts: ({ base, api }, shared) => [
      {
        kind: 'desktop',
        prepare: async (s) => {
          await openTemplateEditor(s, base, 'health-declaration-form-template')
        },
        body: async (s) => {
          const { page } = s
          s.chapter('התבנית')
          s.say('פותחים את תבנית הצהרת הבריאות לחוגים, קייטנות ואירועים. השאלות כבר כתובות בעברית.')
          await s.hover(page.getByRole('heading', { level: 1 }).first())
          await s.pause(2600)
          s.chapter('הוספת חתימה')
          s.say('רוצים גם חתימה של ההורה? מוסיפים שדה חתימה.')
          await addField(s, 'חתימה', 'חתימת ההורה')
          s.say('נותנים לו שם, ומסמנים אותו כשדה חובה.')
          await s.click(page.getByText('חובה', { exact: true }).first(), { after: 900 })
          await s.pause(1200)
          s.chapter('פרסום')
          s.say('מפרסמים, ושולחים את הקישור להורים.')
          const saved = waitForSavedForm(page, api)
          await s.click(page.getByTestId('save-form-button'), { after: 600 })
          shared.form = await saved
          await page.waitForURL(/\/forms\/[^/]+\/show/, { timeout: 30000 }).catch(() => {})
          await s.settle(1200)
          await s.pause(2200)
        },
      },
      {
        kind: 'phone',
        label: { title: 'מה ההורה רואה', note: 'ממלא את ההצהרה וחותם מהטלפון' },
        storageState: null,
        prepare: async (s) => {
          await s.goto(publicUrl(base, shared.form, {
            'activity-health-activity-name': 'קייטנת קיץ — כיתות א׳-ג׳',
            'activity-health-activity-dates': '1-14 ביולי',
          }), { settle: 1500 })
        },
        body: async (s) => {
          const { page } = s
          const signatureId = shared.form.properties.find((field) => field.type === 'signature').id
          s.chapter('ההורה ממלא')
          s.say('ההורה פותח את הקישור. שם הקייטנה והתאריכים כבר מולאו מראש.')
          await s.focus(page.locator('[name="activity-health-activity-name"]'), { label: 'שם הקייטנה שמולא מראש' })
          await s.pause(1800)
          await s.type(page.locator('[name="activity-health-participant-name"]'), 'נועם לוי', { delay: 40 })
          await chooseOption(s, 'activity-health-declarant-role', 'אני הורה של המשתתף או המשתתפת')
          await s.type(page.locator('[name="activity-health-declarant-phone"]'), '0501234567', { delay: 30 })
          s.say('ממלא פרטי קשר לחירום, ומה שחשוב שהצוות יידע.')
          await s.type(page.locator('[name="activity-health-emergency-name"]'), 'דנה לוי', { delay: 40 })
          await s.type(page.locator('[name="activity-health-emergency-phone"]'), '0527654321', { delay: 30 })
          await s.type(page.locator('[name="activity-health-allergies"]'), 'אלרגיה לבוטנים', { delay: 40 })
          await chooseOption(s, 'activity-health-private-follow-up', 'אין לי כרגע בקשה לשיחה פרטית')
          s.say('מאשר, חותם ושולח.')
          // A template row seeded before the field was renamed still carries the old id.
          await s.click(page.locator('input[type="checkbox"][id="activity-health-read-confirmation"], input[type="checkbox"][id="activity-health-acknowledgment"]'), { after: 500 })
          await s.type(page.locator('[name="activity-health-declarant-name"]'), 'דנה לוי', { delay: 40 })
          await pickToday(s, 'activity-health-declaration-date')
          await signField(s, signatureId)
          shared.thumbnailShot = await s.shot()
          shared.thumbnailPortrait = true
          await s.click(page.getByRole('button', { name: shared.form.submit_button_text, exact: true }), { after: 800 })
          await page.getByText(/תודה|נמסרה|התקבלה/).first().waitFor({ timeout: 20000 })
          await s.pause(2600)
        },
      },
    ],
  },
  {
    slug: 'registration-form-from-scratch',
    title: 'איך יוצרים טופס הרשמה דיגיטלי מאפס',
    subtitle: 'טופס ריק, ארבעה שדות ופרסום — בלי תבנית',
    thumbnail: { headline: 'טופס הרשמה', accent: 'מאפס' },
    closing: {
      title: 'טופס ההרשמה באוויר',
      subtitle: 'כל הרשמה נשמרת בטבלת התגובות, ואפשר לייצא אותה',
      cue: 'כל הרשמה נשמרת בטבלת התגובות, ואפשר לייצא אותה.',
    },
    parts: ({ base }, shared) => [{
      kind: 'desktop',
      prepare: async (s) => {
        await s.goto(`${base}/forms/create`, { settle: 1200 })
      },
      body: async (s) => {
        const { page } = s
        s.chapter('טופס ריק')
        s.say('בוחרים "התחלה מטופס ריק", ואז את סגנון הטופס.')
        await s.click(page.getByTestId('create-method-blank'), { after: 1500 })
        await s.click(page.getByTestId('experience-choice-classic'), { after: 600 })
        await page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
        await s.settle(900)
        s.say('נותנים לטופס שם.')
        const title = page.getByLabel('שם הטופס').first()
        await s.type(title, 'הרשמה לסדנת קרמיקה', { clear: true })
        await page.keyboard.press('Enter')
        await s.pause(900)
        s.chapter('הוספת שדות')
        s.say('מוסיפים שדות מהרשימה: שם מלא,')
        await addField(s, 'הזנת טקסט', 'שם מלא')
        s.say('טלפון,')
        await addField(s, 'טלפון', 'טלפון')
        s.say('אימייל,')
        await addField(s, 'אימייל', 'אימייל')
        s.say('ומספר משתתפים.')
        await addField(s, 'מספר', 'כמה משתתפים?')
        await s.pause(800)
        s.chapter('תצוגה בנייד')
        s.say('בודקים איך הטופס נראה בטלפון.')
        await s.click(page.getByRole('radio', { name: 'נייד', exact: true }).first(), { after: 1600 })
        await s.focus(page.locator('[data-testid="form-editor-preview"], .form-editor-preview').first(), { label: 'תצוגה בנייד' })
        shared.thumbnailShot = await s.shot()
        await s.pause(1600)
        s.chapter('פרסום')
        s.say('ומפרסמים. הטופס מוכן לקבל הרשמות.')
        await s.click(page.getByTestId('save-form-button'), { after: 600 })
        await page.waitForURL(/\/forms\/[^/]+\/show/, { timeout: 30000 }).catch(() => {})
        await s.settle(1200)
        await s.pause(2400)
      },
    }],
  },
  {
    slug: 'publish-and-share-form',
    title: 'איך משתפים טופס: קישור, קוד QR והטמעה באתר',
    subtitle: 'שלוש דרכים להביא אנשים לטופס אחרי שפרסמתם אותו',
    thumbnail: { headline: 'קישור, QR', accent: 'והטמעה באתר' },
    closing: {
      title: 'הטופס מגיע לכל מקום',
      subtitle: 'קישור להודעות, QR לדפוס וקוד הטמעה לאתר — כולם מובילים לאותו טופס',
      cue: 'קישור להודעות, QR לדפוס וקוד הטמעה לאתר — כולם מובילים לאותו טופס.',
    },
    parts: ({ base, api }, shared) => [{
      kind: 'desktop',
      prepare: async (s) => {
        shared.form = await createFromTemplate(s.page, base, api, 'sports-camp-registration-form-template')
        await s.goto(`${base}/forms/${shared.form.slug}/show/share`, { settle: 1500 })
      },
      body: async (s) => {
        const { page } = s
        s.chapter('קישור')
        s.say('אחרי הפרסום, בעמוד השיתוף יש קישור קבוע לטופס.')
        const heading = page.getByRole('heading', { name: 'שיתוף הטופס' })
        await s.scrollTo(heading, 1000)
        await s.focus(page.getByText(/formy\.co\.il\/forms\//).first(), { label: 'קישור הטופס' })
        s.say('מעתיקים אותו בלחיצה ומדביקים בכל הודעה.')
        await s.click(page.getByRole('button', { name: /העתק/ }).first(), { after: 1600 })
        s.chapter('קוד QR')
        s.say('לשלט, לפלייר או לדלפק: קוד QR שמוביל לאותו טופס.')
        await s.click(page.getByRole('button', { name: 'קוד QR', exact: true }), { after: 1600 })
        await s.focus(page.getByRole('dialog').locator('img, canvas, svg').first(), { label: 'קוד ה-QR' })
        shared.thumbnailShot = await s.shot()
        await s.pause(2200)
        await page.keyboard.press('Escape')
        await s.pause(600)
        s.chapter('הטמעה באתר')
        s.say('ובאתר שלכם: מעתיקים את קוד ההטמעה ומדביקים אותו בעמוד.')
        const embed = page.getByRole('heading', { name: 'הטמעת הטופס' })
        await s.scrollTo(embed, 1400)
        await s.focus(page.getByText(/<iframe|iframe/).last(), { label: 'קוד ההטמעה' })
        await s.click(page.getByRole('button', { name: /העתקת הקוד|העתק/ }).last(), { after: 1600 })
        await s.pause(1600)
      },
    }],
  },
  {
    slug: 'view-responses-download-pdf',
    title: 'איך רואים תשובות לטופס ומורידים PDF חתום',
    subtitle: 'כל תשובה בטבלה אחת, וכל אחת אפשר להוריד כ-PDF עם החתימה',
    thumbnail: { headline: 'תשובות', accent: 'ו-PDF חתום' },
    closing: {
      title: 'כל תשובה, מסמך אחד',
      subtitle: 'מורידים PDF לכל תשובה, או מייצאים את כל הטבלה',
      cue: 'מורידים PDF לכל תשובה, או מייצאים את כל הטבלה.',
    },
    parts: ({ base, api, browser, outDir }, shared) => [
      {
        kind: 'desktop',
        prepare: async (s) => {
          shared.form = await createFromTemplate(s.page, base, api, 'work-completion-confirmation-form-template')
          await submitWorkCompletion(browser, base, shared.form, { client: 'יעל לוי', job: 'החלפת לוח חשמל בדירה' })
          await submitWorkCompletion(browser, base, shared.form, { client: 'אבי מזרחי', job: 'התקנת מזגן בחדר השינה' })
          await s.goto(`${base}/forms/${shared.form.slug}/show/submissions`, { settle: 2000 })
        },
        body: async (s) => {
          const { page } = s
          s.chapter('טבלת התשובות')
          s.say('בלשונית התשובות רואים כל מי שמילא את הטופס, עם התאריך והסטטוס.')
          await s.focus(page.getByTestId('submission-overview-row').first().locator('xpath=..'), { label: 'טבלת התשובות' })
          await s.hover(page.getByTestId('submission-overview-row').first())
          await s.pause(2400)
          s.chapter('צפייה בתשובה')
          s.say('פותחים תשובה כדי לראות את כל הפרטים — כולל החתימה.')
          await s.click(page.getByTestId('submission-overview-row').first().getByTestId('submission-view-button'), { after: 1600 })
          const detail = page.getByTestId('submission-detail-dialog')
          await s.scrollTo(detail.locator('img').last(), 1200, { block: 'center' }).catch(() => {})
          await s.focus(detail.locator('img').last(), { label: 'החתימה בתשובה' })
          shared.thumbnailShot = await s.shot()
          await s.pause(1000)
          s.chapter('הורדת PDF')
          s.say('ומורידים PDF של התשובה.')
          await s.click(detail.getByTestId('submission-export-trigger'), { after: 1000 })
          const exportDialog = page.getByTestId('submission-export-modal')
          await s.click(exportDialog.getByRole('radio', { name: /PDF/ }), { after: 600 })
          const pdf = page.waitForResponse((r) => r.request().method() === 'GET' && /\/submissions\/\d+\/pdf/.test(r.url().split('?')[0]), { timeout: 90000 })
          await s.click(exportDialog.getByTestId('submission-export-submit'), { after: 400 })
          // The dashboard asks for a short-lived signed link, then opens it.
          const link = await (await pdf).json()
          shared.pdf = `${outDir}/response.pdf`
          writeFileSync(shared.pdf, await (await page.request.get(link.url, { timeout: 90000 })).body())
          await s.pause(1600)
        },
      },
      {
        kind: 'card',
        seconds: 5,
        chapter: 'ה-PDF',
        cues: ['זה ה-PDF שהורד: פרטי העבודה וחתימת הלקוח, בעברית.'],
        html: async ({ renderPdfPage }) => renderPdfPage(shared.pdf),
      },
    ],
  },
  {
    slug: 'conditional-logic-show-hide-field',
    title: 'לוגיקה מותנית בטופס: שאלה שמופיעה רק כשצריך',
    subtitle: 'מסתירים שאלה לפי תשובה קודמת, כדי שהטופס יהיה קצר יותר',
    thumbnail: { headline: 'לוגיקה מותנית', accent: 'בטופס' },
    closing: {
      title: 'טופס קצר יותר',
      subtitle: 'כל אחד רואה רק את השאלות שרלוונטיות אליו',
      cue: 'כל אחד רואה רק את השאלות שרלוונטיות אליו.',
    },
    parts: ({ base }, shared) => [{
      kind: 'desktop',
      prepare: async (s) => {
        await openTemplateEditor(s, base, 'health-declaration-form-template')
      },
      body: async (s) => {
        const { page } = s
        s.chapter('הבעיה')
        s.say('בהצהרת הבריאות יש שאלה על שעות נוחות לשיחה. היא רלוונטית רק למי שביקש שיחה.')
        const target = page.getByRole('button', { name: /^פתיחת ההגדרות של שעות ואופן קשר/ })
        await s.scrollTo(target, 900, { block: 'center' })
        await s.focus(target, { label: 'השאלה על שעות נוחות לשיחה' })
        await s.click(target, { after: 1400 })
        s.chapter('הוספת תנאי')
        s.say('בהגדרות השדה פותחים "לוגיקה מתקדמת" ומוסיפים תנאי.')
        const logic = page.getByText('לוגיקה מתקדמת').first()
        await s.scrollTo(logic, 700)
        await s.click(logic, { after: 900 })
        await s.click(page.getByRole('button', { name: 'הוספת תנאי' }).first(), { after: 1000 })
        await s.click(page.getByRole('button', { name: 'הוספת תנאי' }).last(), { after: 1100 })
        s.say('בוחרים את השאלה שקובעת: "האם לבקש שיחה פרטית".')
        const control = (text) => page.locator('button, [role="combobox"]').filter({ hasText: text }).last()
        await s.click(control(/^שם החוג, הקייטנה/), { after: 800 })
        // Picking the field re-renders the condition row about a second later,
        // which closes a value list opened too early. Let it settle first.
        await s.click(page.getByRole('option', { name: /האם לבקש שיחה פרטית/ }).first(), { after: 3500 })
        s.say('והתשובה: "אין לי כרגע בקשה לשיחה פרטית".')
        const firstAnswer = page.getByRole('option', { name: /^אין לי כרגע בקשה/ }).first()
        const missingValue = page.getByText('באחד התנאים חסר ערך')
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (!await firstAnswer.isVisible().catch(() => false)) {
            await s.click(control(/^ערך$/), { after: 800 })
          }
          if (!await firstAnswer.isVisible().catch(() => false)) continue
          await s.click(firstAnswer, { after: 900 }).catch(() => {})
          if (!await missingValue.isVisible().catch(() => false)) break
        }
        if (await missingValue.isVisible().catch(() => false)) throw new Error('condition value was not set')
        await page.keyboard.press('Escape')
        await s.pause(700)
        s.chapter('מה קורה כשהתנאי מתקיים')
        s.say('ובוחרים מה לעשות בשדה הזה: הסתרה.')
        await s.click(page.getByRole('checkbox', { name: 'הסתרת שדה', exact: true }), { after: 1400 })
        s.chapter('בדיקה בתצוגה המקדימה')
        s.say('בודקים בתצוגה המקדימה: מי שלא מבקש שיחה — לא רואה את השאלה.')
        const preview = page.locator('.form-editor-preview, [data-testid="form-editor-preview"]').first()
        const scope = (await preview.count()) ? preview : page
        await s.click(scope.getByText('אין לי כרגע בקשה לשיחה פרטית', { exact: true }).last(), { after: 1800 })
        await s.focus(scope, { label: 'השאלה מוסתרת בתצוגה המקדימה' })
        shared.thumbnailShot = await s.shot()
        s.say('ומי שמבקש שיחה — רואה אותה מיד.')
        await s.click(scope.getByText('אבקש שיחה לתיאום על סמך המידע שמסרתי', { exact: true }).last(), { after: 800 })
        await s.focus(scope.getByText(/שעות ואופן קשר/).last(), { label: 'השאלה מופיעה' })
        await s.pause(1400)
        s.chapter('פרסום')
        s.say('מפרסמים, והטופס מתנהג כך גם אצל מי שממלא אותו.')
        await s.click(page.getByTestId('save-form-button'), { after: 600 })
        await page.waitForURL(/\/forms\/[^/]+\/show/, { timeout: 30000 }).catch(() => {})
        await s.settle(1000)
        await s.pause(1600)
      },
    }],
  },
  {
    slug: 'accessible-form-keyboard-check',
    title: 'בדיקת נגישות לטופס לפני שמפרסמים',
    subtitle: 'מקלדת בלבד, הודעות שגיאה ברורות ותצוגה בטלפון',
    thumbnail: { headline: 'בדיקת נגישות', accent: 'לטופס' },
    closing: {
      title: 'בודקים לפני שמפרסמים',
      subtitle: 'מקלדת, הודעות שגיאה וטלפון. מי שנדרש לעמוד בתקן בודק גם עם קורא מסך',
      cue: 'מקלדת, הודעות שגיאה וטלפון. מי שנדרש לעמוד בתקן בודק גם עם קורא מסך.',
    },
    setup: async ({ page, base, api }, shared) => {
      shared.form = await createFromTemplate(page, base, api, 'work-completion-confirmation-form-template')
    },
    parts: ({ base }, shared) => [
      {
        kind: 'desktop',
        storageState: null,
        prepare: async (s) => {
          await s.goto(publicUrl(base, shared.form), { settle: 1500 })
        },
        body: async (s) => {
          const { page } = s
          s.chapter('מקלדת בלבד')
          s.say('בדיקה ראשונה: עוברים על הטופס בלי עכבר, רק עם המקש Tab.')
          // Keyboard only: hide the recorded pointer so nothing suggests a mouse.
          await page.evaluate(() => { const pointer = document.getElementById('__rec_pointer'); if (pointer) pointer.style.display = 'none' })
          await page.mouse.move(2, 2)
          // Start keyboard navigation from the top of the document.
          await page.evaluate(() => {
            window.scrollTo(0, 0)
            const start = document.createElement('span')
            start.tabIndex = -1
            document.body.prepend(start)
            start.focus()
            start.remove()
          })
          await s.pause(800)
          for (let i = 0; i < 12; i += 1) {
            await s.press('Tab', { after: 650 })
            if (await page.evaluate(() => document.activeElement?.closest('[name="work-completion-provider-name"], #work-completion-provider-name') !== null)) break
          }
          s.say('בכל רגע רואים איזה שדה פעיל, ואפשר להקליד בו.')
          await s.keyboardType('העסק של נועה', { delay: 60 })
          await s.pause(500)
          for (let i = 0; i < 3; i += 1) await s.press('Tab', { after: 750 })
          await s.pause(600)
          s.chapter('הודעות שגיאה')
          s.say('בדיקה שנייה: שולחים בלי למלא הכול, וקוראים את הודעות השגיאה.')
          const submit = page.getByRole('button', { name: shared.form.submit_button_text, exact: true })
          await s.scrollTo(submit, 700, { block: 'center' })
          await submit.focus()
          await s.press('Enter', { after: 1500 })
          s.say('כל שגיאה כתובה במילים ליד השדה שלה — לא רק בצבע אדום.')
          await s.focus(page.locator('[role="alert"], .text-red-500, [id$="-error"], [id*="error"]').first(), { label: 'הודעות השגיאה' })
          shared.thumbnailShot = await s.shot()
          await s.pause(3000)
        },
      },
      {
        kind: 'phone',
        label: { title: 'אותו טופס בטלפון', note: 'שדות ברוחב המסך וכפתורים שנוח ללחוץ עליהם' },
        storageState: null,
        prepare: async (s) => {
          await s.goto(publicUrl(base, shared.form), { settle: 1500 })
        },
        body: async (s) => {
          s.chapter('בטלפון')
          s.say('בדיקה שלישית: פותחים את הטופס בטלפון וגוללים עד הסוף.')
          await s.pause(1200)
          for (let i = 0; i < 4; i += 1) await s.scrollBy(520, 1100)
          await s.pause(1200)
        },
      },
    ],
  },
  {
    slug: 'email-notification-new-response',
    title: 'איך מקבלים מייל על כל טופס שמולא',
    subtitle: 'התראה במייל לכל תשובה חדשה, בלי להיכנס למערכת',
    thumbnail: { headline: 'מייל על כל', accent: 'תשובה חדשה' },
    closing: {
      title: 'לא מפספסים אף תשובה',
      subtitle: 'כל תשובה חדשה מגיעה למייל, והיא נשמרת גם בטבלת התגובות',
      cue: 'כל תשובה חדשה מגיעה למייל, והיא נשמרת גם בטבלת התגובות.',
    },
    setup: async ({ page, base, api }, shared) => {
      shared.form = await createFromTemplate(page, base, api, 'sports-camp-registration-form-template')
    },
    parts: ({ base }, shared) => [{
      kind: 'desktop',
      prepare: async (s) => {
        await s.goto(`${base}/forms/${shared.form.slug}/show/integrations`, { settle: 1500 })
      },
      body: async (s) => {
        const { page } = s
        s.chapter('אינטגרציות')
        s.say('בטופס שפורסם נכנסים ללשונית "אינטגרציות".')
        await s.pause(1600)
        s.say('בוחרים "התראת אימייל".')
        await s.click(page.getByText('התראת אימייל', { exact: true }).first(), { after: 1500 })
        const dialog = page.getByRole('dialog')
        s.chapter('הגדרת ההתראה')
        s.say('כתובת המייל שלכם כבר מופיעה כנמען.')
        await s.focus(dialog.getByText('noa@example.com').first(), { label: 'נמען ההתראה' })
        await s.hover(dialog.getByText('noa@example.com').first())
        await s.pause(2200)
        s.say('הנושא ותוכן המייל מוכנים מראש, ואפשר לערוך אותם.')
        await s.focus(dialog.getByText('נושא', { exact: true }).first().locator('xpath=ancestor::*[.//input or .//textarea][1]'), { label: 'נושא ותוכן המייל' })
        await s.hover(dialog.getByText('נושא', { exact: true }).first())
        await s.pause(2400)
        shared.thumbnailShot = await s.shot()
        s.say('שומרים — וההתראה פעילה.')
        await s.click(dialog.getByRole('button', { name: 'שמירה', exact: true }), { after: 1800 })
        await s.settle(800)
        await s.pause(2200)
      },
    }],
  },
  {
    // The onboarding video every new account gets (the WhatsApp welcome, the
    // site, YouTube). Recorded raw for the template-video kit: the line ids
    // are the kit script's (work/create-form-with-ai/plan/script.json), and
    // the kit cuts the AI's waits, so they play here in real time.
    slug: 'create-form-with-ai',
    title: 'איך יוצרים טופס עם AI ב-Formy, ומשנים אותו בשיחה',
    subtitle: 'כותבים במשפט אחד מה הטופס צריך לאסוף, וה-AI בונה אותו. את השינויים מבקשים בשיחה',
    thumbnail: { headline: 'טופס ראשון', accent: 'עם AI' },
    closing: {
      title: 'תארו את הטופס, ה-AI יבנה אותו',
      subtitle: 'ואת השינויים מבקשים בשיחה',
      cue: 'תארו את הטופס, ה-AI יבנה אותו. ואת השינויים מבקשים בשיחה.',
    },
    // A first visit: the reset makes the demo account new again (the creation
    // welcome, an unused AI allowance).
    newUser: true,
    parts: ({ base, api }, shared) => [
      {
        kind: 'desktop',
        label: 'יצירה עם AI',
        prepare: async (s) => {
          await s.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
          await s.goto(`${base}/forms/create`, { settle: 1200 })
          // Shown once, on a new account's first visit.
          const welcome = s.page.getByText(/ניצור יחד את הטופס הראשון שלכם/).first()
          if (!await welcome.waitFor({ state: 'visible', timeout: 15000 }).then(() => true, () => false)) {
            throw new Error('no creation welcome on /forms/create: the demo account is not new (set HOW_TO_RESET; the scene asks it for a new user)')
          }
          await s.still(welcome)
          await s.still(s.page.getByTestId('create-method-ai'))
        },
        body: async (s) => {
          const { page } = s
          s.chapter('יצירה עם AI')
          s.say('פותחים טופס חדש, ובוחרים יצירה עם AI.', { id: 'start' })
          await s.pause(1000)
          const composer = await s.click(page.getByTestId('create-method-ai'), { after: 0, cut: 'composer' })
          const prompt = page.getByTestId('ai-composer-prompt')
          await s.still(prompt, { timeout: 15000 })
          const quota = await page.getByTestId('ai-composer-quota').innerText().catch(() => '')
          if (quota && !/נותרו 10 /.test(quota)) throw new Error(`the AI allowance is not unused: "${quota}"`)
          await wait(200)
          composer()
          await s.pause(150)
          await s.click(prompt, { after: 150 })

          s.say('כותבים במשפט אחד מה הטופס צריך לאסוף.', { id: 'describe' })
          await s.keyboardType(AI_FORM_PROMPT, { rawDelay: 28 })

          s.say('וה-AI בונה אותו: שאלות, בדיקות ועיצוב.', { id: 'build' })
          const created = page.waitForResponse((r) => r.url() === `${api}/open/forms` && r.request().method() === 'POST', { timeout: AI_GENERATION_MS + 60000 })
          await s.click(page.getByTestId('ai-composer-submit'), { after: 0 })
          const generation = await generationTimelapse(s, { pressedAt: s.now() })
          // The overlay hands over to the editor, which saves the new form as a draft.
          const editor = s.mark('cut', { reason: 'editor' })
          editor.t = round3(Math.min(editor.t, generation.editorFrom))
          const form = (await (await created).json()).form
          shared.generated = { seconds: generation.seconds, keptReady: generation.keptReady, ...checkGeneratedForm(form) }
          shared.form = form
          console.log(`  generated in ${generation.seconds} s: ${shared.generated.blocks.join(', ')}`)
          await page.getByTestId('ai-generation-overlay').waitFor({ state: 'detached', timeout: 20000 })
          await page.getByText(/נשמר לאחרונה/).first().waitFor({ state: 'visible', timeout: 30000 })
          const preview = page.locator('.editor-preview-content')
          await s.still(preview)
          await wait(250)
          editor.end = round3(s.now())

          s.say('והטופס מוכן, עם כל מה שביקשתם.', { id: 'ready' })
          shared.thumbnailShot = await s.shot()
          await s.pause(400)
          // A glance down the rest of the form (the dates are already in view).
          await s.scrollWithin('.editor-preview-content', 100000, { ms: 1400 })
          const assistant = page.getByTestId('ai-chat-button')
          await s.pause(350)
          await aim(s, assistant)

          s.chapter('משנים בשיחה עם ה-AI')
          s.say('רוצים שינוי? פשוט מבקשים מעוזר ה-AI.', { id: 'ask' })
          const modal = page.getByTestId('ai-chat-modal')
          const chatPrompt = page.getByTestId('ai-chat-prompt')
          const opened = await s.click(assistant, { after: 0, cut: 'assistant' })
          await s.still(modal, { timeout: 15000 })
          await s.still(chatPrompt)
          await aim(s, chatPrompt)
          opened()
          await s.click(chatPrompt, { after: 150 })
          await s.keyboardType(AI_CHANGE_PROMPT, { rawDelay: 24 })
          const send = page.getByTestId('ai-chat-send')
          await aim(s, send)

          s.say('והוא מוסיף את השאלה, וגם את התנאי שלה.', { id: 'applied' })
          const replies = page.getByTestId('ai-chat-message-assistant')
          const reply = replies.nth(await replies.count())
          const replied = await assistantTurn(s, { ready: reply.locator('[data-testid^="ai-chat-outcome-"] li').last(), thinking: 0.35 })
          shared.changeReply = await checkChangeReply(reply)
          await s.still(reply)
          replied()
          await s.focus(reply.locator('[data-testid^="ai-chat-outcome-"]'), { kind: 'camera' })
          await s.pause(350)
          // Its row opens the new question in the editor as the modal closes;
          // the fade and the editor's own jump to it are cut.
          const reviewed = await s.click(reply.locator('[data-testid^="ai-chat-review-"]').filter({ hasText: /בחירה/ }).first(), { after: 0, cut: 'editor' })
          await modal.waitFor({ state: 'hidden', timeout: 5000 })
          await scrollSettled(page, '.editor-preview-content')
          await s.still(page.getByRole('button', { name: 'סגירה', exact: true }).filter({ visible: true }).first())
          await wait(150)
          reviewed()
          await s.scrollWithin('.editor-preview-content', 100000, { ms: 650 })
          // The next beat opens on a cut, which the recorder's calm before an
          // action would not hold back: the hold on the result is kept here.
          await s.holdCalm()

          s.say('גם לפרסם אפשר לבקש ממנו. אתם רק מאשרים.', { id: 'publish' })
          // With a field selected, the assistant would start the message with
          // the field's name: its settings close first, inside the cut.
          const reopened = s.cut('assistant')
          await s.click(page.getByRole('button', { name: 'סגירה', exact: true }).filter({ visible: true }).first(), { after: 120 })
          await s.click(page.getByTestId('ai-chat-button'), { after: 0 })
          await s.still(modal, { timeout: 15000 })
          await s.still(chatPrompt)
          await s.click(chatPrompt, { after: 100 })
          reopened()
          await wait(100)
          await s.keyboardType(AI_PUBLISH_PROMPT, { rawDelay: 26 })
          const confirm = page.getByTestId('ai-chat-request-confirm')
          // Sent with Enter: the send button was shown in the first turn.
          const asked = await assistantTurn(s, { ready: confirm, thinking: 0.45, enter: true })
          const card = confirm.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " rounded-xl ")][1]')
          await s.still(card)
          asked()
          // The pointer is still on the message box, clear of the card, so the
          // camera's focus does not hide it; it travels to the confirmation.
          await s.focus(card, { kind: 'camera' })
          await s.pause(500)
          const published = await s.click(confirm, { after: 0, cut: 'publish' })
          await page.waitForURL(/\/show\/share/, { timeout: 30000 })
          const live = page.getByText('הטופס פורסם ופעיל').first()
          await s.still(live, { timeout: 15000 })
          const link = page.getByTestId('copy-content-value').first()
          await s.still(link)
          const shown = await link.innerText()
          if (!/formy\.co\.il\/forms\//.test(shown)) throw new Error(`the share link shows "${shown}", not formy.co.il (set FRONT_URL in api/.env.codex)`)
          const copy = page.getByTestId('copy-content-button').first()
          await aim(s, copy)
          published()
          await s.pause(150)
          await s.click(copy, { after: 600 })
        },
      },
      {
        kind: 'phone',
        label: { title: 'ממלאים מהנייד' },
        storageState: null,
        prepare: async (s) => {
          const response = await s.page.request.get(`${api}/forms/${shared.form.slug}`)
          if (!response.ok()) throw new Error(`the published form is not public: HTTP ${response.status()}`)
          shared.public = await response.json()
          shared.fields = checkPublishedForm(shared.public)
          await s.goto(publicUrl(base, shared.public), { settle: 1200 })
          await s.still(s.page.locator(`input[id="${shared.fields.name.id}"], input[name="${shared.fields.name.id}"]`).first())
        },
        body: async (s) => {
          const { page } = s
          const { fields } = shared
          const input = (block) => page.locator(['input', 'textarea'].flatMap((tag) => [`${tag}[id="${block.id}"]`, `${tag}[name="${block.id}"]`]).join(', ')).first()
          s.chapter('שיתוף והרשמות')
          s.say('שולחים את הקישור, והנרשמים ממלאים מהנייד.', { id: 'share' })
          await s.type(input(fields.name), 'מיכל לוי', { rawDelay: 36, settle: 60 })
          await s.type(input(fields.phone), '0541234567', { rawDelay: 28, settle: 60 })
          await s.type(input(fields.email), 'michal.levy@example.com', { rawDelay: 22 })
          const typed = [[fields.name, 'מיכל לוי'], [fields.phone, '541234567'], [fields.email, 'michal.levy@example.com']]
          for (const [block, text] of typed) {
            const value = await input(block).inputValue()
            if (!value.replace(/[\s-]/g, '').endsWith(text.replace(/\s/g, ''))) throw new Error(`"${block.name}" shows "${value}" after typing "${text}"`)
          }

          s.say('ומי שעונה כן, רואה מיד שדה לפירוט.', { id: 'reveal' })
          await chooseOption(s, fields.date.id, fields.date12)
          // The number of participants keeps the form's default (1).
          if (!(await input(fields.participants).inputValue()).trim()) await s.type(input(fields.participants), '1', { rawDelay: 40 })
          await chooseOption(s, fields.sensitivity.id, 'כן', { after: 250 })
          const detail = input(fields.detail)
          await s.still(detail)
          await s.type(detail, 'רגישות קלה ללטקס', { rawDelay: 26, settle: 150 })
          const submit = page.getByRole('button', { name: shared.public.submit_button_text || 'שליחה', exact: true }).last()
          const sent = await s.click(submit, { after: 0, cut: 'submit' })
          const success = page.locator('.form-success-page').first()
          await success.waitFor({ state: 'visible', timeout: 30000 })
          await s.still(success)
          sent()
          await s.pause(1100)
        },
      },
    ],
  },
]

export { wait }
