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
// --only takes scene names (create, create-more, survey, request, termination,
// termination-plain, embed, save-resume, sheets, morning, rental-round,
// freelance-round, signing, form-501, signature-maker) or still ids; a
// still's whole scene runs. Each scene builds its own form in the editor (or
// from the template, as users do), fills it as a respondent and shoots
// full-viewport PNGs: desktop 1280x800 at 2x (the two signing-round screens
// in a window 860x1000, the desktop record check in one 1280x1400), phone
// 390x844 at 3x, and a PDF's pages at 216 dpi, read as 894x1263 at 2x.
// The manifest gives each still's crop rectangle in CSS px; nothing is
// cropped or retouched here. A still with "alternateOf" in the manifest is a
// second take of that still's subject. Only 127.0.0.1 and localhost are accepted.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { prepareDemo, runSeedPhp } from '../../../how-to-videos/seed.mjs'
import { pollPdf, PDF_REQUEST_MS, storedValue } from '../../../how-to-videos/steps.mjs'
import { signatureStrokes } from '../../../how-to-videos/recorder.mjs'
import { findLabel, pdfInfo, pdfLayout, rasterizePages } from '../../../how-to-videos/pdf-view.mjs'
import * as lib from './blog-stills-lib.mjs'
import { SAMPLE } from './blog-stills-data.mjs'

