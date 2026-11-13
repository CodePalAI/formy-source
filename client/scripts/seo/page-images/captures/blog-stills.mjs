#!/usr/bin/env node
// Product stills for blog figures: real screens of the product, from a local
// stack, with invented sample data (docs/seo/images). One command seeds the
// demo account and takes every still again:
//
//   ~/.cache/formy-heavy/heavy-run.sh "images: blog stills capture" -- \
//     client/scripts/seo/page-images/captures/run-blog-stills.sh capture [--only create,survey-phone] [--keep-db] [--trace]
//
// (README.md in this folder: prerequisites, the stills, what the stack changes.)
//
// run-blog-stills.sh starts the stack (see its header) and runs this script
// from client/ against it:
//
//   node scripts/seo/page-images/captures/blog-stills.mjs --base-url http://127.0.0.1:35702 \
//     --api-url http://127.0.0.1:29702 --out ~/.cache/formy-lanee/captures/<run> --php /opt/homebrew/opt/php@8.3/bin/php
//
// --only takes scene names (create, survey, request, termination, termination-plain)
// or still ids; a still's whole scene runs. Each scene builds its own form in
// the editor (or from the template, as users do), fills it as a respondent
// and shoots full-viewport PNGs: desktop 1280x800 at 2x, phone 390x844 at 3x.
// The manifest gives each still's crop rectangle in CSS px; nothing is
// cropped or retouched here. A still with "alternateOf" in the manifest is a
// second take of that still's subject. Only 127.0.0.1 and localhost are accepted.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { prepareDemo, runSeedPhp } from '../../../how-to-videos/seed.mjs'
import { pollPdf, PDF_REQUEST_MS, storedValue } from '../../../how-to-videos/steps.mjs'
import { signatureStrokes } from '../../../how-to-videos/recorder.mjs'
import { pdfInfo, pdfLayout, rasterizePages } from '../../../how-to-videos/pdf-view.mjs'
import * as lib from './blog-stills-lib.mjs'
import { SAMPLE } from './blog-stills-data.mjs'

const SCRIPT = 'client/scripts/seo/page-images/captures/blog-stills.mjs'
const RUNNER = 'client/scripts/seo/page-images/captures/run-blog-stills.sh'

const { values } = parseArgs({
  options: {
    'base-url': { type: 'string' },
    'api-url': { type: 'string' },
    out: { type: 'string' },
    php: { type: 'string', default: 'php' },
    only: { type: 'string', default: '' },
    email: { type: 'string', default: 'noa@example.com' },
    password: { type: 'string', default: 'Abcd@1234' },
    'no-reset': { type: 'boolean', default: false },
    trace: { type: 'boolean', default: false },
  },
})
if (!values['base-url'] || !values['api-url'] || !values.out) {
  console.error('usage: blog-stills.mjs --base-url <ui> --api-url <api> --out <dir> [--php php] [--only ids]')
  process.exit(2)
}
const base = lib.localUrl(values['base-url'], '--base-url')
const api = lib.localUrl(values['api-url'], '--api-url')
const out = values.out
const logs = join(out, 'logs')
mkdirSync(logs, { recursive: true })

const SCENES = {
  create: { stills: ['create-add-field', 'create-logic', 'create-logic-rule', 'create-share'], run: sceneCreate },
  survey: { stills: ['survey-editor', 'survey-phone', 'survey-responses', 'survey-export', 'survey-responses-data'], run: sceneSurvey },
  request: { stills: ['request-phone', 'request-table', 'request-table-data'], run: sceneRequest },
  // The template's signature field ships with the stamp off; the brief's
  // "חתימה וחותמת" box needs the owner to switch it on (a Lite feature).
  termination: { stills: ['termination-pdf'], run: (ctx) => sceneTermination(ctx, { stamp: true }) },
  'termination-plain': { stills: ['termination-pdf-plain'], run: (ctx) => sceneTermination(ctx, { stamp: false }) },
}
const wanted = values.only.split(',').map((x) => x.trim()).filter(Boolean)
for (const name of wanted) {
  if (!SCENES[name] && !Object.values(SCENES).some((scene) => scene.stills.includes(name))) throw new Error(`--only: no scene or still "${name}"`)
}
const selected = Object.keys(SCENES).filter((name) => !wanted.length || wanted.includes(name) || SCENES[name].stills.some((id) => wanted.includes(id)))

const git = lib.gitInfo()
const command = process.env.FORMY_STILLS_COMMAND || `${RUNNER} capture${values.only ? ` --only ${values.only}` : ''}`
const external = new Set()
const stills = []
const failures = []
const log = (...args) => console.log(`[blog-stills ${new Date().toTimeString().slice(0, 8)}]`, ...args)

log(`seeding ${values.email} (Lite, workspace "${SAMPLE.workspace}")`)
const prepared = await prepareDemo({
  def: { template: 'termination-letter-template', seed: { plan: 'lite', owner: { workspace: SAMPLE.workspace } } },
  api,
  apiDir: lib.API_DIR,
  clientDir: lib.CLIENT_DIR,
  outDir: logs,
  email: values.email,
  password: values.password,
  plan: 'lite',
  reset: !values['no-reset'],
  php: values.php,
  log,
})
log(`seeded: tier ${prepared.tier}, workspace ${prepared.workspace_id ?? ''}`)

const browser = await lib.launch()
const browserVersion = browser.version()
const storageState = await lib.signIn(browser, { base, email: values.email, password: values.password })
const ctx = {
  base,
  api,
  out,
  logs,
  async desktop({ signedIn = true } = {}) {
    const context = await lib.newContext(browser, { base, storageState: signedIn ? storageState : undefined, external })
    return { context, page: await context.newPage() }
  },
  async phone({ signedIn = false } = {}) {
    const context = await lib.newContext(browser, { base, phone: true, storageState: signedIn ? storageState : undefined, external })
    return { context, page: await context.newPage() }
  },
  // One still: shot now, recorded with what it shows.
  async still(page, { id, scene, target, description, crop = null, phone = false, sample = {}, notes = [], alternateOf = null }) {
    if (wanted.length && !wanted.includes(id) && !wanted.includes(scene)) return null
    const shot = await lib.shoot(page, { dir: out, id, phone })
    const shape = phone ? lib.PHONE : lib.DESKTOP
    const record = {
      id,
      file: shot.file,
      targetPage: target,
      description,
      viewport: { width: shape.width, height: shape.height },
      deviceScaleFactor: shape.deviceScaleFactor,
      device: phone ? 'phone (isMobile, hasTouch)' : 'desktop',
      pixels: { width: shape.width * shape.deviceScaleFactor, height: shape.height * shape.deviceScaleFactor },
      crop,
      capturedAt: lib.jerusalemIso(),
      productUrl: shot.url,
      product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
      scene,
      script: SCRIPT,
      command,
      sampleData: sample,
      alternateOf,
      notes: [...notes, ...(shot.busyAtShot.length ? [`still busy at the shot after waiting: ${shot.busyAtShot.join(', ')}`] : [])],
    }
    stills.push(record)
    log(`  still ${id} (${shot.file})`)
    return record
  },
}

