#!/usr/bin/env node
// Records the Hebrew how-to videos (growth board #43) and the template
// showcase captures from a local stack.
//
//   node scripts/how-to-videos/record.mjs --out ~/formy-videos [--only slug,slug]
//   node scripts/how-to-videos/record.mjs --raw --out ~/formy-revamp/raw [--dpr 3]
//   node scripts/how-to-videos/record.mjs --scenes <plan/scenes.mjs> --out <work/slug/raw> [--check]
//
// `--raw` writes native-size captures for post-production instead of the
// finished videos: per segment an MP4 and a final-frame PNG, a full-DPR
// thumb.png, and segments.json with cues, chapters and action events.
//
// `--scenes` records one declarative scenes file (steps.mjs) in raw mode,
// after seeding a demo copy of its template (seed.mjs); `--check` only checks
// the file against the template's fields.
//
// Needs: a running local stack (scripts/codex-worktree-up.sh), a production
// client build is recommended for realistic speed, ffmpeg/ffprobe on PATH and
// a demo account. Never point this at production: the scenes create forms and
// submit responses. Output stays outside the repository; scripts/how-to-videos/
// publish.mjs copies the files the site serves.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { RAW_DPR, Recorder, pdfCardHtml, titleCardHtml, thumbnailHtml, toVtt, wait } from './recorder.mjs'
import { pdfInfo, rasterizePages } from './pdf-view.mjs'
import { scenes } from './scenes.mjs'
import { localizeTemplate, prepareDemo, reusableSeed, seedForm, loadTemplate, templateProvenance, TEMPLATE_SOURCE } from './seed.mjs'
import { PLAN_LABELS, PUBLIC_PLANS, checkScenes, compileScenes, planReasons, scenePlan, stepReference, validateScenes } from './steps.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '../../..')

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    only: { type: 'string' },
    raw: { type: 'boolean', default: false },
    dpr: { type: 'string', default: String(RAW_DPR) },
    base: { type: 'string' },
    'base-url': { type: 'string' },
    api: { type: 'string' },
    'api-url': { type: 'string' },
    email: { type: 'string', default: process.env.HOW_TO_EMAIL || 'noa@example.com' },
    password: { type: 'string', default: process.env.HOW_TO_PASSWORD || 'Abcd@1234' },
    'api-log': { type: 'string', default: process.env.HOW_TO_API_LOG || '../api/storage/logs/laravel.log' },
    // A shell command run before every scene, e.g. the demo-workspace reset.
    reset: { type: 'string', default: process.env.HOW_TO_RESET || '' },
    // Declarative template showcase captures (README.md, "Template showcase captures").
    scenes: { type: 'string' },
    check: { type: 'boolean', default: false },
    json: { type: 'boolean', default: false },
    steps: { type: 'boolean', default: false },
    'no-seed': { type: 'boolean', default: false },
    'reuse-seed': { type: 'boolean', default: false },
    'seed-only': { type: 'boolean', default: false },
    plan: { type: 'string' },
    submissions: { type: 'string' },
    pricing: { type: 'string', default: 'auto' },
    'template-source': { type: 'string', default: process.env.HOW_TO_TEMPLATE_SOURCE || TEMPLATE_SOURCE },
    'refresh-template': { type: 'boolean', default: false },
    'api-dir': { type: 'string', default: join(REPO, 'api') },
    php: { type: 'string', default: process.env.HOW_TO_PHP || 'php' },
    // A JSON object stored as `capture` in segments.json (provenance: commits, branch).
    meta: { type: 'string' },
    // The client whose Hebrew template catalog --check reads (the captured build's).
    'client-dir': { type: 'string', default: join(REPO, 'client') },
    // Where frames wait while a segment records (default <out>/work). On macOS
    // a *.noindex directory keeps Spotlight from reading every frame.
    'work-dir': { type: 'string' },
  },
})