const SCRIPT = 'client/scripts/seo/page-images/captures/blog-stills.mjs'
const RUNNER = 'client/scripts/seo/page-images/captures/run-blog-stills.sh'
// The address the app is served from in production (runtimeConfig.public.appUrl).
const PRODUCTION_ORIGIN = 'https://formy.co.il'
// A PDF's pages are rasterised at 216 dpi and read as a page 894 CSS px wide
// at 2x: 1.5 CSS px a point, so the PDF's 10 pt text reads at 15 px.
const PDF_DPI = 216
const PDF_SCALE = 2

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
  // D. The feature pages' own screens.
  embed: { stills: ['embed-code'], run: sceneEmbed },
  'save-resume': { stills: ['save-resume-settings'], run: sceneSaveResume },
  sheets: { stills: ['sheets-new'], run: sceneSheets },
  morning: { stills: ['morning-settings'], run: sceneMorning },
  // E. The tenant's step in the rental post's signing round.
  'rental-round': { stills: ['rental-round-step'], run: sceneRentalRound },
  // F. The service provider's step in the freelance post's signing round.
  'freelance-round': { stills: ['freelance-round-step'], run: sceneFreelanceRound },
  // G. A short form signed on a phone, and its record checked with its PDF,
  // on a phone and on a desktop.
  signing: { stills: ['signing-phone', 'verify-phone', 'verify-desktop'], run: sceneSigning },
  // H. /templates/form-501: an employer's claim filled in on a phone, the
  // response as its owner opens it, and the response's PDF.
  'form-501': { stills: ['form-501-phone', 'form-501-response-top', 'form-501-response', 'form-501-pdf'], run: sceneForm501 },
  // I. /blog/how-to-create-a-form, its later steps: the design tab, the
  // form's menu with "יצירת תבנית", and the share page on the owner's phone.
  'create-more': { stills: ['create-design', 'create-template-menu', 'create-share-phone'], run: sceneCreateMore },
  // J. /tools/signature-maker: the tool after a signature is drawn in it,
  // with the mouse on a desktop and by touch on a phone.
  'signature-maker': { stills: ['signature-maker-desktop', 'signature-maker-phone'], run: sceneSignatureMaker },
  // K. /tools/work-hours-calculator and /tools/price-quote-generator: the
  // documents the tools make, as the browser saves them to PDF.
  'tool-exports': { stills: ['work-hours-export', 'price-quote-pdf-discount', 'price-quote-pdf-exempt'], run: sceneToolExports },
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
// employer on the day the notice is given, and the response's PDF as the
// product renders it.
async function sceneTermination(ctx, { stamp = false } = {}) {
  const T = SAMPLE.termination
  const id = stamp ? 'termination-pdf' : 'termination-pdf-plain'
  const dates = noticeDates(lib.jerusalemIso().slice(0, 10), T.hearingDaysBefore)
  const targets = ['/blog/form-1514-explained']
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
      await pickDate(p, 'termination-letter-start-date', T.startDate)
      await pickDate(p, 'termination-letter-end-date', dates.end.iso)
      // "תאריך השימוע" shows once "פיטורים" and "כן, התקיים שימוע" are chosen.
      await p.locator('[id="termination-letter-hearing-date"]').first().waitFor({ state: 'visible', timeout: 15000 })
      await pickDate(p, 'termination-letter-hearing-date', dates.hearing.iso)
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
    const pages = rasterizePages(pdfFile, ctx.out, { dpi: PDF_DPI, prefix: `${id}-page` })
    const info = pdfInfo(pdfFile)
    const layout = pdfLayout(pdfFile)
    const crops = pdfCrops(layout, info)
    // The still is the page with the signature; `files` keeps every page.
    const page = crops.signature?.page || 1
    const viewport = pdfViewport(join(ctx.out, pages[page - 1]))
    const filled = `filled on ${dates.notice.label} by ${T.text['employer-name']} as its notice to ${T.text['employee-name']}, ${T.text.role}, employed from ${T.startDateLabel}: "${T.select['end-type']}", last day ${dates.end.label}, a hearing held on ${dates.hearing.label}`
    stills.push({
      id,
      file: pages[page - 1],
      files: pages,
      page,
      pdf: `${id}.pdf`,
      targetPage: targets,
      description: stamp
        ? `Page ${page} of the PDF of a response to "${form.title}" (a form created from /templates/termination-letter-template as users do, with its signature field's "חתימה וחותמת" setting "חותמת של החברה מתחת לחתימה" switched to "רשות", a Lite-plan feature), ${filled}, and signed over the company stamp made in the form; ${pages.length} page(s) at ${PDF_DPI} dpi.`
        : `Page ${page} of the PDF of a response to "${form.title}" (a form created from /templates/termination-letter-template as users do, unchanged: its signature field has no stamp), ${filled}, and signed; ${pages.length} page(s) at ${PDF_DPI} dpi.`,
      viewport,
      deviceScaleFactor: PDF_SCALE,
      device: `PDF rasterised with pdftoppm -r ${PDF_DPI}: ${PDF_SCALE} pixels a CSS px, ${PDF_DPI / 72 / PDF_SCALE} CSS px a point`,
      pdfPage: { widthPt: info.width, heightPt: info.height, pages: info.pages },
      sampleDates: dates,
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

// D. The feature pages' own screens, each on a registration form of its own
// (SAMPLE.feature). feature-masters.mjs cuts their stills into the pages'
// captures under public/img/product (README.md, "Into a feature page").

// /features/embed-forms: the share page with "הטמעת הטופס באתר" open, the code
// an owner copies into their site. The form is built as in the other scenes;
// its share page is then opened on productionSite(), where the code names
// production's address as it does for every owner.
async function sceneEmbed(ctx) {
  const F = SAMPLE.feature
  const target = '/features/embed-forms'
  const owner = await ctx.desktop()
  let form
  try {
    form = await featureForm(ctx, owner.page, 'embed')
  } finally {
    await owner.context.close()
  }
  const site = await productionSite()
  try {
    const { page, context } = await site.desktop()
    try {
      await step(page, 'embed-open', async () => {
        await page.goto(`${site.base}/forms/${form.slug}/show/share`, { waitUntil: 'domcontentloaded' })
        await page.getByRole('heading', { name: 'שיתוף הטופס' }).first().waitFor({ timeout: 60000 })
        const toggle = page.getByTestId('share-more-embed-toggle')
        await toggle.scrollIntoViewIfNeeded()
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
        const panel = page.getByTestId('share-more-embed-panel')
        await panel.waitFor({ state: 'visible', timeout: 15000 })
        await panel.getByText(`${PRODUCTION_ORIGIN}/widgets/`).first().waitFor({ timeout: 15000 })
        await lib.scrollBelowSticky(page.locator('#share-more-title'), 24)
      })
      const crop = await embedBox(page)
      await ctx.still(page, {
        id: 'embed-code',
        scene: 'embed',
        target,
        description: `The share page of the published form "${F.title}" at "עוד אפשרויות", with "הטמעת הטופס באתר" open: the start of the iframe code with the form's address on formy.co.il, the button that copies it, and the popup option.`,
        crop,
        sample: { formTitle: F.title, link: form.share_url },
        notes: [`the share page served by the same build with production's app address (${PRODUCTION_ORIGIN}), under production's host name mapped to the local stack, so no request reached production`],
      })
    } finally {
      await context.close()
    }
  } finally {
    await site.close()
  }
}

// /features/save-and-resume: the form's settings, "שליחה ותגובות", where both
// switches sit under "כפתורים וטיוטות". "שמירה והמשך אחר כך" starts at Basic.
async function sceneSaveResume(ctx) {
  const F = SAMPLE.feature
  const target = '/features/save-and-resume'
  setPlan('basic')
  const { page, context } = await ctx.desktop()
  try {
    await featureForm(ctx, page, 'save-resume', { publish: false })
    await step(page, 'save-resume-settings', async () => {
      await page.getByRole('button', { name: 'הגדרות', exact: true }).first().click()
      await page.getByRole('dialog').getByText('שליחה ותגובות', { exact: true }).first().click()
      await page.getByTestId('save-for-later-setting').waitFor({ state: 'visible', timeout: 15000 })
      await page.getByRole('dialog').getByLabel('טקסט כפתור שליחה', { exact: true }).first().fill(F.submitText)
      await lib.settingsSwitch(page, 'שמירה אוטומטית של תגובת הטופס', true)
      await expectSwitch(page.getByTestId('save-for-later-setting').getByRole('switch').first(), true)
      await lib.scrollBelowSticky(page.getByRole('dialog').getByText('כפתורים וטיוטות', { exact: true }).first(), 24)
    })
    const crop = await saveResumeBox(page)
    await ctx.still(page, {
      id: 'save-resume-settings',
      scene: 'save-resume',
      target,
      description: `The settings of the form "${F.title}" at "שליחה ותגובות": the section "כפתורים וטיוטות" with the submit button's text "${F.submitText}", and "שמירה אוטומטית של תגובת הטופס" and "שמירה והמשך אחר כך" both on, on the Basic plan; the card "יעד התגובה" below it as the form left it.`,
      crop,
      sample: { formTitle: F.title, submitText: F.submitText, plan: 'basic' },
    })
  } finally {
    await context.close()
    setPlan('lite')
  }
}

// /features/google-sheets-integration: the Google Sheets window of a form, with
// the account picked and a new spreadsheet as the destination. The account is
// a row in the local database (SAMPLE.feature.googleAccount); nothing reaches
// Google.
async function sceneSheets(ctx) {
  const F = SAMPLE.feature
  const target = '/features/google-sheets-integration'
  addGoogleAccount(F.googleAccount)
  const { page, context } = await ctx.desktop()
  try {
    const form = await featureForm(ctx, page, 'sheets')
    await step(page, 'sheets-open', async () => {
      await page.goto(`${ctx.base}/forms/${form.slug}/show/integrations?integration=google_sheets`, { waitUntil: 'domcontentloaded' })
      const dialog = page.getByRole('dialog')
      await dialog.getByText(F.googleAccount, { exact: true }).first().waitFor({ timeout: 30000 })
      await dialog.getByTestId('sheets-save-summary').waitFor({ state: 'visible', timeout: 30000 })
    })
    const crop = await integrationBox(page, { to: page.getByTestId('sheets-save-summary') })
    await ctx.still(page, {
      id: 'sheets-new',
      scene: 'sheets',
      target,
      description: `The Google Sheets window of the form "${F.title}": the connected account ${F.googleAccount} (a local database row), "יצירת קובץ Google Sheets חדש" chosen, and the summary of the file it creates.`,
      crop,
      sample: { formTitle: F.title, account: F.googleAccount },
      notes: ['the Google account is a row written into the local database; no Google account was connected and no request reached Google'],
    })
  } finally {
    await context.close()
  }
}

// /features/morning-integration: Formy's own window for Morning on a form, on
// the Basic plan, with no Morning account connected: from the window's title,
// the document type and the client's details taken from the form's fields
// (the connection, above them, scrolled out of the window).
async function sceneMorning(ctx) {
  const F = SAMPLE.feature
  const target = '/features/morning-integration'
  setPlan('basic')
  const { page, context } = await ctx.desktop()
  try {
    const form = await featureForm(ctx, page, 'morning')
    await step(page, 'morning-open', async () => {
      await page.goto(`${ctx.base}/forms/${form.slug}/show/integrations?integration=morning`, { waitUntil: 'domcontentloaded' })
      await page.getByRole('dialog').getByText('סוג המסמך והגדרות מס', { exact: true }).first().waitFor({ timeout: 30000 })
    })
    await step(page, 'morning-document', async () => {
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('button', { name: /^סוג מסמך/ }).first().click()
      await page.getByRole('option', { name: F.morning.documentType, exact: true }).first().click()
      await lib.sleep(300)
      await mapMorningField(page, 'אימייל הלקוח', F.fields.email)
      await mapMorningField(page, 'שם הלקוח', F.fields.name)
      await lib.scrollBelowSticky(dialog.getByText('סוג המסמך והגדרות מס', { exact: true }).first(), 24)
    })
    // Close below the client's name: the next value starts 16px under it.
    const crop = await integrationBox(page, { to: morningBlock(page, 'שם הלקוח'), pad: 8 })
    await ctx.still(page, {
      id: 'morning-settings',
      scene: 'morning',
      target,
      description: `Formy's window for Morning on the form "${F.title}" (Basic plan, no Morning account connected): "סוג המסמך והגדרות מס" with "${F.morning.documentType}" and the VAT and language as the window sets them, and "פרטי הלקוח" with the client's email and name taken from the form's fields "${F.fields.email}" and "${F.fields.name}".`,
      crop,
      sample: { formTitle: F.title, plan: 'basic', documentType: F.morning.documentType, clientEmail: F.fields.email, clientName: F.fields.name },
      notes: ['no Morning account is connected: the window is Formy\'s own settings, before any document is issued'],
    })
  } finally {
    await context.close()
    setPlan('lite')
  }
}

// E. /blog/rental-agreement-guide: the signing round of a form created from
// /templates/rental-agreement-form-template, set up as the post's list says.
// In the editor: the landlord's signature made required, the tenant's
// signature field removed, and a required email field for the tenant after
// the tenant's phone. In the settings: the round on, one step for the tenant
// that asks for a signature from the address in that field, saved. The
// settings are shot in a window 860 px wide, where the round's column is
// narrower than a capture may be (CAPTURE_CROP in families/blog-figures.mjs);
// at 1280 it is about 700 px wide. (The scenes run before the module's later
// constants exist, so the window's size is set here.)
async function sceneRentalRound(ctx) {
  const R = SAMPLE.rental
  const id = 'rental-round-step'
  const target = '/blog/rental-agreement-guide'
  const roundWindow = { width: 860, height: 1000 }
  const { page, context } = await ctx.desktop()
  try {
    const { slug } = await step(page, 'rental-round-create', async () => {
      await page.goto(`${ctx.base}/forms/create?template=${R.template}`, { waitUntil: 'domcontentloaded' })
      await page.getByTestId('create-method-predefined').click({ timeout: 60000 })
      return lib.publishNewForm(page, ctx.api)
    })
    const form = await step(page, 'rental-round-fields', async () => {
      await page.goto(`${ctx.base}/forms/${slug}/edit`, { waitUntil: 'domcontentloaded' })
      await page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
      await lib.settle(page)
      await lib.selectFieldInEditor(page, R.landlordSignature)
      await lib.setFieldState(page, 'חובה')
      await editorFieldAction(page, R.tenantSignature, 'מחיקת שדה')
      await page.getByTestId(`open-form-field-${R.tenantSignature}`).waitFor({ state: 'detached', timeout: 15000 })
      await editorFieldAction(page, R.after, 'הוספת שדה חדש')
      await lib.addField(page, 'אימייל', R.email)
      await lib.setFieldState(page, 'חובה')
      return lib.saveForm(page, ctx.api)
    })
    rentalFormCheck(form, R)
    await step(page, 'rental-round-settings', async () => {
      // Saving took the form to its share page; the settings open from the editor.
      await page.setViewportSize(roundWindow)
      await page.goto(`${ctx.base}/forms/${slug}/edit`, { waitUntil: 'domcontentloaded' })
      await page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
      await lib.settle(page)
      await page.getByRole('button', { name: 'הגדרות', exact: true }).first().click()
      const dialog = page.getByRole('dialog')
      await dialog.getByText('שליחה ותגובות', { exact: true }).first().click()
      await lib.settingsSwitch(page, 'הפעלת סבב חתימות', true)
      await dialog.getByRole('button', { name: 'הוספת שלב', exact: true }).click()
      await dialog.getByLabel('שם השלב', { exact: true }).fill(R.step)
      await dialog.getByLabel('מה נדרש מהם', { exact: true }).click()
      await page.getByRole('option', { name: 'חתימה', exact: true }).click()
      await dialog.getByRole('radio', { name: 'לפי תשובה בטופס', exact: true }).click()
      await dialog.getByLabel('שדה המייל').click()
      await page.getByRole('option', { name: R.email, exact: true }).click()
      await lib.sleep(300)
      const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/open\/forms\/\d+\/signing-steps$/.test(new URL(r.url()).pathname), { timeout: 60000 })
      await dialog.getByRole('button', { name: 'שמירת הסבב', exact: true }).click()
      const response = await saved
      if (!response.ok()) throw new Error(`saving the round failed: HTTP ${response.status()} ${(await response.text()).slice(0, 300)}`)
      const steps = (await response.json().catch(() => null))?.steps
      const only = Array.isArray(steps) && steps.length === 1 ? steps[0] : null
      if (!only || only.label !== R.step || only.action !== 'sign' || only.assignment_mode !== 'from_field') {
        throw new Error(`the round was saved as ${JSON.stringify(steps).slice(0, 400)}`)
      }
      await dialog.getByText('הסבב נשמר', { exact: true }).waitFor({ state: 'visible', timeout: 15000 })
      await lib.scrollBelowSticky(dialog.getByText('סדר הסבב', { exact: true }).first().locator('xpath=..'), 40)
    })
    const crop = await roundStepBox(page)
    const shot = await lib.shoot(page, { dir: ctx.out, id })
    const { width, height } = roundWindow
    const scale = lib.DESKTOP.deviceScaleFactor
    stills.push({
      id,
      file: shot.file,
      targetPage: target,
      description: `The settings of "${form.title}", a form created from /templates/${R.template} as users do, at "שליחה ותגובות" in a window ${width}x${height}. In the editor first: "${R.landlordSignature}" made required, the tenant's signature field removed and a required email field "${R.email}" added after the tenant's phone. Then the signing round turned on with one step, "${R.step}": "מה נדרש מהם" "חתימה", "מי הנמען" "לפי תשובה בטופס" and "שדה המייל" "${R.email}", saved ("הסבב נשמר"). The crop takes "סדר הסבב" and the step down to the email field's help.`,
      viewport: { width, height },
      deviceScaleFactor: scale,
      device: `desktop, in a window ${width} px wide`,
      pixels: { width: width * scale, height: height * scale },
      crop,
      capturedAt: lib.jerusalemIso(),
      productUrl: shot.url,
      product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
      scene: 'rental-round',
      script: SCRIPT,
      command,
      sampleData: R,
      alternateOf: null,
      notes: shot.busyAtShot.length ? [`still busy at the shot after waiting: ${shot.busyAtShot.join(', ')}`] : [],
    })
    log(`  still ${id} (${shot.file})`)
  } finally {
    await context.close()
  }
}

// A button in the toolbar of a field in the editor's preview, which shows
// while the pointer is over the field ("הוספת שדה חדש", "מחיקת שדה").
async function editorFieldAction(page, fieldId, label) {
  const block = page.getByTestId(`open-form-field-${fieldId}`)
  await block.scrollIntoViewIfNeeded()
  await block.hover()
  await lib.sleep(300)
  const button = block.getByRole('button', { name: label, exact: true })
  // The toolbar also shows while focus is inside the field.
  await button.click({ timeout: 10000 }).catch(async () => {
    await button.focus()
    await page.keyboard.press('Enter')
  })
  await lib.sleep(600)
}

// The saved form is the one the post describes, or the scene stops.
function rentalFormCheck(form, R) {
  const fields = form?.properties || []
  const emails = fields.filter((field) => field.type === 'email')
  const landlord = fields.find((field) => field.name === R.landlordSignature)
  const after = fields.findIndex((field) => field.id === R.after)
  const problems = [
    !(emails.length === 1 && emails[0].name === R.email && emails[0].required === true) && `the email fields are ${JSON.stringify(emails.map((field) => [field.name, field.required]))}, not one required "${R.email}"`,
    !(landlord?.type === 'signature' && landlord.required === true) && `"${R.landlordSignature}" is not a required signature`,
    fields.some((field) => field.id === R.tenantSignature) && `the field ${R.tenantSignature} is still there`,
    !(after >= 0 && fields[after + 1]?.name === R.email) && `"${R.email}" is not right after ${R.after}`,
  ].filter(Boolean)
  if (problems.length) throw new Error(`the rental form is not as the post sets it up: ${problems.join('; ')}`)
}

// "סדר הסבב" and the step's card below it, across the card, cut halfway
// between the email field's help and the switch that follows it, and halfway
// between the box above "סדר הסבב" (how the round ends) and it. Throws when
// the crop would be wider or taller than a capture may be, or leave the part
// of the settings window that is on screen.
async function roundStepBox(page) {
  const dialog = page.getByRole('dialog')
  const card = dialog.getByTestId('signing-step-optional')
    .locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " rounded-xl ") and contains(concat(" ", normalize-space(@class), " "), " p-4 ")][1]')
  const chain = dialog.getByText('סדר הסבב', { exact: true }).first().locator('xpath=..')
  const order = await lib.boxOf(chain)
  const above = await chain.evaluate((node) => {
    for (let el = node.previousElementSibling; el; el = el.previousElementSibling) {
      const rect = el.getBoundingClientRect()
      if (rect.height > 0) return rect.bottom
    }
    return null
  })
  const box = await lib.boxOf(card)
  const help = await lib.boxOf(dialog.getByText('הנמען ייקבע לפי מה שמשיב הטופס יזין בשדה הזה.', { exact: true }).first())
  const next = await lib.boxOf(dialog.getByTestId('signing-step-optional'))
  const view = await lib.boxOf(dialog.locator('div.overflow-y-auto').first())
  if (!order || !box || !help || !next || !view) throw new Error('the round\'s order, step, field help or settings column is not on screen')
  const pad = 16
  const x0 = Math.floor(Math.min(order.x, box.x) - pad)
  const x1 = Math.ceil(Math.max(order.x + order.width, box.x + box.width) + pad)
  const y0 = Math.floor(above !== null && above > order.y - pad && above <= order.y ? (above + order.y) / 2 : order.y - pad)
  const y1 = Math.ceil((help.y + help.height + next.y) / 2)
  const crop = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  if (crop.width > 560 || crop.height > 900) throw new Error(`the crop ${JSON.stringify(crop)} is larger than a capture may be (560x900)`)
  if (y0 < view.y || y1 > view.y + view.height || x0 < view.x || x1 > view.x + view.width) {
    throw new Error(`the crop ${JSON.stringify(crop)} leaves the settings column on screen ${JSON.stringify(view)}`)
  }
  return crop
}