for (const name of selected) {
  log(`scene ${name}`)
  try {
    await SCENES[name].run(ctx)
  } catch (error) {
    failures.push({ scene: name, error: String(error?.stack || error).slice(0, 4000) })
    console.error(`scene ${name} failed:`, error)
  }
}

writeManifest()
await contactSheet()
await browser.close()
log(`${stills.length} stills, ${failures.length} failed scenes -> ${out}`)
process.exit(failures.length ? 1 : 0)

// --- scenes -------------------------------------------------------------------

// A. /blog/how-to-create-a-form: a registration form from a blank form.
async function sceneCreate(ctx) {
  const A = SAMPLE.create
  const target = '/blog/how-to-create-a-form'
  const { page, context } = await ctx.desktop()
  try {
    await step(page, 'create-open', () => lib.openBlankEditor(page, ctx.base))
    await step(page, 'create-title', () => lib.setFormTitle(page, A.title))
    await step(page, 'create-name', async () => {
      await lib.addField(page, 'הזנת טקסט', A.fields.name)
      await lib.setFieldState(page, 'חובה')
    })
    await step(page, 'create-phone', async () => {
      await lib.addField(page, 'טלפון', A.fields.phone)
      await lib.setFieldState(page, 'חובה')
    })
    await step(page, 'create-email', () => lib.addField(page, 'אימייל', A.fields.email))

    // The moment of adding a field: the field types beside the form so far.
    await step(page, 'create-add-panel', async () => {
      const back = page.getByRole('button', { name: 'חזרה להוספת שדה' })
      if (await back.isVisible().catch(() => false)) await back.click()
      await lib.sleep(700)
      await lib.scrollAncestorsToTop(page.getByRole('button', { name: 'הזנת טקסט', exact: true }).first())
      await lib.waitSaved(page)
    })
    await ctx.still(page, {
      id: 'create-add-field',
      scene: 'create',
      target,
      description: 'Form editor of the sample form "הרשמה לסדנת אפייה" with three fields so far (שם מלא, טלפון, אימייל), and the "הוספת שדה" panel open beside the form with the field types in Hebrew.',
      crop: null,
      sample: { formTitle: A.title, fields: [A.fields.name, A.fields.phone, A.fields.email] },
      notes: [`add-field panel in CSS px: ${JSON.stringify(await addPanelBox(page))}`],
    })

    await step(page, 'create-when', async () => {
      await lib.addField(page, 'כפתור בחירה', A.fields.when)
      await lib.setOptions(page, A.whenOptions)
    })
    await step(page, 'create-allergy', async () => {
      await lib.addField(page, 'כפתור בחירה', A.fields.allergy)
      await lib.setOptions(page, ['כן', 'לא'])
    })
    await step(page, 'create-details', async () => {
      await lib.addField(page, 'הזנת טקסט', A.fields.details)
      await lib.setFieldState(page, 'מוסתר')
    })
    await step(page, 'create-logic', () => addShowWhenRule(page, { field: A.fields.allergy, firstField: A.fields.name, value: 'כן' }))
    const logic = await logicBox(page)
    await ctx.still(page, {
      id: 'create-logic',
      scene: 'create',
      target,
      description: `The settings panel of the field "${A.fields.details}" (hidden: "מוסתר" in the fields list), at its "לוגיקה מתקדמת" card with one rule: when "${A.fields.allergy}" is "כן", the action "הצגת שדה".`,
      crop: logic,
      sample: { formTitle: A.title, field: A.fields.details, rule: { when: A.fields.allergy, equals: 'כן', action: 'הצגת שדה' } },
    })
    await step(page, 'create-logic-open', async () => {
      await page.getByRole('button', { name: /^עריכת התנאים/ }).first().click()
      await lib.sleep(1200)
    })
    const rule = await popoverBox(page)
    await ctx.still(page, {
      id: 'create-logic-rule',
      scene: 'create',
      target,
      description: `The condition builder of the same field open: the rule "${A.fields.allergy}" equals "כן".`,
      crop: rule,
      sample: { rule: { when: A.fields.allergy, equals: 'כן' } },
      alternateOf: 'create-logic',
    })
    await page.keyboard.press('Escape')
    await lib.sleep(600)

    const form = await step(page, 'create-publish', async () => {
      await lib.waitSaved(page)
      const published = await lib.publishNewForm(page, ctx.api)
      await page.getByRole('heading', { name: 'שיתוף הטופס' }).first().waitFor({ timeout: 30000 })
      await page.getByText(/^https:\/\/formy\.co\.il\/forms\//).first().waitFor({ timeout: 30000 })
      return published
    })
    const shareBox = await shareSectionBox(page)
    await ctx.still(page, {
      id: 'create-share',
      scene: 'create',
      target,
      description: 'The published form\'s share page: its link on formy.co.il, the copy button and the share options the product offers.',
      crop: shareBox,
      sample: { formTitle: A.title, link: form.share_url },
    })
  } finally {
    await context.close()
  }
}

// B. /blog/open-ended-survey-questions: a short feedback survey.
async function sceneSurvey(ctx) {
  const B = SAMPLE.survey
  const target = '/blog/open-ended-survey-questions'
  const owner = await ctx.desktop()
  const { page } = owner
  let form
  try {
    await step(page, 'survey-open', () => lib.openBlankEditor(page, ctx.base))
    await step(page, 'survey-title', () => lib.setFormTitle(page, B.title))
    await step(page, 'survey-intro', () => addTextBlock(page, B.intro))
    await step(page, 'survey-rating', () => lib.addField(page, 'דירוג', B.fields.rating))
    await step(page, 'survey-choice', async () => {
      await lib.addField(page, 'כפתור בחירה', B.fields.choice)
      await lib.setOptions(page, B.choiceOptions)
    })
    await step(page, 'survey-open-question', async () => {
      await lib.addField(page, 'הזנת טקסט', B.fields.open)
      await lib.settingsSwitch(page, 'קלט מרובה שורות', true)
      await lib.scrollAncestorsToTop(page.getByLabel('שם השדה', { exact: true }).first())
      await lib.waitSaved(page)
    })
    const settings = await settingsPanelBox(page)
    await ctx.still(page, {
      id: 'survey-editor',
      scene: 'survey',
      target,
      description: `Form editor of "${B.title}" with the open question "${B.fields.open}" selected; its settings show "קלט מרובה שורות" switched on.`,
      crop: settings,
      sample: { formTitle: B.title, intro: B.intro, fields: [B.fields.rating, B.fields.choice, B.fields.open], choiceOptions: B.choiceOptions },
    })
    form = await step(page, 'survey-publish', () => lib.publishNewForm(page, ctx.api))
  } finally {
    await owner.context.close()
  }
  const ids = fieldIds(form, B.fields)

  // The respondent, on a phone.
  const respondent = await ctx.phone()
  try {
    const p = respondent.page
    await step(p, 'survey-phone-open', () => lib.openPublicForm(p, ctx.base, form.slug))
    await step(p, 'survey-phone-fill', async () => {
      await p.getByRole('radio', { name: `דירוג ${B.phoneAnswer.rating}`, exact: true }).first().click()
      await lib.choose(p, ids.choice, B.phoneAnswer.choice)
      const area = p.locator(`textarea[name="${ids.open}"], [id="${ids.open}"] textarea`).first()
      await area.click()
      await area.pressSequentially(B.phoneAnswer.open, { delay: 4 })
      await area.evaluate((node) => node.scrollIntoView({ block: 'center' }))
    })
    const area = p.locator(`textarea[name="${ids.open}"], [id="${ids.open}"] textarea`).first()
    const label = p.getByText(B.fields.open, { exact: true }).first()
    await ctx.still(p, {
      id: 'survey-phone',
      scene: 'survey',
      target,
      phone: true,
      description: 'The survey on a phone: its intro, the rating and choice answered, and the long-text question with a three-line Hebrew answer typed in, before sending.',
      crop: lib.cropAround([await lib.boxOf(label), await lib.boxOf(area)], lib.PHONE, { pad: 16 }),
      sample: { answer: B.phoneAnswer },
      notes: ['not sent: the responses table holds only the seeded responses'],
    })
  } finally {
    await respondent.context.close()
  }

  seedResponses(form, B.responses.map((r) => ({
    data: { [ids.rating]: r.rating, [ids.choice]: r.choice, [ids.open]: r.open },
    minutes_ago: minutesSince(r.sent),
  })))

  const view = await ctx.desktop()
  try {
    const p = view.page
    await step(p, 'survey-table', () => openSubmissions(p, ctx.base, form.slug))
    await ctx.still(p, {
      id: 'survey-responses',
      scene: 'survey',
      target,
      description: `The owner's responses table of "${B.title}" with ${B.responses.length} invented responses; the open answers are readable in their column.`,
      crop: await tableBox(p),
      sample: { responses: B.responses },
    })
    await step(p, 'survey-export-open', async () => {
      await p.getByTestId('submission-export-trigger').first().click()
      const modal = p.getByTestId('submission-export-modal')
      await modal.waitFor({ state: 'visible', timeout: 15000 })
      await modal.getByRole('radio', { name: /CSV/ }).first().click()
      await lib.sleep(500)
    })
    const modal = p.getByTestId('submission-export-modal')
    await ctx.still(p, {
      id: 'survey-export',
      scene: 'survey',
      target,
      description: 'The responses export dialog ("ייצוא תגובות") with "טבלת CSV" chosen as the file type; nothing is downloaded.',
      crop: lib.cropAround([await lib.boxOf(modal)], lib.DESKTOP, { pad: 8 }),
      sample: { format: 'CSV' },
    })
    await p.keyboard.press('Escape')
    await p.getByTestId('submission-export-modal').waitFor({ state: 'hidden', timeout: 15000 })
    await step(p, 'survey-responses-data', () => showDataTable(p, { row: B.responses[0].open, wrap: [B.fields.open] }))
    await ctx.still(p, {
      id: 'survey-responses-data',
      scene: 'survey',
      target,
      description: `Alternate of survey-responses: the same ${B.responses.length} invented responses in the "טבלת נתונים" view ("תאריך יצירה" column hidden), with the open question's column set to wrap its text.`,
      crop: await tableBox(p),
      sample: { responses: B.responses },
      alternateOf: 'survey-responses',
    })
  } finally {
    await view.context.close()
  }
}

// C. /blog/form-1514-explained and /blog/form-1500-explained: a departing
// employee asks the employer (the sample bakery) for documents.
async function sceneRequest(ctx) {
  const C = SAMPLE.request
  const targets = ['/blog/form-1514-explained', '/blog/form-1500-explained']
  const owner = await ctx.desktop()
  const { page } = owner
  let form
  try {
    await step(page, 'request-open', () => lib.openBlankEditor(page, ctx.base))
    await step(page, 'request-title', () => lib.setFormTitle(page, C.title))
    await step(page, 'request-intro', () => addTextBlock(page, C.intro))
    await step(page, 'request-name', async () => {
      await lib.addField(page, 'הזנת טקסט', C.fields.name)
      await lib.setFieldState(page, 'חובה')
    })
    await step(page, 'request-phone-field', async () => {
      await lib.addField(page, 'טלפון', C.fields.phone)
      await lib.setFieldState(page, 'חובה')
    })
    await step(page, 'request-email', () => lib.addField(page, 'אימייל', C.fields.email))
    await step(page, 'request-docs', async () => {
      await lib.addField(page, 'בחירה מרובה', C.fields.docs)
      await lib.setOptions(page, C.docOptions)
      // Shown as checkboxes, not a drop-down list.
      await lib.settingsSwitch(page, 'כפתורי בחירה', true)
      await lib.setFieldState(page, 'חובה')
    })
    await step(page, 'request-note', async () => {
      await lib.addField(page, 'הזנת טקסט', C.fields.note)
      await lib.settingsSwitch(page, 'קלט מרובה שורות', true)
      await lib.waitSaved(page)
    })
    form = await step(page, 'request-publish', () => lib.publishNewForm(page, ctx.api))
  } finally {
    await owner.context.close()
  }
  const ids = fieldIds(form, C.fields)

  const employee = await ctx.phone()
  try {
    const p = employee.page
    const dana = C.dana
    await step(p, 'request-phone-open', () => lib.openPublicForm(p, ctx.base, form.slug))
    const docsGroup = p.getByRole('group', { name: new RegExp(`^${escapeRegExp(C.fields.docs)}`) }).first()
    await step(p, 'request-phone-fill', async () => {
      await textbox(p, C.fields.name).fill(dana.name)
      await textbox(p, C.fields.phone).fill(dana.phone)
      await textbox(p, C.fields.email).fill(dana.email)
      for (const doc of dana.docs) await docsGroup.getByRole('checkbox', { name: doc, exact: true }).click()
      if (dana.note) await textbox(p, C.fields.note).fill(dana.note)
      await docsGroup.evaluate((node) => node.scrollIntoView({ block: 'center' }))
    })
    await ctx.still(p, {
      id: 'request-phone',
      scene: 'request',
      target: targets,
      phone: true,
      description: `The sample form "${C.title}" on a phone, filled in as ${dana.name}, with "מכתב על הפסקת העבודה" and "תלושי שכר" ticked, before sending.`,
      crop: lib.cropAround([await lib.boxOf(docsGroup)], lib.PHONE, { pad: 16 }),
      sample: { workspace: SAMPLE.workspace, ...dana },
    })
    await step(p, 'request-phone-send', () => submitPublicForm(p, form))
  } finally {
    await employee.context.close()
  }

  seedResponses(form, C.others.map((r) => ({
    data: { [ids.name]: r.name, [ids.phone]: storedValue({ type: 'phone_number' }, r.phone), [ids.email]: r.email, [ids.docs]: r.docs, ...(r.note ? { [ids.note]: r.note } : {}) },
    minutes_ago: minutesSince(r.sent),
  })))

  const view = await ctx.desktop()
  try {
    const p = view.page
    await step(p, 'request-table-open', () => openSubmissions(p, ctx.base, form.slug))
    // The overview shows the first three visible fields ("הסקירה מציגה עד שלושה
    // שדות מהבחירה שלכם"): hide the phone and email columns, as an owner would,
    // so it lists who asked, for which documents, and their note.
    await step(p, 'request-table-fields', async () => {
      await hideColumns(p, [C.fields.phone, C.fields.email])
      await p.getByTestId('submission-overview-row').first().getByText(C.dana.docs[0]).first().waitFor({ state: 'visible', timeout: 15000 })
    })
    await ctx.still(p, {
      id: 'request-table',
      scene: 'request',
      target: targets,
      description: `The owner's (${SAMPLE.workspace}) responses overview of "${C.title}" with the phone and email columns hidden through "שדות": ${C.others.length + 1} invented requests, ${C.dana.name}'s among them, each with the documents asked for and the note.`,
      crop: await tableBox(p),
      sample: { requests: [C.dana, ...C.others] },
    })
    await step(p, 'request-table-data', () => showDataTable(p, { row: C.dana.name, wrap: [C.fields.docs, C.fields.note] }))
    await ctx.still(p, {
      id: 'request-table-data',
      scene: 'request',
      target: targets,
      description: `Alternate of request-table: the same ${C.others.length + 1} invented requests in the "טבלת נתונים" view (phone, email and "תאריך יצירה" columns hidden), with the documents and note columns set to wrap their text.`,
      crop: await tableBox(p),
      sample: { requests: [C.dana, ...C.others] },
      alternateOf: 'request-table',
    })
  } finally {
    await view.context.close()
  }
}

// C3. The termination letter template, filled and signed by the sample
// employer, and the response's PDF as the product renders it.
async function sceneTermination(ctx, { stamp = false } = {}) {
  const T = SAMPLE.termination
  const id = stamp ? 'termination-pdf' : 'termination-pdf-plain'
  const targets = ['/blog/form-1514-explained', '/blog/form-1500-explained']
  const owner = await ctx.desktop()
  let form
  try {
    const p = owner.page
    form = await step(p, `${id}-create`, async () => {
      await p.goto(`${ctx.base}/forms/create?template=termination-letter-template`, { waitUntil: 'domcontentloaded' })
      await p.getByTestId('create-method-predefined').click({ timeout: 60000 })
      return lib.publishNewForm(p, ctx.api)
    })
    if (stamp) {
      await step(p, `${id}-enable-stamp`, async () => {
        await p.goto(`${ctx.base}/forms/${form.slug}/edit`, { waitUntil: 'domcontentloaded' })
        await p.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
        await lib.settle(p)
        await lib.selectFieldInEditor(p, 'חתימת מורשה החתימה מטעם המעסיק')
        const group = p.getByTestId('field-signature-stamp')
        await group.scrollIntoViewIfNeeded()
        await group.getByText('רשות', { exact: true }).first().click()
        await lib.sleep(500)
        form = await lib.saveForm(p, ctx.api)
      })
    }
  } finally {
    await owner.context.close()
  }

  const employer = await ctx.desktop({ signedIn: false })
  try {
    const p = employer.page
    await step(p, `${id}-fill`, async () => {
      await lib.openPublicForm(p, ctx.base, form.slug)
      for (const [key, value] of Object.entries(T.text)) await p.locator(`[name="termination-letter-${key}"]`).first().fill(value)
      for (const [key, value] of Object.entries(T.select)) await lib.choose(p, `termination-letter-${key}`, value)
      await pickDate(p, 'termination-letter-end-date', T.endDate)
      await pickToday(p, 'termination-letter-date')
    })
    await step(p, `${id}-sign`, () => (stamp ? signOverStamp(p, 'termination-letter-signature', T) : signPad(p, 'termination-letter-signature', T.signer)))
    await step(p, `${id}-send`, () => submitPublicForm(p, form))
  } finally {
    await employer.context.close()
  }

  const view = await ctx.desktop()
  try {
    const p = view.page
    const pdfFile = join(ctx.out, `${id}.pdf`)
    await step(p, `${id}-export`, async () => {
      await openSubmissions(p, ctx.base, form.slug)
      await p.getByTestId('submission-overview-row').first().getByTestId('submission-view-button').click()
        .catch(() => p.getByTestId('submission-view-button').first().click())
      const detail = p.getByTestId('submission-detail-dialog')
      await detail.waitFor({ state: 'visible', timeout: 30000 })
      await detail.getByTestId('submission-export-trigger').click()
      const modal = p.getByTestId('submission-export-modal')
      const radio = modal.getByRole('radio', { name: /PDF/ }).first()
      if (!(await radio.isChecked({ timeout: 5000 }).catch(() => false))) await radio.click()
      const response = p.waitForResponse((r) => r.request().method() === 'GET' && /\/submissions\/\d+\/pdf/.test(r.url().split('?')[0]), { timeout: PDF_REQUEST_MS })
      await modal.getByTestId('submission-export-submit').click()
      const link = await (await response).json()
      if (!link?.url) throw new Error('the PDF export answered without a link')
      const { body } = await pollPdf(p, link.url)
      writeFileSync(pdfFile, body)
    })
    const pages = rasterizePages(pdfFile, ctx.out, { dpi: 300, prefix: `${id}-page` })
    const info = pdfInfo(pdfFile)
    const layout = pdfLayout(pdfFile)
    const crops = pdfCrops(layout, info)
    stills.push({
      id,
      file: pages[0],
      files: pages,
      pdf: `${id}.pdf`,
      targetPage: targets,
      description: stamp
        ? `The PDF of a response to "${form.title}" (a form created from /templates/termination-letter-template as users do, with its signature field's "חתימה וחותמת" setting "חותמת של החברה מתחת לחתימה" switched to "רשות", a Lite-plan feature), filled by ${T.text['employer-name']} for ${T.text['employee-name']}, last day ${T.endDateLabel}, "${T.select['end-type']}", and signed over the company stamp made in the form; ${pages.length} page(s) at 300 dpi.`
        : `The PDF of a response to "${form.title}" (a form created from /templates/termination-letter-template as users do, unchanged: its signature field has no stamp), filled and signed by ${T.text['employer-name']} for ${T.text['employee-name']}, last day ${T.endDateLabel}, "${T.select['end-type']}"; ${pages.length} page(s) at 300 dpi.`,
      viewport: null,
      deviceScaleFactor: null,
      device: 'PDF rasterised with pdftoppm -r 300',
      pdfPage: { widthPt: info.width, heightPt: info.height, pages: info.pages },
      crop: crops,
      capturedAt: lib.jerusalemIso(),
      product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
      scene: stamp ? 'termination' : 'termination-plain',
      script: SCRIPT,
      command,
      sampleData: T,
      alternateOf: stamp ? null : 'termination-pdf',
      notes: crops.notes,
    })
    log(`  still ${id} (${pages.join(', ')})`)
  } finally {
    await view.context.close()
  }
}

// --- steps --------------------------------------------------------------------

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// "Show this field only when <field> is <value>": the field is already hidden
// ("מוסתר"); its advanced logic gets one condition and the action "הצגת שדה".
// The same moves as the how-to video conditional-logic-show-hide-field.
async function addShowWhenRule(page, { field, firstField, value }) {
  // Exact: the hint under "מוסתר" mentions "בלוגיקה מתקדמת" too.
  const logic = page.getByText('לוגיקה מתקדמת', { exact: true }).first()
  await logic.scrollIntoViewIfNeeded()
  await logic.click()
  await lib.sleep(900)
  await page.getByRole('button', { name: 'הוספת תנאי' }).first().click()
  await lib.sleep(1000)
  await page.getByRole('button', { name: 'הוספת תנאי' }).last().click()
  await lib.sleep(1100)
  const control = (text) => page.locator('button, [role="combobox"]').filter({ hasText: text }).last()
  await control(new RegExp(`^${escapeRegExp(firstField)}`)).click()
  await lib.sleep(800)
  // Picking the field re-renders the row about a second later, which closes a
  // value list opened too early.
  await page.getByRole('option', { name: new RegExp(escapeRegExp(field)) }).first().click()
  await lib.sleep(3500)
  const answer = page.getByRole('option', { name: value, exact: true }).first()
  const missing = page.getByText('באחד התנאים חסר ערך')
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (!await answer.isVisible().catch(() => false)) {
      await control(/^ערך$/).click()
      await lib.sleep(800)
    }
    if (!await answer.isVisible().catch(() => false)) continue
    await answer.click().catch(() => {})
    await lib.sleep(900)
    if (!await missing.isVisible().catch(() => false)) break
  }
  if (await missing.isVisible().catch(() => false)) throw new Error('the condition has no value')
  await page.keyboard.press('Escape')
  await lib.sleep(700)
  await page.getByRole('checkbox', { name: 'הצגת שדה', exact: true }).click()
  await lib.sleep(1200)
}