if (values.steps) {
  console.log(stepReference())
  process.exit(0)
}

const expandHome = (path) => (path.startsWith('~/') ? join(homedir(), path.slice(2)) : path)

// The worktree's own stack (scripts/codex-worktree-up.sh) unless told otherwise.
function stackUrls() {
  const file = join(REPO, '.e2e/codex/env')
  const codex = existsSync(file)
    ? Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((line) => line.match(/^([A-Z_]+)=["']?(.*?)["']?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
    : {}
  const trim = (url) => url.replace(/\/+$/, '')
  return {
    base: trim(values['base-url'] || values.base || process.env.HOW_TO_BASE_URL || codex.CODEX_APP_URL || 'http://127.0.0.1:36527'),
    api: trim(values['api-url'] || values.api || process.env.HOW_TO_API_URL || codex.CODEX_API_BASE_URL || 'http://127.0.0.1:30527'),
  }
}

const { base, api } = stackUrls()
values.base = base
values.api = api

// --scenes: load and check the declarative scenes file first; --check stops there.
let declarative = null
if (values.scenes) {
  const file = resolve(expandHome(values.scenes))
  const def = (await import(`${pathToFileURL(file).href}?t=${Date.now()}`)).default
  const resolvePath = (path) => resolve(dirname(file), expandHome(String(path)))
  const report = validateScenes(def)
  if (!report.errors.length) {
    try {
      const cache = values.out ? join(resolve(expandHome(values.out)), 'template.json') : null
      if (cache) mkdirSync(dirname(cache), { recursive: true })
      const row = await loadTemplate(def.template, {
        source: values['template-source'],
        cache,
        refresh: values['refresh-template'],
        clientDir: resolve(expandHome(values['client-dir'])),
      })
      // As /forms/create copies it: the row with the client's Hebrew content.
      const template = await localizeTemplate(row, { clientDir: resolve(expandHome(values['client-dir'])) })
      const fields = checkScenes(def, template.structure.properties, { resolvePath, exists: existsSync })
      report.errors.push(...fields.errors)
      report.warnings.push(...fields.warnings)
      // The plan the capture runs on: --plan, else seed.plan, else derived.
      report.plan = values.plan === undefined
        ? fields.plan
        : scenePlan(def, fields.properties || template.structure.properties, { errors: report.errors, warnings: report.warnings, override: values.plan })
      if (values.plan !== undefined && !PUBLIC_PLANS.includes(values.plan)) {
        report.errors.push(`--plan: ${JSON.stringify(values.plan)} is not a public plan (${PUBLIC_PLANS.join(', ')})${values.plan === 'enterprise' ? '; enterprise (ללא הגבלה) is never shown in a video' : ''}`)
      }
      if (values.pricing === 'off') report.errors.push('--pricing off: a template capture runs with pricing on, on a real plan (the plan badge and the plan gates are part of what it shows)')
      report.template = { slug: template.slug, source: template._source || null, content: template._content || null, localized: Boolean(template._localized), from: templateProvenance(template) }
      report.fields = (fields.properties || template.structure.properties)
        .filter((p) => !p.type.startsWith('nf-'))
        .map((p) => ({ id: p.id, name: p.name, type: p.type, required: Boolean(p.required) }))
    } catch (error) {
      report.errors.push(`template: ${error.message}`)
    }
  }
  if (values.json) console.log(JSON.stringify({ ok: !report.errors.length, ...report }, null, 2))
  else {
    for (const warning of report.warnings) console.warn(`  ! ${warning}`)
    for (const error of report.errors) console.error(`  ✘ ${error}`)
    if (report.template) console.log(`  template: ${report.template.from}`)
    if (report.plan) {
      const { plan, signed, seedCount, source } = report.plan
      const quota = signed ? `; signed documents ${signed.seeded} seeded + ${signed.live} sent of ${signed.limit} a month` : ''
      console.log(`  plan: ${plan} (${PLAN_LABELS[plan]}), ${source === 'derived' ? 'the lowest that shows the scenes' : `from ${source}`}: ${planReasons(report.plan)}${quota}${seedCount !== undefined ? ` (earlier responses lowered to ${seedCount} to keep the quota calm)` : ''}`)
    }
    if (!report.errors.length) console.log(`✔ ${file}: ${def.segments.length} segments, lines ${report.says.join(', ') || '(none)'}`)
  }
  if (report.errors.length) process.exit(1)
  if (values.check) process.exit(0)
  declarative = { file, def, resolvePath, plan: report.plan }
  values.raw = true
}

if (!values.out) throw new Error('--out <directory outside the repository> is required')
for (const url of [values.base, values.api]) {
  const host = new URL(url).hostname
  if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error(`Refusing to record against ${url}: local stacks only`)
}

const outRoot = resolve(expandHome(values.out))
const raw = values.raw ? { dpr: Number(values.dpr) } : null
if (raw && !(raw.dpr >= 1 && raw.dpr <= 4)) throw new Error(`--dpr must be between 1 and 4, got ${values.dpr}`)
const only = values.only ? new Set(values.only.split(',')) : null
// The headless screencast delivers frames at CSS size whatever the context's
// deviceScaleFactor; forcing the browser's scale makes them device pixels.
const browser = await chromium.launch(raw ? { args: [`--force-device-scale-factor=${raw.dpr}`] } : {})

// Fails fast, before anything is recorded, when the demo account cannot sign in.
// The login form stays disabled until the page is hydrated, which a loaded
// machine or a dev server's first compile can take a while to do.
async function signIn() {
  const context = await browser.newContext({ locale: 'he-IL' })
  const page = await context.newPage()
  try {
    await page.goto(`${values.base}/login`, { timeout: 120000 })
    const email = page.locator('fieldset:not([disabled]) input[type=email], fieldset:not([disabled]) input[name=email]').first()
    await email.waitFor({ state: 'visible', timeout: 120000 })
    await email.fill(values.email)
    await page.locator('fieldset:not([disabled]) input[type=password]').first().fill(values.password)
    await page.locator('button[type=submit]').first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 60000 }).catch(async () => {
      const alert = await page.locator('[role="alert"]').allInnerTexts().catch(() => [])
      throw new Error(`could not sign in as ${values.email} on ${values.base}${alert.length ? `: ${alert.join(' | ').slice(0, 200)}` : ''}`)
    })
    await wait(1000)
    return await context.storageState()
  } finally {
    await context.close()
  }
}

// Declarative scenes seed their demo account before signing in with it.
let seeded = null
let signedIn = null
if (declarative) {
  mkdirSync(outRoot, { recursive: true })
  const { def, resolvePath, plan } = declarative
  const common = { def, api: values.api, base: values.base, apiDir: resolve(expandHome(values['api-dir'])), clientDir: resolve(expandHome(values['client-dir'])), outDir: outRoot, email: values.email, password: values.password, php: values.php }
  // Earlier responses: --submissions, else the seed's, else as many as keep
  // the signed-document quota calm on the plan (requiredPlan).
  const submissions = values.submissions !== undefined ? Number(values.submissions) : plan.seedCount
  const keyExtra = { plan: plan.plan, submissions: submissions ?? null }
  if (values['reuse-seed']) seeded = await reusableSeed(outRoot, { base: values.base, api: values.api, def, keyExtra })
  if (seeded) {
    console.log(`▶ reusing the demo form ${seeded.url}`)
    // Every capture on the stack shares the demo account: its plan is set
    // again (the forms stay).
    const prepared = await prepareDemo({ ...common, plan: plan.plan, pricing: values.pricing === 'keep' ? 'keep' : 'on', reset: false, templateSource: values['template-source'] })
    seeded.tier = prepared.tier
    console.log(`  plan ${prepared.tier} (${PLAN_LABELS[prepared.tier] || prepared.tier})`)
  } else if (!values['no-seed']) {
    console.log(`▶ seeding ${def.template}`)
    const prepared = await prepareDemo({
      ...common,
      plan: plan.plan,
      pricing: values.pricing === 'keep' ? 'keep' : 'on',
      templateSource: values['template-source'],
      refreshTemplate: values['refresh-template'],
    })
    console.log(`  account ${values.email} (${prepared.owner}), workspace "${prepared.workspace?.name}", plan ${prepared.tier} (${PLAN_LABELS[prepared.tier] || prepared.tier})`)
    signedIn = await signIn()
    seeded = await seedForm({
      ...common,
      browser,
      storageState: signedIn,
      submissions,
      keyExtra,
      resolvePath,
      prepared,
    })
    console.log(`  form ${seeded.url} with ${seeded.submissions.length} earlier responses → ${join(outRoot, 'seed.json')}`)
  } else if (existsSync(join(outRoot, 'seed.json'))) {
    seeded = JSON.parse(readFileSync(join(outRoot, 'seed.json'), 'utf8'))
  }
  // The steps again, against the form the scenes will really show.
  if (seeded?.form?.properties) {
    const live = checkScenes(def, seeded.form.properties, { resolvePath, exists: existsSync, customised: true })
    for (const warning of live.warnings) console.warn(`  ! ${warning}`)
    // The created form may need more than the catalog row said (a branch's
    // template edits): never show it on a plan that lacks what it uses.
    if (PUBLIC_PLANS.indexOf(live.plan.plan) > PUBLIC_PLANS.indexOf(plan.plan)) {
      live.errors.push(`plan: the created form needs ${live.plan.plan}, the capture was prepared on ${plan.plan}: ${planReasons(live.plan)}`)
    }
    if (seeded.tier && seeded.tier !== plan.plan) live.errors.push(`plan: the demo workspace is on ${seeded.tier}, not ${plan.plan} (re-seed without --reuse-seed)`)
    if (live.errors.length) {
      for (const error of live.errors) console.error(`  ✘ ${error}`)
      await browser.close()
      throw new Error('the scenes do not match the seeded form (above); fix plan/scenes.mjs or the template')
    }
  }
  if (values['seed-only']) {
    await browser.close()
    process.exit(0)
  }
}

const storageState = signedIn || await signIn()
const env = { base: values.base, api: values.api, apiLog: resolve(values['api-log']), storageState, browser }

// A page of a downloaded PDF (the first unless `page` says: a number or
// 'last'), as an image on a card.
function renderPdfPage(pdf, { page = 1 } = {}) {
  const n = page === 'last' ? pdfInfo(pdf).pages : Math.max(1, Number(page) || 1)
  const prefix = pdf.replace(/\.pdf$/, '-page')
  const result = spawnSync('pdftoppm', ['-r', '120', '-png', '-f', String(n), '-l', String(n), '-singlefile', pdf, prefix])
  if (result.status !== 0) throw new Error(`pdftoppm failed: ${result.stderr}`)
  const png = readFileSync(`${prefix}.png`).toString('base64')
  return pdfCardHtml({ baseUrl: values.base, image: `data:image/png;base64,${png}` })
}

// Raw mode: every page in print resolution (pdf-page-<n>.png) instead of a
// card; the still is the page asked for.
function savePdfPages(pdf, dir, { page = 1 } = {}) {
  const pages = rasterizePages(pdf, dir)
  if (!pages.length) throw new Error(`${pdf}: no pages`)
  const n = page === 'last' ? pages.length : Math.min(pages.length, Math.max(1, Number(page) || 1))
  return { file: pages[n - 1], page: n, pages }
}

async function recordRaw(scene, dir, recorder, extra = {}) {
  for (const name of readdirSync(dir)) if (/^(seg-\d+\.(mp4|png)|thumb\.png|pdf-page(-\d+)?\.png|response\.pdf|pdf-\d+\.pdf|segments\.json)$/.test(name)) rmSync(join(dir, name))
  const shared = {}
  if (scene.setup) {
    const context = await browser.newContext({ storageState, locale: 'he-IL', viewport: { width: 1280, height: 900 } })
    try {
      await scene.setup({ ...env, page: await context.newPage() }, shared)
    } finally {
      await context.close()
    }
  }
  const stills = []
  for (const part of scene.parts({ ...env, ...extra.env, outDir: dir }, shared)) {
    if (part.kind === 'card') {
      // Only the PDF card shows product output; it becomes a still to compose.
      let saved = null
      if (typeof part.html === 'function') await part.html({ renderPdfPage: (pdf, options) => { saved = savePdfPages(pdf, dir, options); return '' } })
      if (saved) stills.push({ ...saved, afterSegment: recorder.clips.length, seconds: part.seconds, chapter: part.chapter || null, cues: part.cues || [] })
      continue
    }
    await recorder.segment(part.kind, part)
  }
  if (shared.thumbnailShot) writeFileSync(join(dir, 'thumb.png'), shared.thumbnailShot)
  rmSync(join(dir, 'work'), { recursive: true, force: true })
  if (values['work-dir']) rmSync(workDirOf(dir), { recursive: true, force: true })
  writeFileSync(join(dir, 'segments.json'), `${JSON.stringify({
    slug: scene.slug,
    title: scene.title,
    subtitle: scene.subtitle,
    closing: scene.closing,
    ...extra.meta,
    recordedAt: new Date().toISOString(),
    thumbnail: shared.thumbnailShot ? 'thumb.png' : null,
    thumbnailPortrait: shared.thumbnailShot ? shared.thumbnailPortrait === true : undefined,
    segments: recorder.clips,
    stills,
  }, null, 2)}\n`)
  // Smoothness is judged on the encoded file, frame by frame (the template
  // video kit's capture validation); the screencast's delivery rate over whole
  // step windows says little, so it is not printed here.
  const summary = recorder.clips.map((clip) => `${clip.file} ${clip.kind} ${clip.width}x${clip.height} ${clip.duration}s`).join(', ')
  console.log(`✔ ${scene.slug}: ${summary}`)
}

const workDirOf = (dir) => (values['work-dir'] ? resolve(expandHome(values['work-dir'])) : join(dir, 'work'))

function newRecorder(dir) {
  return new Recorder({
    browser,
    baseUrl: values.base,
    outDir: join(dir, 'work'),
    workDir: workDirOf(dir),
    storageState,
    hide: ['[aria-label="עזרה ויצירת קשר"]'],
    // Creation methods that are unavailable only because the local stack
    // has no AI provider key; production offers them.
    remove: ['[data-testid="create-method-ai"]:disabled', '[data-testid="create-method-document"]:disabled'],
    raw,
  })
}

const failed = []
try {
  if (declarative) {
    // One template: the scenes file's capture goes straight into --out.
    const { def, file, resolvePath, plan } = declarative
    const scene = compileScenes(def, { resolvePath })
    console.log(`▶ ${scene.slug}`)
    try {
      await recordRaw(scene, outRoot, newRecorder(outRoot), {
        env: { form: seeded?.form, respondentRow: seeded?.submissions?.length ?? 0 },
        meta: {
          declarative: true,
          template: def.template,
          scenes: file,
          form: seeded?.form ? { id: seeded.form.id, slug: seeded.form.slug, title: seeded.form.title, url: seeded.url } : null,
          plan: seeded?.tier ? { tier: seeded.tier, label: PLAN_LABELS[seeded.tier] || null, source: plan?.source ?? null, reasons: plan?.reasons ?? [], signed: plan?.signed ?? null } : (seeded?.plan ?? null),
          templateSource: seeded?.templateSource ?? null,
          stack: { base: values.base, api: values.api },
          ...(values.meta ? { capture: JSON.parse(readFileSync(resolve(expandHome(values.meta)), 'utf8')) } : {}),
        },
      })
    } catch (error) {
      console.error(`✘ ${scene.slug}: ${error.message}`)
      console.error(`  the failed segment left ${workDirOf(outRoot)}/seg-NN/error.png`)
      failed.push(scene.slug)
    }
  }
  for (const scene of declarative ? [] : scenes) {
    if (only && !only.has(scene.slug)) continue
    const dir = join(outRoot, scene.slug)
    mkdirSync(dir, { recursive: true })
    console.log(`▶ ${scene.slug}`)
    if (values.reset) {
      // A scene that films a first visit (newUser) asks the reset for a
      // brand-new account: first-run greetings back, the AI allowance unused.
      const resetEnv = scene.newUser ? { ...process.env, HOW_TO_NEW_USER: '1' } : process.env
      const reset = spawnSync('sh', ['-c', values.reset], { encoding: 'utf8', env: resetEnv })
      if (reset.status !== 0) throw new Error(`reset failed: ${reset.stderr}`)
      console.log(reset.stdout.trim().split('\n').at(-1))
    }
    const recorder = newRecorder(dir)
    if (raw) {
      // One broken scene should not cost the others; it is reported at the end.
      try {
        await recordRaw(scene, dir, recorder)
      } catch (error) {
        console.error(`✘ ${scene.slug}: ${error.message}`)
        failed.push(scene.slug)
      }
      continue
    }

    await recorder.card({
      html: titleCardHtml({ baseUrl: values.base, title: scene.title, subtitle: scene.subtitle }),
      seconds: 3,
      cues: [scene.title],
    })
    const shared = {}
    if (scene.setup) {
      const context = await browser.newContext({ storageState, locale: 'he-IL', viewport: { width: 1280, height: 900 } })
      try {
        await scene.setup({ ...env, page: await context.newPage() }, shared)
      } finally {
        await context.close()
      }
    }
    for (const part of scene.parts({ ...env, outDir: dir }, shared)) {
      if (part.kind === 'card') {
        const html = typeof part.html === 'function' ? await part.html({ renderPdfPage }) : part.html
        await recorder.card({ ...part, html })
      } else {
        await recorder.segment(part.kind, part)
      }
    }
    await recorder.card({
      html: titleCardHtml({ baseUrl: values.base, title: scene.closing.title, subtitle: scene.closing.subtitle }),
      seconds: 3.5,
      cues: [scene.closing.cue],
    })

    const timeline = recorder.finish(join(dir, `${scene.slug}.mp4`))
    writeFileSync(join(dir, `${scene.slug}.he.vtt`), toVtt(timeline.cues))

    if (shared.thumbnailShot) {
      await recorder.renderHtml(join(dir, `${scene.slug}.jpg`), thumbnailHtml({
        baseUrl: values.base,
        headline: scene.thumbnail.headline,
        accent: scene.thumbnail.accent,
        shot: `data:image/jpeg;base64,${shared.thumbnailShot.toString('base64')}`,
        portrait: shared.thumbnailPortrait === true,
      }), { type: 'jpeg' })
    }

    writeFileSync(join(dir, 'timeline.json'), `${JSON.stringify({
      slug: scene.slug,
      recordedAt: new Date().toISOString(),
      duration: timeline.duration,
      chapters: timeline.chapters,
      cues: timeline.cues,
    }, null, 2)}\n`)
    console.log(`✔ ${scene.slug}: ${timeline.duration}s, ${timeline.cues.length} cues, ${timeline.chapters.length} chapters`)
  }
} finally {
  await browser.close()
}

if (failed.length) {
  console.error(`Failed: ${failed.join(',')}`)
  process.exitCode = 1
}