// F. /blog/freelancer-vs-employee-contract: the service provider's step in
// the signing round of a form created from the freelance service agreement
// template and left as the template makes it. The client fills the form in
// and signs it in the form's own signature field; the round then sends the
// form to the service provider to sign, at the address the client types into
// the provider's email field. Shot in a window 860 px wide, as the rental
// round is (sceneRentalRound).
async function sceneFreelanceRound(ctx) {
  const R = SAMPLE.freelance
  const id = 'freelance-round-step'
  const target = '/blog/freelancer-vs-employee-contract'
  const roundWindow = { width: 860, height: 1000 }
  const { page, context } = await ctx.desktop()
  try {
    const form = await step(page, 'freelance-round-create', async () => {
      await page.goto(`${ctx.base}/forms/create?template=${R.template}`, { waitUntil: 'domcontentloaded' })
      await page.getByTestId('create-method-predefined').click({ timeout: 60000 })
      return lib.publishNewForm(page, ctx.api)
    })
    freelanceFormCheck(form, R)
    await step(page, 'freelance-round-settings', () => addRoundStep(page, ctx, { slug: form.slug, size: roundWindow, label: R.step, email: R.email }))
    const crop = await roundStepBox(page)
    const shot = await lib.shoot(page, { dir: ctx.out, id })
    const { width, height } = roundWindow
    const scale = lib.DESKTOP.deviceScaleFactor
    stills.push({
      id,
      file: shot.file,
      targetPage: target,
      description: `The settings of "${form.title}", a form created from /templates/${R.template} as users do and left as the template makes it (its own signature field, "${R.clientSignature}", is the client's), at "שליחה ותגובות" in a window ${width}x${height}: the signing round turned on with one step, "${R.step}": "מה נדרש מהם" "חתימה", "מי הנמען" "לפי תשובה בטופס" and "שדה המייל" "${R.email}", saved ("הסבב נשמר"). The crop takes "סדר הסבב" and the step down to the email field's help.`,
      viewport: { width, height },
      deviceScaleFactor: scale,
      device: `desktop, in a window ${width} px wide`,
      pixels: { width: width * scale, height: height * scale },
      crop,
      capturedAt: lib.jerusalemIso(),
      productUrl: shot.url,
      product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
      scene: 'freelance-round',
      script: SCRIPT,
      command,
      sampleData: R,
      alternateOf: null,
      notes: shot.busyAtShot.length ? [`still busy at the shot after waiting: ${shot.busyAtShot.join(', ')}`] : [],
    })
    log(`  still ${id} (${shot.file})`)
  } finally {
    await context.close()
  }
}

// The form made from the freelance template is the one the post describes: a
// required email field for the service provider, which the round reads, and
// the client's signature field. Otherwise the scene stops.
function freelanceFormCheck(form, R) {
  const fields = form?.properties || []
  const provider = fields.filter((field) => field.type === 'email' && field.name === R.email)
  const client = fields.find((field) => field.name === R.clientSignature)
  const problems = [
    !(provider.length === 1 && provider[0].required === true) && `the form has no one required email field "${R.email}"`,
    client?.type !== 'signature' && `"${R.clientSignature}" is not a signature field`,
  ].filter(Boolean)
  if (problems.length) throw new Error(`the freelance form is not as the template makes it: ${problems.join('; ')}`)
}

// The round's settings of a saved form, opened from the editor in a window
// of `size`: the round turned on with one step, `label`, that asks for a
// signature from the address typed into the email field `email`, then saved.
// Ends with "סדר הסבב" scrolled to the top of the settings column. Throws
// when the round is saved as anything else.
async function addRoundStep(page, ctx, { slug, size, label, email }) {
  await page.setViewportSize(size)
  await page.goto(`${ctx.base}/forms/${slug}/edit`, { waitUntil: 'domcontentloaded' })
  await page.getByTestId('save-form-button').waitFor({ state: 'visible', timeout: 30000 })
  await lib.settle(page)
  await page.getByRole('button', { name: 'הגדרות', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('שליחה ותגובות', { exact: true }).first().click()
  await lib.settingsSwitch(page, 'הפעלת סבב חתימות', true)
  await dialog.getByRole('button', { name: 'הוספת שלב', exact: true }).click()
  await dialog.getByLabel('שם השלב', { exact: true }).fill(label)
  await dialog.getByLabel('מה נדרש מהם', { exact: true }).click()
  await page.getByRole('option', { name: 'חתימה', exact: true }).click()
  await dialog.getByRole('radio', { name: 'לפי תשובה בטופס', exact: true }).click()
  await dialog.getByLabel('שדה המייל').click()
  await page.getByRole('option', { name: email, exact: true }).click()
  await lib.sleep(300)
  const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && /\/open\/forms\/\d+\/signing-steps$/.test(new URL(r.url()).pathname), { timeout: 60000 })
  await dialog.getByRole('button', { name: 'שמירת הסבב', exact: true }).click()
  const response = await saved
  if (!response.ok()) throw new Error(`saving the round failed: HTTP ${response.status()} ${(await response.text()).slice(0, 300)}`)
  const steps = (await response.json().catch(() => null))?.steps
  const only = Array.isArray(steps) && steps.length === 1 ? steps[0] : null
  if (!only || only.label !== label || only.action !== 'sign' || only.assignment_mode !== 'from_field') {
    throw new Error(`the round was saved as ${JSON.stringify(steps).slice(0, 400)}`)
  }
  await dialog.getByText('הסבב נשמר', { exact: true }).waitFor({ state: 'visible', timeout: 15000 })
  await lib.scrollBelowSticky(dialog.getByText('סדר הסבב', { exact: true }).first().locator('xpath=..'), 40)
}

// G. /blog/free-digital-signature and
// /blog/digital-signature-information-security: a short form to sign, built
// from a blank form as the free post's steps say: a text that says what is
// signed, a name and a required signature field below them. On a phone, a
// respondent fills it in and signs it (signing-phone, before sending), and
// sends it. The owner downloads the response's PDF from the response's
// window, which also links to /verify with the response's reference. A phone
// opens that link, chooses the downloaded PDF and checks again (verify-phone),
// and so does a desktop, whose window shows the whole result
// (verify-desktop, the record check of /features/digital-signature).
async function sceneSigning(ctx) {
  const S = SAMPLE.signing
  const owner = await ctx.desktop()
  let form
  try {
    const p = owner.page
    await step(p, 'signing-open', () => lib.openBlankEditor(p, ctx.base))
    await step(p, 'signing-title', () => lib.setFormTitle(p, S.title))
    await step(p, 'signing-intro', () => addTextBlock(p, S.intro))
    await step(p, 'signing-name', async () => {
      await lib.addField(p, 'הזנת טקסט', S.fields.name)
      await lib.setFieldState(p, 'חובה')
    })
    await step(p, 'signing-signature', async () => {
      await lib.addField(p, 'חתימה', S.fields.signature)
      await lib.setFieldState(p, 'חובה')
      await lib.waitSaved(p)
    })
    form = await step(p, 'signing-publish', () => lib.publishNewForm(p, ctx.api))
  } finally {
    await owner.context.close()
  }
  const ids = fieldIds(form, S.fields)
  const signature = form.properties.find((field) => field.id === ids.signature)
  const name = form.properties.find((field) => field.id === ids.name)
  if (signature?.type !== 'signature' || signature.required !== true || name?.required !== true) {
    throw new Error(`the signing form's fields are ${JSON.stringify(form.properties.map((field) => [field.name, field.type, field.required]))}`)
  }

  const signer = await ctx.phone()
  try {
    const p = signer.page
    await step(p, 'signing-phone-open', () => lib.openPublicForm(p, ctx.base, form.slug))
    await step(p, 'signing-phone-fill', async () => {
      await textbox(p, S.fields.name).fill(S.signer)
      await signPad(p, ids.signature, S.signer)
    })
    const crop = await step(p, 'signing-phone-frame', () => signingFormBox(p, S, ids))
    await ctx.still(p, {
      id: 'signing-phone',
      scene: 'signing',
      target: '/blog/free-digital-signature',
      phone: true,
      description: `The sample form "${S.title}" on a phone, as a respondent opens its link, built from a blank form in the editor: a "טקסט" block "${S.intro.heading}" that says what is signed, then a required "${S.fields.name}" and a required signature field "${S.fields.signature}". Filled in as ${S.signer}, the signature consent accepted and the pad signed, before sending. The public form's title is for screen readers only, so the text block opens the form with it, as authors write it. The crop is the form's card, from that text to the send button.`,
      crop,
      sample: { workspace: SAMPLE.workspace, ...S },
    })
    await step(p, 'signing-phone-send', () => submitPublicForm(p, form))
  } finally {
    await signer.context.close()
  }

  const view = await ctx.desktop()
  const pdfFile = join(ctx.out, 'signing.pdf')
  let verifyLink
  try {
    const p = view.page
    verifyLink = await step(p, 'signing-export', () => downloadSignedPdf(p, ctx, form.slug, pdfFile))
  } finally {
    await view.context.close()
  }

  const checker = await ctx.phone()
  try {
    const p = checker.page
    await step(p, 'verify-open', () => verifyWithPdf(p, ctx, verifyLink, pdfFile))
    const crop = await step(p, 'verify-frame', () => verifyResultBox(p))
    await ctx.still(p, {
      id: 'verify-phone',
      scene: 'signing',
      target: '/blog/digital-signature-information-security',
      phone: true,
      description: `/verify on a phone, for the response to "${S.title}" signed in signing-phone: opened from the response's link to /verify in the owner's window of the response (${verifyLink.replace(/ref=.*/, 'ref=<the response\'s reference>')}), the PDF the owner downloaded from that window chosen in "קובץ PDF להשוואה (לא חובה)" and checked with "אימות". The crop runs from the verdict, "גיבובי התוכן ויומן הפעולות תואמים", to "התאמת הקובץ שנבחר לארכיון": "אומת".`,
      crop,
      sample: { workspace: SAMPLE.workspace, ...S },
    })
  } finally {
    await checker.context.close()
  }

  // The same check on a desktop, in a window tall enough for the whole
  // result (verify-desktop): the record check that
  // /features/digital-signature, /help/check-signed-document and the guides
  // show, from the verdict down to the note below the rows.
  const checkWindow = { width: 1280, height: 1400 }
  const visitor = await ctx.desktop({ signedIn: false })
  try {
    const p = visitor.page
    await p.setViewportSize(checkWindow)
    await step(p, 'verify-desktop-open', () => verifyWithPdf(p, ctx, verifyLink, pdfFile))
    const crop = await step(p, 'verify-desktop-frame', () => verifyWholeResultBox(p, checkWindow))
    await windowStill(p, checkWindow, {
      id: 'verify-desktop',
      scene: 'signing',
      target: '/features/digital-signature',
      description: `/verify on a desktop, in a window ${checkWindow.width}x${checkWindow.height}, nobody signed in, for the same response to "${S.title}": opened from the link in the owner's window of the response, the same downloaded PDF chosen in "קובץ PDF להשוואה (לא חובה)" and checked with "אימות". The crop is the whole result: the verdict, "גיבובי התוכן ויומן הפעולות תואמים", every row below it, "התאמת הקובץ שנבחר לארכיון": "אומת" among them, and the note under the rows.`,
      crop,
      sample: { workspace: SAMPLE.workspace, ...S },
    })
  } finally {
    await visitor.context.close()
  }
}

// /verify opened from the response's link, the PDF downloaded from the
// response's window chosen and checked with "אימות". Throws unless the
// record and the file both check out.
async function verifyWithPdf(page, ctx, link, pdfFile) {
  await page.goto(`${ctx.base}${link}`, { waitUntil: 'domcontentloaded' })
  await page.getByText('גיבובי התוכן ויומן הפעולות תואמים', { exact: true }).first().waitFor({ state: 'visible', timeout: 60000 })
  await page.locator('#verification-pdf').setInputFiles(pdfFile)
  await page.getByText('הקובץ מוכן. לחצו על אימות כדי להשוות אותו לעותק שבארכיון.', { exact: true }).first().waitFor({ state: 'visible', timeout: 30000 })
  await page.getByRole('button', { name: 'אימות', exact: true }).click()
  const match = verifyRow(page, 'התאמת הקובץ שנבחר לארכיון')
  await match.waitFor({ state: 'visible', timeout: 60000 })
  const value = (await match.locator('dd').innerText()).trim()
  if (value !== 'אומת') throw new Error(`the downloaded PDF was not matched to the archive: "${value}"`)
  await page.getByText('גיבובי התוכן ויומן הפעולות תואמים', { exact: true }).first().waitFor({ state: 'visible', timeout: 15000 })
}

// A desktop still shot in a window of its own `size` (at the desktop's 2x),
// recorded as ctx.still records one, for a subject taller than the desktop
// window.
async function windowStill(page, size, { id, scene, target, description, crop, sample = {}, notes = [] }) {
  if (wanted.length && !wanted.includes(id) && !wanted.includes(scene)) return null
  const shot = await lib.shoot(page, { dir: out, id })
  const scale = lib.DESKTOP.deviceScaleFactor
  const record = {
    id,
    file: shot.file,
    targetPage: target,
    description,
    viewport: { width: size.width, height: size.height },
    deviceScaleFactor: scale,
    device: `desktop, in a window ${size.width}x${size.height}`,
    pixels: { width: size.width * scale, height: size.height * scale },
    crop,
    capturedAt: lib.jerusalemIso(),
    productUrl: shot.url,
    product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
    scene,
    script: SCRIPT,
    command,
    sampleData: sample,
    alternateOf: null,
    notes: [...notes, ...(shot.busyAtShot.length ? [`still busy at the shot after waiting: ${shot.busyAtShot.join(', ')}`] : [])],
  }
  stills.push(record)
  log(`  still ${id} (${shot.file})`)
  return record
}

// The form's card on a phone (the public form's title is for screen readers
// only, so the text block opens the form): from the text of what is signed
// down to the send button, with the card a little below the top of the
// screen. Throws when the card does not fit on the screen or leaves out a
// part of the form.
async function signingFormBox(page, S, ids) {
  const card = page.locator(`[data-field-id="${ids.name}"]`).first()
    .locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " shadow-lg ")][1]')
  // Instant: the page may scroll smoothly, which would leave the card where
  // a smooth scroll has got to.
  await card.evaluate((node) => {
    window.scrollTo({ top: Math.max(0, node.getBoundingClientRect().top + window.scrollY - 24), behavior: 'instant' })
  })
  await lib.sleep(400)
  const box = await lib.boxOf(card)
  const parts = [
    await lib.boxOf(card.getByText(S.intro.heading, { exact: true }).first()),
    await lib.boxOf(card.getByText(S.intro.body, { exact: true }).first()),
    await lib.boxOf(card.locator(`[data-field-id="${ids.signature}"]`).first()),
    await lib.boxOf(card.getByRole('button', { name: 'שליחה', exact: true }).last()),
  ]
  if (!box || parts.some((part) => !part)) throw new Error(`the form's card or a part of it is not on screen: ${JSON.stringify({ box, parts })}`)
  if (parts.some((part) => part.y < box.y || part.y + part.height > box.y + box.height)) throw new Error(`a part of the form is outside its card: ${JSON.stringify({ box, parts })}`)
  const pad = 16
  if (box.y - pad < 0 || box.y + box.height + pad > lib.PHONE.height) throw new Error(`the form's card (${Math.round(box.y)} to ${Math.round(box.y + box.height)}) does not fit a phone's screen`)
  return lib.cropAround([box], lib.PHONE, { pad })
}