// A named step: on failure its screen and accessibility tree go to
// logs/failed; with --trace every step's end screen goes to logs/steps.
// An intro at the top of the form: the product's "טקסט" block, its first line
// in bold, typed into the block's content editor as an author would.
async function addTextBlock(page, { name, heading, body }) {
  await lib.addField(page, 'טקסט', name)
  const editor = page.locator('.ql-editor').first()
  await editor.scrollIntoViewIfNeeded()
  await editor.click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.type(heading, { delay: 10 })
  await page.keyboard.press('ControlOrMeta+b')
  await page.keyboard.press('Enter')
  await page.keyboard.type(body, { delay: 10 })
  await lib.sleep(600)
  const html = await editor.innerHTML()
  if (!html.includes('<strong>') || !html.includes(body)) throw new Error(`the intro did not take: ${html.slice(0, 200)}`)
  await editor.evaluate((node) => node.blur())
}

async function step(page, name, fn) {
  try {
    const result = await fn()
    if (values.trace) await lib.evidence(page, join(logs, 'steps'), name).catch(() => {})
    return result
  } catch (error) {
    await lib.evidence(page, join(logs, 'failed'), name).catch(() => {})
    throw new Error(`${name}: ${error.message}`, { cause: error })
  }
}

function fieldIds(form, names) {
  const ids = {}
  for (const [key, name] of Object.entries(names)) {
    const property = form.properties.find((p) => p.name === name)
    if (!property) throw new Error(`the form has no field "${name}"`)
    ids[key] = property.id
  }
  return ids
}