// The response's PDF, downloaded from the response's window in the
// responses list ("ייצוא", PDF) to `file`. Returns the window's link to
// /verify for the response, a path with the response's reference.
async function downloadSignedPdf(page, ctx, slug, file) {
  await openSubmissions(page, ctx.base, slug)
  await page.getByTestId('submission-overview-row').first().getByTestId('submission-view-button').click()
    .catch(() => page.getByTestId('submission-view-button').first().click())
  const detail = page.getByTestId('submission-detail-dialog')
  await detail.waitFor({ state: 'visible', timeout: 30000 })
  const href = await detail.getByTestId('submission-verify-signature').getAttribute('href', { timeout: 15000 })
  if (!/^\/verify\?ref=[0-9a-f-]{36}$/i.test(String(href))) throw new Error(`the response's window links to "${href}", not to /verify with the response's reference`)
  await detail.getByTestId('submission-export-trigger').click()
  const modal = page.getByTestId('submission-export-modal')
  const radio = modal.getByRole('radio', { name: /PDF/ }).first()
  if (!(await radio.isChecked({ timeout: 5000 }).catch(() => false))) await radio.click()
  const response = page.waitForResponse((r) => r.request().method() === 'GET' && /\/submissions\/\d+\/pdf/.test(r.url().split('?')[0]), { timeout: PDF_REQUEST_MS })
  await modal.getByTestId('submission-export-submit').click()
  const link = await (await response).json()
  if (!link?.url) throw new Error('the PDF export answered without a link')
  const { body } = await pollPdf(page, link.url)
  writeFileSync(file, body)
  return href
}

// A row of /verify's results, by its label.
function verifyRow(page, label) {
  return page.locator('section[role="status"] dl > div').filter({ has: page.locator('dt').getByText(label, { exact: true }) }).first()
}

// /verify's result from its verdict down to the row that compares the chosen
// PDF with the archive, a little below the top of a phone's screen (below
// the site's header, should it stay on screen). The bottom edge falls inside
// the next row's top padding, above its label.
async function verifyResultBox(page) {
  const verdict = page.locator('section[role="status"] > div').first()
  const match = verifyRow(page, 'התאמת הקובץ שנבחר לארכיון')
  await verdict.evaluate((node) => {
    window.scrollTo({ top: Math.max(0, node.getBoundingClientRect().top + window.scrollY - 120), behavior: 'instant' })
  })
  await lib.sleep(400)
  const top = await lib.boxOf(verdict)
  const bottom = await lib.boxOf(match)
  if (!top || !bottom) throw new Error('the verdict or the row that compares the PDF is not on screen')
  const x0 = Math.max(0, Math.floor(top.x - 16))
  const x1 = Math.min(lib.PHONE.width, Math.ceil(top.x + top.width + 16))
  const y0 = Math.floor(top.y - 16)
  const y1 = Math.ceil(bottom.y + bottom.height + 8)
  if (y0 < 0 || y1 > lib.PHONE.height) throw new Error(`the result from the verdict to the PDF match (${y0} to ${y1}) does not fit a phone's screen`)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

// /verify's whole result on a desktop, in a window of `size`: the verdict,
// every row and the note below them, a little below the top of the window
// (below the site's header, should it stay on screen). Throws when the result
// does not fit the window.
async function verifyWholeResultBox(page, size) {
  const result = page.locator('section[role="status"]').first()
  await result.evaluate((node) => {
    window.scrollTo({ top: Math.max(0, node.getBoundingClientRect().top + window.scrollY - 120), behavior: 'instant' })
  })
  await lib.sleep(400)
  const box = await lib.boxOf(result)
  if (!box) throw new Error('the result is not on screen')
  const pad = 16
  if (box.y - pad < 0 || box.y + box.height + pad > size.height) throw new Error(`the result (${Math.round(box.y)} to ${Math.round(box.y + box.height)}) does not fit a window ${size.height} px high`)
  return lib.cropAround([box], size, { pad })
}

// H. /templates/form-501: a form created from the template as users do. The
// bakery fills in its claim for its baker's reserve duty pay on a phone and
// attaches two sample PDFs (form-501-phone, before sending), then sends it.
// The owner opens the response's window (form-501-response-top), scrolls to
// the service, the wages and the files (form-501-response) and exports the
// response's PDF from the same window (form-501-pdf).
async function sceneForm501(ctx) {
  const M = SAMPLE.form501
  const target = '/templates/form-501'
  const owner = await ctx.desktop()
  let form
  let attachments
  try {
    const p = owner.page
    form = await step(p, 'form-501-create', async () => {
      await p.goto(`${ctx.base}/forms/create?template=${M.template}`, { waitUntil: 'domcontentloaded' })
      await p.getByTestId('create-method-predefined').click({ timeout: 60000 })
      return lib.publishNewForm(p, ctx.api)
    })
    form501FormCheck(form, M)
    attachments = await step(p, 'form-501-attachments', () => form501Attachments(p, ctx.out, M))
  } finally {
    await owner.context.close()
  }

  const employer = await ctx.phone()
  try {
    const p = employer.page
    await step(p, 'form-501-phone-open', () => lib.openPublicForm(p, ctx.base, form.slug))
    await step(p, 'form-501-phone-fill', async () => {
      for (const [key, value] of Object.entries(M.text)) await p.locator(`[name="form-501-${key}"]`).first().fill(value)
      for (const [key, value] of Object.entries(M.select)) await lib.choose(p, `form-501-${key}`, value)
      await pickDate(p, 'form-501-service-start', M.serviceStart)
      await pickDate(p, 'form-501-service-end', M.serviceEnd)
      await pickToday(p, 'form-501-fill-date')
    })
    await step(p, 'form-501-phone-attach', () => form501Attach(p, attachments, M))
    const crop = await step(p, 'form-501-phone-frame', () => form501PhoneBox(p))
    await ctx.still(p, {
      id: 'form-501-phone',
      scene: 'form-501',
      target,
      phone: true,
      description: `"${form.title}", a form created from /templates/${M.template} as users do, on a phone as the employer opens its link: filled in for ${M.text['employer-name']}'s claim for ${M.text['employee-name']} (${M.text['employee-role']}), reserve duty from ${M.serviceStart} to ${M.serviceEnd} (${M.text['service-days']} days, "${M.select['army-confirmation']}"), "פירוט שכר חודשי" with the same gross pay for each of the six months before it, and the two sample PDFs attached in "צירוף מסמכים" (${M.attachments.map((a) => a.file).join(', ')}), before sending. The wage field does not grow with its text, so it shows its first four lines, the fourth at its edge, scrolled back to the top. The crop runs from "נתוני שכר" to the end of "צירוף מסמכים".`,
      crop,
      sample: M,
      notes: ['"פירוט שכר חודשי" holds six lines; the field shows four, the fourth at its edge, and scrolls, as on any phone. The response and its PDF show all six.'],
    })
    await step(p, 'form-501-phone-send', () => submitPublicForm(p, form))
  } finally {
    await employer.context.close()
  }

  const view = await ctx.desktop()
  try {
    const p = view.page
    const detail = p.getByTestId('submission-detail-dialog')
    await step(p, 'form-501-response-open', async () => {
      await openSubmissions(p, ctx.base, form.slug)
      await p.getByTestId('submission-overview-row').first().getByTestId('submission-view-button').click()
        .catch(() => p.getByTestId('submission-view-button').first().click())
      await detail.waitFor({ state: 'visible', timeout: 30000 })
      await detail.getByTestId('submission-answers').waitFor({ state: 'visible', timeout: 30000 })
      await lib.settle(p)
    })
    const dialog = await lib.boxOf(detail)
    await ctx.still(p, {
      id: 'form-501-response-top',
      scene: 'form-501',
      target,
      description: `The owner's window of the response to "${form.title}" sent in form-501-phone, opened from the form's responses ("צפייה"), at its top: the time it was sent, the response's number, "ייצוא" and the first answers. The crop is the window.`,
      crop: dialog && lib.cropAround([dialog], lib.DESKTOP, { pad: 0 }),
      sample: M,
      alternateOf: 'form-501-response',
    })
    const crop = await step(p, 'form-501-response-frame', () => form501ResponseBox(p))
    await ctx.still(p, {
      id: 'form-501-response',
      scene: 'form-501',
      target,
      description: `The same window scrolled to the claim's answers from "תאריך תחילת השירות" to "צירוף מסמכים": the service period, "${M.select['army-confirmation']}", the six months' wages in "פירוט שכר חודשי" as the employer typed them, and the two attached files by name. The crop runs from the right edge of the answers, 560 px wide at most.`,
      crop,
      sample: M,
    })

    const pdfFile = join(ctx.out, 'form-501.pdf')
    await step(p, 'form-501-export', async () => {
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
    const pages = rasterizePages(pdfFile, ctx.out, { dpi: PDF_DPI, prefix: 'form-501-page' })
    const info = pdfInfo(pdfFile)
    const crops = form501PdfCrops(pdfLayout(pdfFile), info)
    // The still is the page with the wages; `files` keeps every page.
    const page = crops.wages?.page || 1
    stills.push({
      id: 'form-501-pdf',
      file: pages[page - 1],
      files: pages,
      page,
      pdf: 'form-501.pdf',
      targetPage: target,
      description: `Page ${page} of the PDF of the response to "${form.title}" sent in form-501-phone, exported from the owner's window of the response ("ייצוא", PDF): the claim as the employer filled it in, with the six months' wages in "פירוט שכר חודשי" and the names of the two files in "צירוף מסמכים"; ${pages.length} page(s) at ${PDF_DPI} dpi.`,
      viewport: pdfViewport(join(ctx.out, pages[page - 1])),
      deviceScaleFactor: PDF_SCALE,
      device: `PDF rasterised with pdftoppm -r ${PDF_DPI}: ${PDF_SCALE} pixels a CSS px, ${PDF_DPI / 72 / PDF_SCALE} CSS px a point`,
      pdfPage: { widthPt: info.width, heightPt: info.height, pages: info.pages },
      crop: crops,
      capturedAt: lib.jerusalemIso(),
      product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
      scene: 'form-501',
      script: SCRIPT,
      command,
      sampleData: M,
      alternateOf: null,
      notes: crops.notes,
    })
    log(`  still form-501-pdf (${pages.join(', ')})`)
  } finally {
    await view.context.close()
  }
}

// The form made from the template is the one the page describes: the fields
// the scene fills, a multi-line "פירוט שכר חודשי", a "צירוף מסמכים" that
// takes several files and a required "אישור בשם מלא". Otherwise the scene
// stops.
function form501FormCheck(form, M) {
  const fields = new Map((form?.properties || []).map((field) => [field.id, field]))
  const types = [
    ...Object.keys(M.text).map((key) => [`form-501-${key}`, 'text']),
    ...Object.keys(M.select).map((key) => [`form-501-${key}`, 'select']),
    ['form-501-service-start', 'date'],
    ['form-501-service-end', 'date'],
    ['form-501-fill-date', 'date'],
    ['form-501-attachments', 'files'],
  ]
  const problems = [
    ...types.filter(([id, type]) => fields.get(id)?.type !== type).map(([id, type]) => `"${id}" is not a ${type} field`),
    fields.get('form-501-salary-details')?.multi_lines !== true && '"פירוט שכר חודשי" is not a multi-line field',
    fields.get('form-501-attachments')?.multiple !== true && '"צירוף מסמכים" does not take several files',
    fields.get('form-501-signature')?.required !== true && '"אישור בשם מלא" is not required',
  ].filter(Boolean)
  if (problems.length) throw new Error(`the form 501 form is not as the template makes it: ${problems.join('; ')}`)
}

// The claim's two attachments: plain one-page PDFs that say they are samples,
// with no army confirmation's or payslip's layout, made in `page` and written
// under `dir`. Returns their paths.
async function form501Attachments(page, dir, M) {
  const folder = join(dir, 'form-501-attachments')
  mkdirSync(folder, { recursive: true })
  const paths = []
  for (const { file, heading } of M.attachments) {
    await page.setContent(`<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${heading}</title><style>body{margin:72px;font:16px/1.6 Arial,sans-serif;color:#1f2937}h1{margin:0 0 12px;font-size:24px}</style></head><body><h1>${heading}</h1><p>קובץ לדוגמה שנוצר לצילומי המסך של Formy. אין בו פרטים של אדם או של עסק אמיתיים.</p></body></html>`, { waitUntil: 'load' })
    const path = join(folder, file)
    await page.pdf({ path, format: 'A4', printBackground: true })
    paths.push(path)
  }
  return paths
}

// The sample PDFs into "צירוף מסמכים", through the field's file input as the
// file chooser fills it; waits until both are uploaded. Throws when uploads
// are not available on the plan.
async function form501Attach(page, paths, M) {
  const zone = page.locator('[id="form-501-attachments"]').first()
  await zone.scrollIntoViewIfNeeded()
  if (await zone.getAttribute('data-upload-unavailable') !== null) throw new Error(`uploads are not available here: ${(await zone.innerText()).trim()}`)
  await zone.locator('input[type="file"]').setInputFiles(paths)
  for (const { file } of M.attachments) await zone.locator(`[title="${file}"]`).first().waitFor({ state: 'visible', timeout: 60000 })
  await zone.locator('[role="status"]').waitFor({ state: 'detached', timeout: 60000 })
}

// The claim on a phone from "נתוני שכר" to the end of "צירוף מסמכים", scrolled
// so that the files' field ends a little above the bottom of the screen, with
// the wage field back at its first line. Throws when that part of the form
// does not fit on the screen.
async function form501PhoneBox(page) {
  const section = page.locator('[data-field-id="form-501-salary-section"]').first()
  const files = page.locator('[data-field-id="form-501-attachments"]').first()
  // Instant: the page may scroll smoothly.
  await files.evaluate((node) => {
    window.scrollTo({ top: Math.max(0, node.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 32), behavior: 'instant' })
  })
  await page.locator('[name="form-501-salary-details"]').first().evaluate((node) => { node.scrollTop = 0 })
  await lib.sleep(400)
  const top = await lib.boxOf(section)
  const bottom = await lib.boxOf(files)
  if (!top || !bottom) throw new Error('"נתוני שכר" or "צירוף מסמכים" is not on screen')
  const y0 = Math.floor(top.y - 16)
  const y1 = Math.ceil(bottom.y + bottom.height + 16)
  if (y0 < 0 || y1 > lib.PHONE.height) throw new Error(`the form from "נתוני שכר" to "צירוף מסמכים" (${y0} to ${y1}) does not fit a phone's screen`)
  return { x: 0, y: y0, width: lib.PHONE.width, height: y1 - y0 }
}

// A row of the response's window, by its field's name.
function form501ResponseRow(page, label) {
  return page.getByTestId('submission-answers').locator(':scope > div').filter({ has: page.locator('dt').getByText(label, { exact: true }) }).first()
}

// The response's window scrolled to its answers from "תאריך תחילת השירות" to
// "צירוף מסמכים", between the dividers above and below them. The rectangle
// runs from the right edge of the answers, 560 px wide at most. Throws when
// the rows do not fit the window.
async function form501ResponseBox(page) {
  const first = form501ResponseRow(page, 'תאריך תחילת השירות')
  const last = form501ResponseRow(page, 'צירוף מסמכים')
  await first.evaluate((node) => {
    let scroller = node.parentElement
    while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement
    if (scroller) scroller.scrollTop += node.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24
  })
  await lib.sleep(400)
  const answers = await lib.boxOf(page.getByTestId('submission-answers'))
  const top = await lib.boxOf(first)
  const bottom = await lib.boxOf(last)
  if (!answers || !top || !bottom) throw new Error('the answers from "תאריך תחילת השירות" to "צירוף מסמכים" are not on screen')
  const x1 = Math.min(lib.DESKTOP.width, Math.ceil(answers.x + answers.width + 16))
  const x0 = Math.max(0, x1 - 560)
  const y0 = Math.floor(top.y + 4)
  const y1 = Math.ceil(bottom.y + bottom.height - 4)
  if (y0 < 0 || y1 > lib.DESKTOP.height) throw new Error(`the answers from "תאריך תחילת השירות" to "צירוף מסמכים" (${y0} to ${y1}) do not fit the window`)
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

// Where the claim's PDF prints "פירוט שכר חודשי" and "צירוף מסמכים" with
// their answers, down to the bank's details, in PDF points and in CSS px of
// the page images. `wages` spans the page's text width; `wagesTight` only
// the lines in it.
function form501PdfCrops(layout, info) {
  const scale = PDF_DPI / 72 / PDF_SCALE
  const notes = []
  const result = { units: `pt: PDF points from the page top left; css: CSS px of the page image (${scale} a point)`, notes }
  const wages = findLabel(layout, 'פירוט שכר חודשי')
  if (!wages) {
    notes.push('"פירוט שכר חודשי" was not found in the PDF text layer.')
    return result
  }
  const sheet = layout.find((p) => p.number === wages.page)
  const below = (label) => findLabel([{ ...sheet, lines: sheet.lines.filter((line) => line.y > wages.line.y) }], label)
  const stop = below('פרטי חשבון בנק להחזר') || below('שם הבנק')
  if (!stop) notes.push('Neither "פרטי חשבון בנק להחזר" nor "שם הבנק" follows the wages on their page: the rectangle runs to the page\'s end.')
  const end = stop ? stop.line.y - 2 : info.height
  const lines = sheet.lines.filter((line) => line.y >= wages.line.y - 1 && line.y + line.h <= end)
  const rect = (x0, x1, pad) => {
    const left = Math.max(0, x0 - pad)
    const right = Math.min(info.width, x1 + pad)
    const y0 = Math.max(0, wages.line.y - pad)
    const y1 = Math.min(info.height, Math.max(...lines.map((line) => line.y + line.h)) + pad)
    const css = { x: Math.floor(left * scale), y: Math.floor(y0 * scale) }
    return { page: wages.page, pt: { x: round(left), y: round(y0), width: round(right - left), height: round(y1 - y0) }, css: { ...css, width: Math.ceil(right * scale) - css.x, height: Math.ceil(y1 * scale) - css.y } }
  }
  result.wages = { ...rect(Math.min(...sheet.lines.map((line) => line.x)), Math.max(...sheet.lines.map((line) => line.x + line.w)), 12), what: '"פירוט שכר חודשי" and "צירוף מסמכים" with their answers, across the page\'s text width' }
  result.wagesTight = { ...rect(Math.min(...lines.map((line) => line.x)), Math.max(...lines.map((line) => line.x + line.w)), 12), what: 'the same, around its lines only' }
  result.lines = lines.map((line) => line.text)
  return result
}

// I. /blog/how-to-create-a-form, its later steps, on a form of their own with
// A's title and first fields (A keeps its scene, and its stills stay as they
// are): the design tab as it opens (create-design), the published form's
// menu with "יצירת תבנית" (create-template-menu), and the form's share page
// on the owner's phone (create-share-phone).
async function sceneCreateMore(ctx) {
  const A = SAMPLE.create
  const target = '/blog/how-to-create-a-form'
  const owner = await ctx.desktop()
  let form
  try {
    const p = owner.page
    await step(p, 'create-more-open', () => lib.openBlankEditor(p, ctx.base))
    await step(p, 'create-more-title', () => lib.setFormTitle(p, A.title))
    await step(p, 'create-more-name', async () => {
      await lib.addField(p, 'הזנת טקסט', A.fields.name)
      await lib.setFieldState(p, 'חובה')
    })
    await step(p, 'create-more-phone', async () => {
      await lib.addField(p, 'טלפון', A.fields.phone)
      await lib.setFieldState(p, 'חובה')
    })
    await step(p, 'create-more-email', () => lib.addField(p, 'אימייל', A.fields.email))
    await step(p, 'create-more-when', async () => {
      await lib.addField(p, 'כפתור בחירה', A.fields.when)
      await lib.setOptions(p, A.whenOptions)
      await lib.waitSaved(p)
    })

    await step(p, 'create-more-design', async () => {
      await p.getByRole('radio', { name: 'עיצוב', exact: true }).first().click()
      await p.locator('[data-field-settings-group="design-appearance"]').first().waitFor({ state: 'visible', timeout: 30000 })
      await lib.settle(p)
    })
    await ctx.still(p, {
      id: 'create-design',
      scene: 'create-more',
      target,
      description: `The editor's "עיצוב" tab of the sample form "${A.title}" as it opens, untouched: its first group, "מראה בסיסי", with "סגנון הטופס" (the tiles "קלאסי", selected, and "ממוקד"), the form's theme, its accent colour and its colour mode. The crop is that group, across the editor's pane.`,
      crop: await designBox(p),
      sample: { formTitle: A.title, fields: [A.fields.name, A.fields.phone, A.fields.email, A.fields.when] },
    })

    form = await step(p, 'create-more-publish', async () => {
      const published = await lib.publishNewForm(p, ctx.api)
      await p.getByRole('heading', { name: 'שיתוף הטופס' }).first().waitFor({ timeout: 30000 })
      return published
    })
    await step(p, 'create-more-menu', async () => {
      await p.getByRole('button', { name: `פעולות נוספות עבור ${A.title}`, exact: true }).first().click()
      await p.getByRole('menuitem', { name: 'יצירת תבנית', exact: true }).first().waitFor({ state: 'visible', timeout: 15000 })
    })
    await ctx.still(p, {
      id: 'create-template-menu',
      scene: 'create-more',
      target,
      description: `The published form's page (its "שיתוף" tab) with the form's "…" menu open ("פעולות נוספות עבור ${A.title}"): "העתקת קישור לשיתוף", "שכפול טופס", "יצירת תבנית", "החלפת סביבת עבודה" and "מחיקת טופס". The crop is the menu with its button and "עריכת טופס" beside it.`,
      crop: await formMenuBox(p, A.title),
      sample: { formTitle: A.title },
    })
    await p.keyboard.press('Escape')
  } finally {
    await owner.context.close()
  }

  const phone = await ctx.phone({ signedIn: true })
  try {
    const p = phone.page
    await step(p, 'create-more-share-phone', async () => {
      await p.goto(`${ctx.base}/forms/${form.slug}/show/share`, { waitUntil: 'domcontentloaded' })
      await p.getByRole('heading', { name: 'שיתוף הטופס' }).first().waitFor({ state: 'visible', timeout: 60000 })
      await p.getByText(/^https:\/\/formy\.co\.il\/forms\//).first().waitFor({ state: 'visible', timeout: 30000 })
      await lib.settle(p)
    })
    await ctx.still(p, {
      id: 'create-share-phone',
      scene: 'create-more',
      target,
      phone: true,
      description: `The same form's share page on the owner's phone, signed in: the "שיתוף הטופס" card with the form's link on formy.co.il, "העתקת קישור", "שיתוף בוואטסאפ", the share button and "קוד QR". The crop is that card.`,
      crop: await phoneShareBox(p),
      sample: { formTitle: A.title, link: form.share_url },
    })
  } finally {
    await phone.context.close()
  }
}

// J. /tools/signature-maker, as a visitor uses it, nobody signed in: the
// tool's card after a signature is drawn in its pad in the tool's default
// colour and thickness, before any download. With the mouse on a desktop
// (signature-maker-desktop) and by touch on a phone (signature-maker-phone:
// touch events, as a finger sends them). The page's "how we checked" shows
// both. The tool runs in the browser and sends the signature nowhere.
async function sceneSignatureMaker(ctx) {
  const S = SAMPLE.signatureMaker
  const target = '/tools/signature-maker'
  for (const phone of [false, true]) {
    const id = phone ? 'signature-maker-phone' : 'signature-maker-desktop'
    const { page, context } = phone ? await ctx.phone() : await ctx.desktop({ signedIn: false })
    try {
      await step(page, `${id}-open`, async () => {
        await page.goto(`${ctx.base}${target}`, { waitUntil: 'domcontentloaded' })
        await page.locator('#signature-maker canvas').first().waitFor({ state: 'visible', timeout: 60000 })
        await lib.settle(page)
      })
      await step(page, `${id}-draw`, () => drawInSignatureMaker(page, S, { touch: phone }))
      const crop = await step(page, `${id}-frame`, () => signatureMakerBox(page, { phone }))
      await ctx.still(page, {
        id,
        scene: 'signature-maker',
        target,
        phone,
        description: `${target} on ${phone ? 'a phone' : 'a desktop'}, nobody signed in: the tool's card after a signature is drawn in its pad ${phone ? 'by touch' : 'with the mouse'}, in the default colour and thickness, before any download. The crop is the whole card, from "מחולל חתימה חינם" down to the buttons "הורדה כ-PNG שקוף", "PNG עם רקע לבן" and "ניקוי".`,
        crop,
        sample: S,
      })
    } finally {
      await context.close()
    }
  }
}

// A signature drawn in the signature maker's pad, with the mouse or by touch.
// signatureStrokes sizes a signature for a form's pad (150 px tall) and grows
// it no further in a larger pad; this one is wider, and 220 px tall on a
// desktop, so the strokes are scaled to fill it as a hand would (fillPad).
// Throws when the tool takes no ink: its download button stays off until it
// has some.
async function drawInSignatureMaker(page, S, { touch }) {
  const card = page.locator('#signature-maker')
  const canvas = card.locator('canvas').first()
  await canvas.scrollIntoViewIfNeeded()
  await lib.sleep(300)
  const box = await canvas.boundingBox()
  if (!box) throw new Error('the signature pad is not on screen')
  await lib.drawSignature(page, canvas, fillPad(signatureStrokes(box, { hand: S.hand, seed: S.signer }), box, 0.7), { touch })
  await lib.sleep(400)
  const download = card.getByRole('button', { name: 'הורדה כ-PNG שקוף', exact: true })
  if (!(await download.isEnabled())) throw new Error('the pad took no ink: "הורדה כ-PNG שקוף" is still off')
}

// The strokes scaled about their middle, and centred in the pad, until the
// signature spans `fill` of the pad's width or of its height, whichever comes
// first; never shrunk. Each stroke is then resampled every 4 px along a
// Catmull-Rom curve through its points, so that the larger loops stay round
// rather than showing the straight segments between the points.
function fillPad(strokes, box, fill) {
  const points = strokes.flat()
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const scale = Math.max(1, Math.min((box.width * fill) / (right - left), (box.height * fill) / (bottom - top)))
  const [fromX, fromY] = [(left + right) / 2, (top + bottom) / 2]
  const [toX, toY] = [box.x + box.width / 2, box.y + box.height / 2]
  return strokes.map((stroke) => {
    const scaled = stroke.map(([x, y]) => [toX + (x - fromX) * scale, toY + (y - fromY) * scale])
    const out = [scaled[0]]
    for (let i = 0; i + 1 < scaled.length; i += 1) {
      const [p0, p1, p2, p3] = [scaled[Math.max(0, i - 1)], scaled[i], scaled[i + 1], scaled[Math.min(scaled.length - 1, i + 2)]]
      const steps = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 4))
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps
        out.push([0, 1].map(d => 0.5 * (2 * p1[d] + (p2[d] - p0[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t * t + (3 * p1[d] - p0[d] - 3 * p2[d] + p3[d]) * t * t * t)))
      }
    }
    return out
  })
}

// The signature maker's card, a little below the site's sticky header: the
// whole card with a margin, which ends below its buttons until a download
// opens the next step under them. On a phone the crop spans the screen, as
// the card nearly does. Throws when the buttons are not on screen.
async function signatureMakerBox(page, { phone }) {
  const viewport = phone ? lib.PHONE : lib.DESKTOP
  const card = page.locator('#signature-maker')
  await card.evaluate((node) => {
    let header = 0
    for (const el of document.querySelectorAll('body *')) {
      const { position } = getComputedStyle(el)
      if (position !== 'sticky' && position !== 'fixed') continue
      const rect = el.getBoundingClientRect()
      if (rect.height > 0 && rect.top <= 1 && rect.bottom < innerHeight / 3) header = Math.max(header, rect.bottom)
    }
    window.scrollTo({ top: Math.max(0, node.getBoundingClientRect().top + window.scrollY - header - 24), behavior: 'instant' })
  })
  await lib.sleep(400)
  const box = await lib.boxOf(card)
  const buttons = await Promise.all(['הורדה כ-PNG שקוף', 'PNG עם רקע לבן', 'ניקוי'].map((name) => lib.boxOf(card.getByRole('button', { name, exact: true }))))
  if (!box || buttons.some((button) => !button)) throw new Error(`the card or one of its buttons is not on screen: ${JSON.stringify({ box, buttons })}`)
  const pad = 16
  const last = Math.max(...buttons.map((button) => button.y + button.height))
  if (last + pad > viewport.height) throw new Error(`the card's buttons end at ${Math.round(last)}, below the screen`)
  const crop = lib.cropAround([box], viewport, { pad })
  return phone ? { ...crop, x: 0, width: viewport.width } : crop
}

// K. The /tools pages' exports, as a visitor makes them, nobody signed in:
// the timesheet of /tools/work-hours-calculator (work-hours-export) and the
// quote of /tools/price-quote-generator, with a discount (price-quote-pdf-
// discount) and for an exempt dealer (price-quote-pdf-exempt). Each tool opens
// its document in a new window for the browser's print dialog; the scene saves
// that window as the dialog's "save as PDF" would (A4, backgrounds on) and
// keeps its first page, cropped to its print area down to the last line of text. Both tools run in the
// browser and send what is typed nowhere.
async function sceneToolExports(ctx) {
  const { page, context } = await ctx.desktop({ signedIn: false })
  try {
    await step(page, 'work-hours-open', async () => {
      await page.goto(`${ctx.base}/tools/work-hours-calculator`, { waitUntil: 'domcontentloaded' })
      await page.locator('#wh-period').waitFor({ state: 'visible', timeout: 60000 })
      await lib.settle(page)
    })
    await step(page, 'work-hours-fill', () => fillTimesheet(page, SAMPLE.workHours))
    await exportStill(ctx, page, context, {
      id: 'work-hours-export',
      target: '/tools/work-hours-calculator',
      open: () => page.getByRole('button', { name: 'הדפסה / שמירה כ-PDF', exact: true }).click(),
      expect: ['שבוע לדוגמה', 'יום מקוצר', 'שעות רגילות בשבוע'],
      description: 'The timesheet of /tools/work-hours-calculator saved to PDF from its print window, nobody signed in: the week the page works through (8.6 hours on Sunday to Thursday, Thursday marked "חול, יום מקוצר", and 2 hours on Friday), with its totals of 45 net hours and 3 overtime hours, and the line on what the overtime counts. Page 1, cropped to its print area down to its last line.',
      sample: SAMPLE.workHours,
    })

    const Q = SAMPLE.priceQuote
    await step(page, 'price-quote-open', async () => {
      await page.goto(`${ctx.base}/tools/price-quote-generator`, { waitUntil: 'domcontentloaded' })
      await page.locator('#price-quote-generator').waitFor({ state: 'visible', timeout: 60000 })
      await lib.settle(page)
    })
    await step(page, 'price-quote-fill', () => fillQuote(page, Q))
    const quote = page.locator('#price-quote-generator')
    const printQuote = () => quote.getByRole('button', { name: /הורדה \/ הדפסה כ-PDF/ }).click()
    await exportStill(ctx, page, context, {
      id: 'price-quote-pdf-discount',
      target: '/tools/price-quote-generator',
      open: printQuote,
      expect: ['1,062', '162'],
      description: `The quote of /tools/price-quote-generator saved to PDF from its print window, nobody signed in: one item, "${Q.item}", ${Q.quantity} at ${Q.unitPrice} before VAT, with a ${Q.discountPercent}% discount: 100 off, 162 VAT at 18%, 1,062 in total. Page 1, cropped to its print area down to its last line.`,
      sample: Q,
    })
    await step(page, 'price-quote-exempt', async () => {
      await quote.locator('input[aria-label="סכום או אחוז ההנחה"]').fill('')
      await quote.locator('label', { hasText: 'חייב במע״מ' }).locator('input').uncheck()
      await lib.sleep(300)
    })
    await exportStill(ctx, page, context, {
      id: 'price-quote-pdf-exempt',
      target: '/tools/price-quote-generator',
      open: printQuote,
      expect: ['עוסק פטור', '1,000'],
      description: `The same quote with no discount and "חייב במע״מ" off, as an exempt dealer makes it: 1,000 in total and the line "המחיר אינו כולל מע״מ (עוסק פטור)". Page 1, cropped to its print area down to its last line.`,
      sample: { ...Q, discountPercent: 0, vat: false },
    })
  } finally {
    await context.close()
  }
}

// The timesheet filled row by row: as many rows as the sample, each with its
// label, day type, times and break, then the employee and the period.
async function fillTimesheet(page, W) {
  const add = page.getByRole('button', { name: 'הוספת יום' })
  const rowCount = () => page.locator('input[aria-label^="תיאור שורה "]').count()
  while ((await rowCount()) < W.rows.length) await add.click()
  while ((await rowCount()) > W.rows.length) await page.getByRole('button', { name: `מחיקת שורה ${await rowCount()}` }).click()
  for (const [index, row] of W.rows.entries()) {
    const n = index + 1
    await page.getByLabel(`תיאור שורה ${n}`, { exact: true }).fill(row.label)
    await page.getByLabel(`סוג יום שורה ${n}`, { exact: true }).selectOption(row.dayType)
    await page.getByLabel(`שעת כניסה שורה ${n}`, { exact: true }).fill(row.start)
    await page.getByLabel(`שעת יציאה שורה ${n}`, { exact: true }).fill(row.end)
    await page.getByLabel(`הפסקה בדקות שורה ${n}`, { exact: true }).fill(String(row.breakMin))
  }
  await page.locator('#wh-emp').fill(W.employee)
  await page.locator('#wh-period').fill(W.period)
  await lib.sleep(300)
}

// The quote: the business, the customer and one item, the other rows emptied,
// prices before VAT and a percentage discount.
async function fillQuote(page, Q) {
  const quote = page.locator('#price-quote-generator')
  const field = (label) => quote.locator('label', { hasText: label }).locator('input').first()
  await field('שם העסק').fill(Q.business)
  await field('שם הלקוח').fill(Q.customer)
  const desc = quote.locator('input[placeholder="תיאור המוצר או השירות"]')
  const qty = quote.locator('label', { hasText: 'כמות' }).locator('input')
  const price = quote.locator('label', { hasText: 'מחיר ליחידה' }).locator('input')
  await desc.nth(0).fill(Q.item)
  await qty.nth(0).fill(String(Q.quantity))
  await price.nth(0).fill(String(Q.unitPrice))
  for (let i = 1; i < await desc.count(); i += 1) {
    await desc.nth(i).fill('')
    await qty.nth(i).fill('0')
    await price.nth(i).fill('0')
  }
  await quote.locator('input[aria-label="סכום או אחוז ההנחה"]').fill(String(Q.discountPercent))
  await quote.getByRole('group', { name: 'סוג הנחה' }).getByRole('button', { name: '%' }).click()
  await lib.sleep(300)
}

// A tool's print window saved to PDF, A4 with backgrounds as the print dialog
// does, and its first page as the still, cropped to its print area. Throws
// when the window does not open or the PDF lacks an expected phrase.
async function exportStill(ctx, page, context, { id, target, open, expect, description, sample }) {
  if (wanted.length && !wanted.includes(id) && !wanted.includes('tool-exports')) return
  const pdfFile = join(ctx.out, `${id}.pdf`)
  await step(page, `${id}-print`, async () => {
    const [popup] = await Promise.all([context.waitForEvent('page', { timeout: 30000 }), open()])
    try {
      await popup.waitForLoadState('load')
      await popup.locator('.doc').waitFor({ timeout: 15000 })
      await popup.evaluate(() => document.fonts.ready.then(() => true))
      // A4 to within a point (594 x 841.92 pt, which pdfinfo still names A4):
      // format 'A4' rasterises at PDF_DPI to an odd 2529 pixels, no whole
      // viewport at PDF_SCALE.
      await popup.pdf({ path: pdfFile, width: '792px', height: '1122.6667px', printBackground: true })
    } finally {
      await popup.close()
    }
  })
  const text = spawnSync('pdftotext', ['-layout', pdfFile, '-'], { encoding: 'utf8' }).stdout || ''
  // pdftotext wraps runs in bidi marks and moves a hyphen to the far side of
  // a number, so the text and the phrases are compared without either.
  const squash = (value) => value.replace(/[\s\u200e\u200f\u202a-\u202e-]+/g, '')
  const flat = squash(text)
  const missing = expect.filter((phrase) => !flat.includes(squash(phrase)) && !flat.includes([...squash(phrase)].reverse().join('')))
  if (missing.length) throw new Error(`${id}: the PDF lacks ${missing.join(', ')}`)
  const pages = rasterizePages(pdfFile, ctx.out, { dpi: PDF_DPI, prefix: `${id}-page` })
  const info = pdfInfo(pdfFile)
  const layout = pdfLayout(pdfFile)
  const lines = layout.find((p) => p.number === 1)?.lines || []
  if (!lines.length) throw new Error(`${id}: page 1 of the PDF has no text`)
  const scale = PDF_DPI / 72 / PDF_SCALE
  const pad = 18
  // Across, the page between its print margins (both tools print with
  // @page margin 14mm), so a table's shaded rows are not cut; down, from the
  // first line of text to the last.
  const margin = (14 / 25.4) * 72
  const x0 = Math.max(0, margin - pad)
  const y0 = Math.max(0, Math.min(...lines.map((l) => l.y)) - pad)
  const x1 = Math.min(info.width, info.width - margin + pad)
  const y1 = Math.min(info.height, Math.max(...lines.map((l) => l.y + l.h)) + pad)
  const crop = { x: Math.floor(x0 * scale), y: Math.floor(y0 * scale) }
  Object.assign(crop, { width: Math.ceil(x1 * scale) - crop.x, height: Math.ceil(y1 * scale) - crop.y })
  stills.push({
    id,
    file: pages[0],
    files: pages,
    page: 1,
    pdf: `${id}.pdf`,
    targetPage: target,
    description,
    viewport: pdfViewport(join(ctx.out, pages[0])),
    deviceScaleFactor: PDF_SCALE,
    device: `PDF rasterised with pdftoppm -r ${PDF_DPI}: ${PDF_SCALE} pixels a CSS px, ${PDF_DPI / 72 / PDF_SCALE} CSS px a point`,
    pdfPage: { widthPt: info.width, heightPt: info.height, pages: info.pages },
    crop,
    capturedAt: lib.jerusalemIso(),
    product: { commit: git.commit, branch: git.branch, worktreeClean: git.clean },
    scene: 'tool-exports',
    script: SCRIPT,
    command,
    sampleData: sample,
    alternateOf: null,
    notes: [],
  })
  log(`  still ${id} (${pages.join(', ')})`)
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

// The feature scenes' form, built in the editor as an owner builds it, and
// published unless the scene needs only the editor.
async function featureForm(ctx, page, key, { publish = true } = {}) {
  const F = SAMPLE.feature
  await step(page, `${key}-form-open`, () => lib.openBlankEditor(page, ctx.base))
  await step(page, `${key}-form-title`, () => lib.setFormTitle(page, F.title))
  await step(page, `${key}-form-name`, async () => {
    await lib.addField(page, 'הזנת טקסט', F.fields.name)
    await lib.setFieldState(page, 'חובה')
  })
  await step(page, `${key}-form-phone`, () => lib.addField(page, 'טלפון', F.fields.phone))
  await step(page, `${key}-form-email`, async () => {
    await lib.addField(page, 'אימייל', F.fields.email)
    await lib.setFieldState(page, 'חובה')
  })
  await step(page, `${key}-form-when`, async () => {
    await lib.addField(page, 'כפתור בחירה', F.fields.when)
    await lib.setOptions(page, F.whenOptions)
    await lib.waitSaved(page)
  })
  if (!publish) return null
  return step(page, `${key}-form-publish`, () => lib.publishNewForm(page, ctx.api))
}

// The app as production serves it, for a screen that shows the app's own
// address: run-blog-stills.sh's second process of the same build, whose app
// address (runtimeConfig.public.appUrl) is production's, reached in a browser
// of its own that resolves production's host name to that process. The host
// then matches the address, as on production, so the app does not take the
// page for a customer's custom domain. Signed in afresh: a session belongs to
// its origin.
async function productionSite() {
  const ui = process.env.FORMY_STILLS_PRODUCTION_UI
  if (!ui) throw new Error('FORMY_STILLS_PRODUCTION_UI is not set; take the stills with run-blog-stills.sh')
  const local = new URL(lib.localUrl(ui, 'FORMY_STILLS_PRODUCTION_UI'))
  const host = new URL(PRODUCTION_ORIGIN).hostname
  const browser = await chromium.launch({ headless: true, args: [`--host-resolver-rules=MAP ${host} ${local.host}`] })
  const base = `http://${host}`
  const seen = new Set()
  try {
    const storageState = await lib.signIn(browser, { base, email: values.email, password: values.password })
    return {
      base,
      async desktop() {
        const context = await lib.newContext(browser, { base, storageState, external: seen })
        return { context, page: await context.newPage() }
      },
      async close() {
        for (const name of seen) if (name !== host) external.add(name)
        await browser.close()
      },
    }
  } catch (error) {
    await browser.close()
    throw error
  }
}

// The demo account's plan for one scene. The stills run on Lite; a feature
// that starts at Basic is shown on Basic, and the account goes back after.
// grantTier replaces the grant prepareDemo made (seed-demo.php).
function setPlan(plan) {
  const out = runArtisanPhp(`$u = App\\Models\\User::where('email', ${phpString(values.email)})->firstOrFail(); app(App\\Service\\Admin\\AdminSubscriptionService::class)->grantTier($u, ${phpString(plan)}, 30); $u->flushCache(); echo 'TIER='.App\\Service\\Plans\\PlanPolicy::resolveUserTier($u->fresh()).PHP_EOL;`, `set the plan to ${plan}`)
  const tier = /TIER=(\w+)/.exec(out)?.[1]
  if (tier !== plan) throw new Error(`the account's plan is ${tier || 'unknown'}, not ${plan}`)
  log(`  plan ${plan}`)
}

// A Google account row for the demo account, written into the local database
// only, holding the file permission the Sheets window asks for. Its tokens are
// placeholders: nothing is ever sent to Google with them.
function addGoogleAccount(email) {
  const scopes = ['openid', 'profile', 'email', 'https://www.googleapis.com/auth/drive.file'].map(phpString).join(', ')
  runArtisanPhp(`$u = App\\Models\\User::where('email', ${phpString(values.email)})->firstOrFail(); App\\Models\\OAuthProvider::updateOrCreate(['user_id' => $u->id, 'provider' => 'google', 'provider_user_id' => 'local-only-sample'], ['email' => ${phpString(email)}, 'name' => ${phpString(SAMPLE.workspace)}, 'access_token' => 'local-only', 'refresh_token' => 'local-only', 'token_expires_at' => now()->addDays(30), 'scopes' => [${scopes}]]); echo 'OK'.PHP_EOL;`, `add the Google account ${email}`)
  log(`  Google account ${email} (local row)`)
}

function runArtisanPhp(code, what) {
  const result = spawnSync(values.php, ['artisan', 'tinker', '--env=codex', `--execute=${code}`], {
    cwd: lib.API_DIR,
    encoding: 'utf8',
    env: { ...process.env, APP_ENV: 'codex' },
    timeout: 120000,
  })
  if (result.status !== 0) throw new Error(`could not ${what}: ${String(result.stderr || result.stdout || result.error?.message || '').slice(-400)}`)
  return String(result.stdout || '')
}

function phpString(text) {
  return `'${String(text).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

async function expectSwitch(locator, on) {
  for (let i = 0; i < 20; i += 1) {
    if ((await locator.getAttribute('aria-checked').catch(() => null)) === String(on)) return
    await lib.sleep(150)
  }
  throw new Error(`switch did not turn ${on ? 'on' : 'off'}`)
}

// One of the Morning window's values: its label, its "ערך קבוע / שדה מהטופס"
// choice and its value.
function morningBlock(page, label) {
  return page.getByRole('dialog').locator('div.mb-4').filter({ has: page.locator('label', { hasText: label }) }).last()
}

// One of the Morning window's values, taken from a field of the form.
async function mapMorningField(page, label, field) {
  const block = morningBlock(page, label)
  await block.scrollIntoViewIfNeeded()
  await block.getByRole('button', { name: 'שדה מהטופס', exact: true }).click()
  await lib.sleep(250)
  await block.locator('[aria-haspopup="listbox"]').first().click()
  await page.getByRole('option', { name: field, exact: true }).first().click()
  await lib.sleep(300)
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

// A day in a date field's calendar, which opens on the current month: back
// for an earlier day, forward for a later one, a month at a time.
async function pickDate(page, id, iso) {
  await page.locator(`[id="${id}"]`).first().click()
  const day = page.locator(`.vc-day.id-${iso}:not(.is-not-in-month) .vc-day-content`).first()
  const turn = iso < lib.jerusalemIso().slice(0, 10) ? '.vc-prev' : '.vc-next'
  for (let i = 0; i < 48 && !await day.isVisible().catch(() => false); i += 1) {
    await page.locator(turn).first().click()
    await lib.sleep(250)
  }
  await day.click()
  await page.keyboard.press('Escape')
  await lib.sleep(300)
}

// The dates that a notice given on `notice` (YYYY-MM-DD, in Israel) sets: the
// last day of work one calendar month later (the end of that month when it is
// shorter), and the hearing `daysBefore` days earlier, on the Thursday before
// when that falls on a Friday or a Saturday.
function noticeDates(notice, daysBefore) {
  const [year, month, day] = notice.split('-').map(Number)
  const end = new Date(Date.UTC(year, month, Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate())))
  const hearing = new Date(Date.UTC(year, month - 1, day - daysBefore))
  hearing.setUTCDate(hearing.getUTCDate() - ({ 5: 1, 6: 2 }[hearing.getUTCDay()] || 0))
  const of = (date) => ({ iso: date.toISOString().slice(0, 10), label: `${date.getUTCDate()}.${date.getUTCMonth() + 1}.${date.getUTCFullYear()}` })
  return { notice: of(new Date(Date.UTC(year, month - 1, day))), end: of(end), hearing: of(hearing) }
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

// "עוד אפשרויות" on the share page, from its title down to "הטמעת הטופס באתר",
// open below the options still folded.
async function embedBox(page) {
  const title = await lib.boxOf(page.locator('#share-more-title'))
  const card = await lib.boxOf(page.getByTestId('share-more-embed-toggle').locator('xpath=ancestor::section[1]'))
  if (!title || !card) return null
  return lib.cropAround([title, card], lib.DESKTOP, { pad: 16 })
}

// The settings window from its title down through "כפתורים וטיוטות" and the
// card after it, across the settings' own column (the list of tabs beside it
// left out), cut halfway between that card and the next.
async function saveResumeBox(page) {
  const dialog = await lib.boxOf(page.getByRole('dialog').first())
  const heading = page.getByRole('dialog').getByRole('heading', { name: 'כפתורים וטיוטות' }).first()
  const section = await lib.boxOf(heading.locator('xpath=ancestor::section[1]'))
  const next = await lib.boxOf(heading.locator('xpath=ancestor::section[1]/following::section[1]'))
  const after = await lib.boxOf(heading.locator('xpath=ancestor::section[1]/following::section[2]'))
  if (!dialog || !section) return null
  const last = next || section
  const gap = after ? after.y - (last.y + last.height) : 32
  const x0 = Math.max(0, Math.floor(dialog.x))
  const x1 = Math.min(lib.DESKTOP.width, Math.ceil(section.x + section.width + (section.x - dialog.x)))
  const y0 = Math.max(0, Math.floor(dialog.y))
  const y1 = Math.min(lib.DESKTOP.height, Math.ceil(last.y + last.height + gap / 2))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
}

// An integration window across its width, from its top edge, with its title,
// down to `to`.
async function integrationBox(page, { to, pad = 20 }) {
  const dialog = await lib.boxOf(page.getByRole('dialog').first())
  const bottom = await lib.boxOf(to)
  if (!dialog || !bottom) return null
  const x0 = Math.max(0, Math.floor(dialog.x))
  const x1 = Math.min(lib.DESKTOP.width, Math.ceil(dialog.x + dialog.width))
  const y0 = Math.max(0, Math.floor(dialog.y))
  const y1 = Math.min(lib.DESKTOP.height, Math.ceil(Math.min(dialog.y + dialog.height, bottom.y + bottom.height + pad)))
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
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

// The viewport of a page image at PDF_SCALE, from the PNG's header.
function pdfViewport(file) {
  const header = readFileSync(file).subarray(0, 24)
  const width = header.readUInt32BE(16)
  const height = header.readUInt32BE(20)
  if (width % PDF_SCALE || height % PDF_SCALE) throw new Error(`${file} is ${width}x${height} pixels, which is no whole viewport at ${PDF_SCALE}x`)
  return { width: width / PDF_SCALE, height: height / PDF_SCALE }
}

// Where the signature, its box, the notice's date and the sending time are on
// the PDF's pages, in PDF points and in CSS px of the page images.
function pdfCrops(layout, info) {
  const scale = PDF_DPI / 72 / PDF_SCALE
  const notes = []
  const rect = (page, boxes, pad = 12) => {
    const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad)
    const y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad)
    const x1 = Math.min(info.width, Math.max(...boxes.map((b) => b.x + b.w)) + pad)
    const y1 = Math.min(info.height, Math.max(...boxes.map((b) => b.y + b.h)) + pad)
    const pt = { x: round(x0), y: round(y0), width: round(x1 - x0), height: round(y1 - y0) }
    const css = { x: Math.floor(x0 * scale), y: Math.floor(y0 * scale) }
    return { page, pt, css: { ...css, width: Math.ceil(x1 * scale) - css.x, height: Math.ceil(y1 * scale) - css.y } }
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
  const result = { units: `pt: PDF points from the page top left; css: CSS px of the page image (${scale} a point)`, notes }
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
  const noticeHits = find('תאריך מתן ההודעה', true)
  const noticeLabel = noticeHits.find((hit) => hit.page === result.signature?.page) || noticeHits[0]
  if (noticeLabel) {
    const page = layout.find((p) => p.number === noticeLabel.page)
    const label = noticeLabel.line
    const value = page.lines.filter((line) => line !== label && line.y > label.y && line.y < label.y + 40 && line.x < label.x + label.w + 8 && line.x + line.w > label.x - 80)
    result.noticeDate = rect(page.number, [label, ...value].map(lineBox), 8)
    result.noticeDate.what = 'the field "תאריך מתן ההודעה" (the day the notice was given) and its date'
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

// The design tab's first group, "מראה בסיסי", across the editor's pane, clear
// of the pane's resize grip, which sits on its edge.
async function designBox(page) {
  const group = page.locator('[data-field-settings-group="design-appearance"]').first()
  await lib.scrollAncestorsToTop(group)
  const box = await lib.boxOf(group)
  if (!box) throw new Error('the design tab\'s first group is not on screen')
  if (box.y < 0 || box.y + box.height > lib.DESKTOP.height) throw new Error(`the design tab's first group (${Math.round(box.y)} to ${Math.round(box.y + box.height)}) is not all on screen`)
  const crop = lib.cropAround([box], lib.DESKTOP, { pad: 8 })
  const left = Math.ceil(box.x) + 4
  return { ...crop, x: left, width: crop.x + crop.width - left }
}

// A form's "…" menu, open, with the button that opens it and "עריכת טופס"
// beside it, whole. The right edge stays 4 px past "עריכת טופס", so the crop
// ends before whatever the page shows to its right.
async function formMenuBox(page, title) {
  const button = await lib.boxOf(page.getByRole('button', { name: `פעולות נוספות עבור ${title}`, exact: true }).first())
  const edit = await lib.boxOf(page.getByRole('link', { name: 'עריכת טופס', exact: true }).first())
  const menu = await lib.boxOf(page.getByRole('menu').first())
  if (!button || !edit || !menu) throw new Error(`the form's menu, its button or "עריכת טופס" is not on screen: ${JSON.stringify({ button, edit, menu })}`)
  if (Math.abs(edit.y - button.y) > 20) throw new Error(`"עריכת טופס" is not beside the menu's button: ${JSON.stringify({ button, edit })}`)
  const crop = lib.cropAround([button, edit, menu], lib.DESKTOP, { pad: 10 })
  const right = Math.ceil(edit.x + edit.width) + 4
  if (right < Math.ceil(menu.x + menu.width)) throw new Error(`the menu reaches past "עריכת טופס": ${JSON.stringify({ edit, menu })}`)
  return { ...crop, width: Math.min(crop.width, right - crop.x) }
}

// The "שיתוף הטופס" card on a phone, in the middle of the screen, with the
// link and "קוד QR" inside it.
async function phoneShareBox(page) {
  const heading = page.getByRole('heading', { name: 'שיתוף הטופס' }).first()
  const card = heading.locator('xpath=ancestor::*[contains(@class, "rounded")][1]')
  await card.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await lib.sleep(400)
  const box = await lib.boxOf(card)
  const parts = [
    await lib.boxOf(heading),
    await lib.boxOf(card.getByText(/^https:\/\/formy\.co\.il\/forms\//).first()),
    await lib.boxOf(card.getByRole('button', { name: 'קוד QR' }).first()),
  ]
  if (!box || parts.some((part) => !part)) throw new Error(`the share card or a part of it is not on screen: ${JSON.stringify({ box, parts })}`)
  if (parts.some((part) => part.y < box.y || part.y + part.height > box.y + box.height)) throw new Error(`a part of the share card is outside it: ${JSON.stringify({ box, parts })}`)
  const pad = 12
  if (box.y - pad < 0 || box.y + box.height + pad > lib.PHONE.height) throw new Error(`the share card (${Math.round(box.y)} to ${Math.round(box.y + box.height)}) does not fit a phone's screen`)
  return lib.cropAround([box], lib.PHONE, { pad })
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