// Minutes from a clock time in Israel, `daysAgo` days before today, to now. A
// seeded response keeps the hour people send at, whatever the hour of the
// capture.
function minutesSince({ daysAgo, time }) {
  const now = new Date()
  const [today, clock] = lib.jerusalemIso(now).split('T')
  const day = new Date(`${today}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - daysAgo)
  const at = new Date(`${day.toISOString().slice(0, 10)}T${time}:00${clock.slice(8)}`)
  return Math.floor((now.getTime() - at.getTime()) / 60000)
}

function seedResponses(form, submissions) {
  const file = join(logs, `seed-${form.id}.json`)
  writeFileSync(file, JSON.stringify({ form_id: form.id, submissions }))
  const result = runSeedPhp('submissions', { SEED_PAYLOAD: file, HOW_TO_EMAIL: values.email }, { apiDir: lib.API_DIR, php: values.php })
  log(`  seeded ${result.submissions.length} responses on form ${form.id}`)
  forgetCachedCount(form.id)
  return result
}

// The form header's response count is cached for 15 minutes. Responses seeded
// outside a request leave it behind, so drop it (with the model's own forget())
// and the header counts what the table lists, as it does once the cache expires.
function forgetCachedCount(formId) {
  const code = `App\\Models\\Forms\\Form::find(${Number(formId)})?->forget('submissions_count');`
  const result = spawnSync(values.php, ['artisan', 'tinker', '--env=codex', `--execute=${code}`], {
    cwd: lib.API_DIR,
    encoding: 'utf8',
    env: { ...process.env, APP_ENV: 'codex' },
    timeout: 120000,
  })
  if (result.status !== 0) throw new Error(`could not reset the cached response count of form ${formId}: ${String(result.stderr || result.stdout || result.error?.message || '').slice(-400)}`)
}

async function expectChecked(locator, checked) {
  for (let i = 0; i < 20; i += 1) {
    if (await locator.isChecked().catch(() => null) === checked) return
    await lib.sleep(150)
  }
  throw new Error(`checkbox did not become ${checked ? 'checked' : 'unchecked'}`)
}

// A public form's input, by its field's label (the phone input's name is not the field id).
function textbox(page, label) {
  return page.getByRole('textbox', { name: label, exact: true }).first()
}

async function submitPublicForm(page, form) {
  const sent = page.waitForResponse((r) => r.request().method() === 'POST' && /\/forms\/[^/?#]+\/answer(?:[?#]|$)/.test(r.url()) && !r.request().headers().precognition, { timeout: 185000 })
  const label = form.submit_button_text || 'שליחה'
  await page.getByRole('button', { name: label, exact: true }).last().click()
  const response = await sent
  if (!response.ok()) throw new Error(`the response was not accepted: HTTP ${response.status()} ${(await response.text()).slice(0, 300)}`)
  await lib.sleep(1500)
}

async function openSubmissions(page, base, slug) {
  await page.goto(`${base}/forms/${slug}/show/submissions`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('submission-overview-row').first().waitFor({ state: 'visible', timeout: 60000 })
    .catch(() => page.getByTestId('submissions-table').first().waitFor({ state: 'visible', timeout: 30000 }))
  await lib.settle(page)
}

async function pickDate(page, id, iso) {
  await page.locator(`[id="${id}"]`).first().click()
  const day = page.locator(`.vc-day.id-${iso}:not(.is-not-in-month) .vc-day-content`).first()
  for (let i = 0; i < 24 && !await day.isVisible().catch(() => false); i += 1) {
    await page.locator('.vc-prev').first().click()
    await lib.sleep(250)
  }
  await day.click()
  await page.keyboard.press('Escape')
  await lib.sleep(300)
}

async function pickToday(page, id) {
  await page.locator(`[id="${id}"]`).first().click()
  await page.locator('.vc-day.is-today:not(.is-not-in-month) .vc-day-content').first().click()
  await page.keyboard.press('Escape')
  await lib.sleep(300)
}

async function signPad(page, id, signer) {
  const wrapper = page.locator(`[id="${id}"]`).first()
  const consent = wrapper.locator('input[type="checkbox"]').first()
  if (await consent.count()) await consent.click()
  await lib.sleep(600)
  const canvas = wrapper.locator('canvas').first()
  await canvas.scrollIntoViewIfNeeded()
  const box = await canvas.boundingBox()
  await lib.drawSignature(page, canvas, signatureStrokes(box, { hand: 1, seed: signer }))
  await lib.sleep(400)
}

// The signer makes the bakery's stamp in the form and signs over it (the
// field's "חתימה וחותמת" option; test/e2e/signature-stamp.spec.ts drives the same).
async function signOverStamp(page, id, T) {
  const field = page.locator(`[data-field-id="${id}"], [id="${id}"]`).first()
  await field.scrollIntoViewIfNeeded()
  const consent = field.getByRole('checkbox').first()
  const composer = field.locator('.stamp-composer').first()
  await consent.or(composer).first().waitFor({ state: 'visible', timeout: 30000 })
  if (await consent.isVisible().catch(() => false)) await consent.click()
  await composer.waitFor({ state: 'visible', timeout: 15000 })
  const stampRadio = composer.getByRole('radio', { name: /^חותמת/ })
  if (await stampRadio.count()) await stampRadio.first().click()
  await composer.getByRole('button', { name: /הוספת חותמת/ }).first().click()
  await composer.getByRole('button', { name: /יצירת חותמת/ }).click()
  await composer.getByLabel('שם החברה או העסק').fill(T.text['employer-name'])
  await composer.getByRole('button', { name: 'שימוש בחותמת' }).click()
  await composer.locator('.stamp-sheet__item--stamp').first().waitFor({ state: 'visible', timeout: 15000 })
  await composer.getByRole('button', { name: 'לחתימה מעל החותמת' }).click()
  const sheet = composer.locator('.stamp-sheet').first()
  const box = await sheet.boundingBox()
  await lib.drawSignature(page, sheet, signatureStrokes(box, { hand: 1, seed: T.signer }))
  await lib.sleep(500)
}

// --- where the subject is -----------------------------------------------------

async function addPanelBox(page) {
  const tile = page.getByRole('button', { name: 'הזנת טקסט', exact: true }).first()
  const panel = tile.locator('xpath=ancestor::*[self::aside or self::section or @role="complementary" or contains(@class, "sidebar") or contains(@class, "panel")][1]')
  return (await lib.boxOf(panel)) || (await lib.boxOf(tile))
}

async function settingsPanelBox(page) {
  const name = page.getByLabel('שם השדה', { exact: true }).first()
  const panel = name.locator('xpath=ancestor::*[self::aside or @role="complementary" or contains(@class, "sidebar") or contains(@class, "panel")][1]')
  const box = (await lib.boxOf(panel)) || (await lib.boxOf(name))
  return box ? lib.cropAround([box], lib.DESKTOP, { pad: 0 }) : null
}

async function logicBox(page) {
  const section = page.getByText('לוגיקה מתקדמת', { exact: true }).first()
  const select = page.getByRole('checkbox', { name: 'הצגת שדה' }).first()
  // The "לוגיקה מתקדמת" card from its top, right under the panel's header.
  await lib.scrollBelowSticky(section.locator('xpath=ancestor::*[contains(@class, "rounded")][1]'))
  const inView = (box) => box && box.y >= 0 && box.y + box.height <= lib.DESKTOP.height
  const boxes = [await lib.boxOf(section), await lib.boxOf(page.getByRole('button', { name: /^עריכת התנאים/ }).first()),
    await lib.boxOf(page.getByText('מה לעשות בשדה הזה').first()), await lib.boxOf(select),
    await lib.boxOf(page.getByText('מצב השדה').first())].filter(inView)
  return lib.cropAround(boxes, lib.DESKTOP, { pad: 24 })
}

async function popoverBox(page) {
  const popover = page.locator('[data-reka-popper-content-wrapper], [role="dialog"]').filter({ hasText: 'ערך' }).last()
  const box = await lib.boxOf(popover)
  return box ? lib.cropAround([box], lib.DESKTOP, { pad: 12 }) : null
}

// The "הטופס פורסם ופעיל" notice and the "שיתוף הטופס" card, each with its frame.
async function shareSectionBox(page) {
  const card = (locator) => locator.locator('xpath=ancestor::*[contains(@class, "rounded")][1]')
  const published = page.getByRole('heading', { name: 'הטופס פורסם ופעיל' }).first()
  const share = page.getByRole('heading', { name: 'שיתוף הטופס' }).first()
  const boxes = [
    (await lib.boxOf(card(published))) || (await lib.boxOf(published)),
    (await lib.boxOf(card(share))) || (await lib.boxOf(share)),
    await lib.boxOf(page.getByText(/^https:\/\/formy\.co\.il\/forms\//).first()),
    await lib.boxOf(page.getByRole('button', { name: 'קוד QR' }).first()),
  ]
  return lib.cropAround(boxes, lib.DESKTOP, { pad: 16 })
}

// Unticks columns in the responses' "שדות" panel.
async function hideColumns(page, labels) {
  await page.getByTestId('submissions-fields-button').click()
  const panel = page.getByTestId('submissions-fields-panel')
  await panel.waitFor({ state: 'visible', timeout: 15000 })
  for (const label of labels) {
    const box = panel.getByRole('checkbox', { name: label, exact: true })
    await box.click()
    await expectChecked(box, false)
  }
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden', timeout: 15000 })
}

// "טבלת נתונים", the responses view where choice tags show whole (the
// overview's two-line cells cut their lower edge), with the given columns set
// to "גלישת טקסט" so their answers do not end in an ellipsis. "תאריך יצירה" is
// hidden: with it the table is wider than the page, and the pinned actions
// column covers the dates.
async function showDataTable(page, { row, wrap }) {
  await page.getByTestId('submissions-view-table').click()
  const table = page.getByTestId('submissions-table').locator('table').first()
  await table.locator('tbody tr').filter({ hasText: row }).first().waitFor({ state: 'visible', timeout: 15000 })
  await hideColumns(page, ['תאריך יצירה'])
  for (const label of wrap) {
    await page.getByRole('button', { name: `אפשרויות לשדה ${label}`, exact: true }).click()
    const option = page.getByRole('button', { name: 'גלישת טקסט', exact: true })
    await option.click()
    await page.keyboard.press('Escape')
    await option.waitFor({ state: 'hidden', timeout: 15000 })
  }
  await lib.clearPointerAndFocus(page)
  await lib.settle(page)
}

async function tableBox(page) {
  const table = page.getByTestId('submissions-table').first()
  const box = await lib.boxOf(table)
  return box ? lib.cropAround([box], lib.DESKTOP, { pad: 0 }) : null
}

// Where the signature, its box and the sending time are on the PDF's pages,
// in PDF points and in the 300 dpi page images' pixels.
function pdfCrops(layout, info) {
  const scale = 300 / 72
  const notes = []
  const rect = (page, boxes, pad = 12) => {
    const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad)
    const y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad)
    const x1 = Math.min(info.width, Math.max(...boxes.map((b) => b.x + b.w)) + pad)
    const y1 = Math.min(info.height, Math.max(...boxes.map((b) => b.y + b.h)) + pad)
    const pt = { x: round(x0), y: round(y0), width: round(x1 - x0), height: round(y1 - y0) }
    return { page, pt, px300: { x: Math.round(x0 * scale), y: Math.round(y0 * scale), width: Math.round((x1 - x0) * scale), height: Math.round((y1 - y0) * scale) } }
  }
  // pdftohtml writes Hebrew in visual order and drops the spaces between
  // Hebrew words, so a phrase is compared without spaces, both ways round.
  const squash = (text) => text.replace(/\s+/g, '')
  const flip = (text) => [...text].reverse().join('')
  const matches = (line, wanted, exact) => (wanted instanceof RegExp
    ? wanted.test(line.text)
    : [squash(line.text), flip(squash(line.text))].some((text) => (exact ? text === squash(wanted) : text.includes(squash(wanted)))))
  const find = (wanted, exact = false) => layout.flatMap((page) => page.lines.filter((line) => matches(line, wanted, exact)).map((line) => ({ page: page.number, line })))
  const lineBox = (line) => ({ x: line.x, y: line.y, w: line.w, h: line.h })
  const result = { units: 'pt: PDF points from the page top left; px300: pixels of the 300 dpi page image', notes }
  const signatureLabel = find('חתימת מורשה החתימה')[0]
  if (signatureLabel) {
    const page = layout.find((p) => p.number === signatureLabel.page)
    const below = page.images.filter((img) => img.y >= signatureLabel.line.y - 4 && img.y < signatureLabel.line.y + 260)
    const stampBox = find('חתימה וחותמת', true).filter((hit) => hit.page === page.number)
    result.signature = rect(page.number, [{ x: signatureLabel.line.x, y: signatureLabel.line.y, w: signatureLabel.line.w, h: signatureLabel.line.h }, ...below,
      ...stampBox.map((hit) => ({ x: hit.line.x, y: hit.line.y, w: hit.line.w, h: hit.line.h }))])
    result.signature.what = stampBox.length ? 'the signature block with its "חתימה וחותמת" box' : 'the signature block (this PDF has no "חתימה וחותמת" box)'
    if (!stampBox.length) notes.push('No "חתימה וחותמת" text was found on the signature\'s page: the response was signed without a stamp, so the PDF prints a plain signature block.')
  } else {
    notes.push('The signature field\'s label was not found in the PDF text layer.')
  }
  const sentAt = find(/\d{1,2}[./]\d{1,2}[./]\d{2,4}.*\d{1,2}:\d{2}|\d{1,2}:\d{2}.*\d{1,2}[./]\d{1,2}[./]\d{2,4}/)
  if (sentAt.length) {
    const first = sentAt[0]
    result.sentAt = rect(first.page, [{ x: first.line.x, y: first.line.y, w: first.line.w, h: first.line.h }], 8)
    result.sentAt.text = first.line.text
    result.sentAt.what = 'the date and time of sending as printed'
    if (sentAt.length > 1) result.sentAtElsewhere = sentAt.slice(1).map((hit) => ({ ...rect(hit.page, [{ x: hit.line.x, y: hit.line.y, w: hit.line.w, h: hit.line.h }], 8), text: hit.line.text }))
  } else {
    notes.push('No date with a time was found in the PDF text layer.')
  }
  const certificate = [...find('מועד החתימה', true), ...find('מועד הקבלה', true)]
  if (certificate.length) {
    const pageNumber = certificate[0].page
    const page = layout.find((p) => p.number === pageNumber)
    const labels = certificate.filter((hit) => hit.page === pageNumber).map((hit) => hit.line)
    const rows = page.lines.filter((line) => labels.some((label) => Math.abs(line.y - label.y) < 4))
    result.certificateTimes = rect(pageNumber, rows.map(lineBox), 8)
    result.certificateTimes.what = 'the signature certificate rows "מועד החתימה" (signed at) and "מועד הקבלה" (received at)'
  }
  if (result.signature && result.sentAt && result.signature.page !== result.sentAt.page) {
    notes.push(`The signature is on page ${result.signature.page} and the printed time of sending on page ${result.sentAt.page}, so no single rectangle holds both.`)
  }
  return result
}

function round(value) {
  return Math.round(value * 10) / 10
}

// --- outputs ------------------------------------------------------------------

function writeManifest() {
  const file = join(out, 'manifest.json')
  const previous = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null
  const kept = (previous?.stills || []).filter((still) => !stills.some((s) => s.id === still.id))
  const all = [...kept, ...stills].map((still) => ({
    ...still,
    bytes: [still.file, ...(still.files || [])].filter((name, i, list) => list.indexOf(name) === i)
      .reduce((sum, name) => sum + (existsSync(join(out, name)) ? statSync(join(out, name)).size : 0), 0),
  }))
  writeFileSync(file, `${JSON.stringify({
    generatedAt: lib.jerusalemIso(),
    product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean, uncommitted: git.changes },
    stack: {
      ui: base,
      api,
      clientBuild: 'production build (client/.output, node .output/server/index.mjs)',
      account: `${values.email} (demo), workspace "${SAMPLE.workspace}", plan ${prepared.tier}`,
      frontUrl: 'https://formy.co.il (api FRONT_URL: share links show the real domain)',
      pdf: 'FORMY_PDF_ENABLED: the API renders with Browsershot/Puppeteer the HTML of a second process of the same client build whose public app URL is https://formy.co.il, so the signature certificate\'s verify link reads as on production',
    },
    capture: {
      script: SCRIPT,
      runner: RUNNER,
      command,
      browser: `Playwright Chromium ${browserVersion}, headless`,
      userAgents: lib.userAgents(),
      desktop: lib.DESKTOP,
      phone: { ...lib.PHONE, isMobile: true, hasTouch: true },
      context: 'locale he-IL, timezone Asia/Jerusalem, light, reduced motion; optional cookies declined (no consent banner); analytics hosts blocked; the floating help launcher hidden; transitions, animations, caret and scrollbars off (and, on the phone, the text area resize grip) for the moment of each still',
      externalHosts: [...external].sort(),
    },
    failures,
    stills: all.sort((a, b) => a.id.localeCompare(b.id)),
  }, null, 2)}\n`)
  log(`manifest ${file}`)
}

// Every still scaled down on one sheet, labelled with its id.
// A PNG's size, from its header.
function pngSize(file) {
  const head = readFileSync(file).subarray(16, 24)
  return { width: head.readUInt32BE(0), height: head.readUInt32BE(4) }
}

// The crop rectangles of a still's file, in that file's pixels.
function cropsInPixels(still, file) {
  const size = pngSize(join(out, file))
  if (still.viewport && still.crop?.width) {
    const scale = size.width / still.viewport.width
    return { size, rects: [{ label: 'crop', x: still.crop.x * scale, y: still.crop.y * scale, width: still.crop.width * scale, height: still.crop.height * scale }] }
  }
  const page = Number((file.match(/-page-(\d+)\.png$/) || [])[1])
  const rects = ['signature', 'sentAt', 'certificateTimes'].map((key) => still.crop?.[key] && { key, ...still.crop[key] })
    .filter((rect) => rect && rect.page === page && rect.px300)
    .map((rect) => ({ label: rect.key, ...rect.px300 }))
  return { size, rects }
}

async function contactSheet() {
  const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))
  const tiles = manifest.stills.flatMap((still) => (still.files || [still.file]).map((file, i, list) => ({ id: list.length > 1 ? `${still.id} (${i + 1}/${list.length})` : still.id, file, ...cropsInPixels(still, file) })))
  if (!tiles.length) return
  // Each tile is the still scaled down; a red frame marks a crop rectangle.
  const box = (tile) => {
    const scale = Math.min(420 / tile.size.width, 420 / tile.size.height)
    return { width: Math.round(tile.size.width * scale), height: Math.round(tile.size.height * scale), scale }
  }
  const html = `<!doctype html><html dir="ltr"><head><meta charset="utf-8"><style>
    body { margin: 0; padding: 24px; background: #e8e8ea; font: 600 15px/1.3 -apple-system, Helvetica, Arial, sans-serif; color: #111; }
    .grid { display: flex; flex-wrap: wrap; gap: 20px; align-items: flex-start; }
    figure { margin: 0; background: #fff; padding: 10px; border-radius: 6px; box-shadow: 0 1px 3px rgba(0,0,0,.18); }
    .frame { position: relative; border: 1px solid #ccc; }
    .frame img { display: block; width: 100%; height: 100%; }
    .crop { position: absolute; outline: 2px solid rgba(220, 20, 60, .9); outline-offset: 0; }
    figcaption { margin-top: 8px; font-family: ui-monospace, Menlo, monospace; font-size: 14px; }
  </style></head><body><div class="grid">${tiles.map((tile) => {
    const size = box(tile)
    const crops = tile.rects.map((rect) => `<div class="crop" title="${rect.label}" style="left:${(rect.x * size.scale).toFixed(1)}px;top:${(rect.y * size.scale).toFixed(1)}px;width:${(rect.width * size.scale).toFixed(1)}px;height:${(rect.height * size.scale).toFixed(1)}px"></div>`).join('')
    return `<figure><div class="frame" style="width:${size.width}px;height:${size.height}px"><img src="${pathToFileURL(join(out, tile.file)).href}">${crops}</div><figcaption>${tile.id}${tile.rects.length ? ' (red: crop)' : ''}</figcaption></figure>`
  }).join('')}</div></body></html>`
  const sheet = join(out, '.contact-sheet.html')
  writeFileSync(sheet, html)
  const page = await browser.newPage({ viewport: { width: 1840, height: 900 }, deviceScaleFactor: 1 })
  try {
    await page.goto(pathToFileURL(sheet).href, { waitUntil: 'load' })
    await page.screenshot({ path: join(out, 'contact-sheet.png'), fullPage: true })
  } finally {
    await page.close()
    rmSync(sheet, { force: true })
  }
  log(`contact sheet ${join(out, 'contact-sheet.png')}`)
}
