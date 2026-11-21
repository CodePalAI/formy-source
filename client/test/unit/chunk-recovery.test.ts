import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { reactive } from 'vue'

const root = resolve(__dirname, '../..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

// The unit project runs in node, which has neither window nor sessionStorage.
const store = new Map<string, string>()
const sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
}
const location = { pathname: '/', search: '', hash: '' }
vi.stubGlobal('window', { sessionStorage, location })

const PERSON = {
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  webdriver: false,
}
const GOOGLEBOT = {
  userAgent: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.122 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  webdriver: false,
}

type Hook = (...args: any[]) => any

/** The Nuxt app the plugin is handed, reduced to what it touches. */
const current = vi.hoisted(() => ({ app: null as any, head: null as any }))

vi.stubGlobal('defineNuxtPlugin', (plugin: unknown) => plugin)
vi.mock('#app', () => ({
  reloadNuxtApp: vi.fn(),
  tryUseNuxtApp: vi.fn(() => current.app),
  injectHead: vi.fn(() => current.head),
  // Nuxt's clearError resets the error synchronously when there is no redirect.
  clearError: vi.fn(async () => {
    current.app.payload.error = undefined
  }),
}))

// The mount watchdog keeps its own time; here it is driven by hand.
const watchdog = vi.hoisted(() => ({
  onStall: null as null | ((evidence: Record<string, unknown>) => void),
  start: null as any,
  stop: null as any,
  report: null as any,
  showNotice: null as any,
  removeNotice: null as any,
}))
vi.mock('~/lib/browser/mount-watchdog.js', () => {
  watchdog.stop = vi.fn()
  watchdog.start = vi.fn(({ onStall }) => {
    watchdog.onStall = onStall
    return { stop: watchdog.stop }
  })
  watchdog.report = vi.fn(() => Promise.resolve(true))
  return { startMountWatchdog: watchdog.start, reportPageNotMounted: watchdog.report }
})
vi.mock('~/lib/browser/stalled-page-notice.js', () => {
  watchdog.showNotice = vi.fn()
  watchdog.removeNotice = vi.fn()
  return { showStalledPageNotice: watchdog.showNotice, removeStalledPageNotice: watchdog.removeNotice }
})

const { reloadNuxtApp } = await import('#app')

const {
  default: errorHandlerPlugin,
  isChunkLoadError,
  reloadAlreadyFailedFor,
  recoveryStateFor,
  markRecoveryAttempt,
  resetExhaustedReportingForTests,
  MAX_AUTOMATIC_RELOADS,
} = (await import('../../plugins/0.error-handler.client.js')) as any

/** What a reloaded document finds on record: `attempts` reloads, spent by documents that are gone. */
const spentReloads = (path: string, attempts: number, at = Date.now()) =>
  JSON.stringify({ path, at, doc: 'a-previous-document', attempts })

/** Points the stubbed browser at a URL, the way a visitor arrives at it. */
const visit = (url: string) => {
  const parsed = new URL(url, 'https://formy.co.il')
  location.pathname = parsed.pathname
  location.search = parsed.search
  location.hash = parsed.hash
}

/**
 * A fresh document: the Nuxt app, its router and its head, wired the way the
 * plugin finds them. Object-form plugin hooks are registered before any plugin
 * runs, so they are callable before `setup`.
 */
const startDocument = ({ serverRendered = true } = {}) => {
  const routerErrorHandlers: Hook[] = []
  const appHooks: Record<string, Hook[]> = {}
  // nuxt:head's own guard, already unpaused by an `app:error` flush.
  const domBeforeRender: Hook[] = [(ctx: { shouldRender: boolean }) => { ctx.shouldRender = true }]
  const app: any = {
    payload: reactive({ error: undefined as unknown, serverRendered }),
    $router: {
      onError: (fn: Hook) => void routerErrorHandlers.push(fn),
      beforeResolve: vi.fn(),
    },
    $config: { app: { baseURL: '/' } },
    hook: (name: string, fn: Hook) => void (appHooks[name] ||= []).push(fn),
    runWithContext: (fn: () => unknown) => fn(),
  }
  current.app = app
  current.head = { hooks: { hook: (name: string, fn: Hook) => name === 'dom:beforeRender' && domBeforeRender.push(fn) } }

  const plugin = errorHandlerPlugin
  return {
    app,
    setup: () => plugin.setup(app),
    hooks: plugin.hooks as Record<string, Hook>,
    /** What `vite:preloadError` turns into: Nuxt calls this for every failed dynamic import. */
    chunkFailed: (error: Error) => plugin.hooks['app:chunkError']({ error }),
    /** Nuxt's `showError`: the `app:error` hook, then the error page's state. */
    showError: (error: Error) => {
      plugin.hooks['app:error'](error)
      app.payload.error ||= Object.assign(new Error(error.message), { cause: error, statusCode: 500, fatal: false })
    },
    navigationFailed: (error: Error, fullPath: string) => routerErrorHandlers.forEach((fn) => fn(error, { fullPath })),
    /** Whether unhead would write the head to the DOM now. */
    headWouldRender: () => {
      const ctx = { shouldRender: true }
      domBeforeRender.forEach((fn) => fn(ctx))
      return ctx.shouldRender
    },
    appHooks,
  }
}

const recoveryFlag = () =>
  (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed

const chunkError = () => new Error('Failed to fetch dynamically imported module: /_nuxt/a.js')

describe('chunk load error detection', () => {
  it.each([
    'Failed to fetch dynamically imported module: /x.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Loading chunk 42 failed.',
    'Expected a JavaScript module script but the server responded with a MIME type of "text/html". Strict MIME type checking is not a valid JavaScript MIME type.',
  ])('recognises %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true)
  })

  it('does not treat an ordinary error as a chunk failure', () => {
    expect(isChunkLoadError(new Error('Request failed with status 500'))).toBe(false)
    expect(isChunkLoadError(null)).toBe(false)
    expect(isChunkLoadError(undefined)).toBe(false)
  })

  it('leaves a failed CSS preload alone', () => {
    // Vite still resolves the module after a stylesheet preload fails, so
    // reloading would throw away unsaved builder state for a working app.
    expect(isChunkLoadError(new Error('Unable to preload CSS for /x.css'))).toBe(false)
  })
})

describe('reload budget', () => {
  beforeEach(() => {
    store.clear()
    delete (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed
  })

  it('permits the first reload for a path', () => {
    expect(reloadAlreadyFailedFor('/forms/abc')).toBe(false)
  })

  it('refuses a second reload for a path already reloaded', () => {
    sessionStorage.setItem(
      'formy:chunk-recovery',
      JSON.stringify({ path: '/forms/abc', at: Date.now() }),
    )
    expect(reloadAlreadyFailedFor('/forms/abc')).toBe(true)
  })

  it('scopes the budget to one path', () => {
    sessionStorage.setItem(
      'formy:chunk-recovery',
      JSON.stringify({ path: '/forms/abc', at: Date.now() }),
    )
    expect(reloadAlreadyFailedFor('/forms/other')).toBe(false)
  })

  it('lets the budget expire so a later unrelated failure still recovers', () => {
    sessionStorage.setItem(
      'formy:chunk-recovery',
      JSON.stringify({ path: '/forms/abc', at: Date.now() - 10 * 60_000 }),
    )
    expect(reloadAlreadyFailedFor('/forms/abc')).toBe(false)
  })

  it('survives unreadable storage rather than refusing to recover', () => {
    sessionStorage.setItem('formy:chunk-recovery', 'not json{{')
    expect(reloadAlreadyFailedFor('/forms/abc')).toBe(false)
  })
})

// A stale page fails every chunk it still has to fetch, not just one: link
// prefetching warms each in-viewport link, so one doomed load fires a burst of
// failures in the same tick. Before the attempt carried the id of the document
// that made it, the first failure scheduled the reload and every later one in
// that same burst was filed as "a reload was already spent and did not help" —
// which is why every chunk error reaching Sentry was tagged `exhausted`, and
// why they arrived in same-second clusters from pages that had never reloaded.
describe('a burst of failures from one stale page load', () => {
  beforeEach(() => {
    store.clear()
    delete (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed
  })

  it('treats the rest of the burst as pending, not as a failed recovery', () => {
    expect(recoveryStateFor('/templates/x')).toBe('fresh')
    markRecoveryAttempt('/templates/x')
    // Same document, reload scheduled but not yet landed.
    expect(recoveryStateFor('/templates/x')).toBe('pending')
    expect(reloadAlreadyFailedFor('/templates/x')).toBe(false)
  })

  it('reloads once more when a chunk fails again after the first reload landed', () => {
    // A reload re-executes the bundle, so the new document has a new id. An
    // attempt from an *earlier* document means a reload did not help this
    // time; a network that drops requests usually lets the next one through.
    sessionStorage.setItem('formy:chunk-recovery', spentReloads('/templates/x', 1))
    expect(recoveryStateFor('/templates/x')).toBe('retry')
    expect(reloadAlreadyFailedFor('/templates/x')).toBe(false)
  })

  it('counts an attempt from before the reload count as the first reload', () => {
    sessionStorage.setItem(
      'formy:chunk-recovery',
      JSON.stringify({ path: '/templates/x', at: Date.now(), doc: 'a-previous-document' }),
    )
    expect(recoveryStateFor('/templates/x')).toBe('retry')
  })

  it('still reports a chunk that fails again after every automatic reload was spent', () => {
    expect(MAX_AUTOMATIC_RELOADS).toBe(2)
    sessionStorage.setItem('formy:chunk-recovery', spentReloads('/templates/x', 2))
    expect(recoveryStateFor('/templates/x')).toBe('exhausted')
    expect(reloadAlreadyFailedFor('/templates/x')).toBe(true)
  })

  it('counts an attempt written before this field as already spent', () => {
    sessionStorage.setItem(
      'formy:chunk-recovery',
      JSON.stringify({ path: '/templates/x', at: Date.now() }),
    )
    expect(recoveryStateFor('/templates/x')).toBe('exhausted')
  })

  it('lets the window expire so a later stale-deploy burst recovers again', () => {
    // Age this document's own attempt past the window without faking timers:
    // mark it, then rewrite the timestamp while keeping the real document id.
    markRecoveryAttempt('/templates/x')
    const aged = JSON.parse(sessionStorage.getItem('formy:chunk-recovery') as string)
    sessionStorage.setItem(
      'formy:chunk-recovery',
      JSON.stringify({ ...aged, at: Date.now() - 10 * 60_000 }),
    )
    expect(recoveryStateFor('/templates/x')).toBe('fresh')
  })

  it('keeps a whole cycle inside the window, a stalled page included', () => {
    // The mount watchdog waits 30-60 s per page load before it reloads, so
    // three stalled loads still read as one cycle and stop after two reloads.
    sessionStorage.setItem('formy:chunk-recovery', spentReloads('/templates/x', 2, Date.now() - 3 * 60_000))
    expect(recoveryStateFor('/templates/x')).toBe('exhausted')
  })
})

describe('reporting contract', () => {
  const sentry = read('sentry.client.config.ts')
  const errorPage = read('error.vue')

  it('reports a chunk error that a reload could not fix', () => {
    // Dropping every chunk error meant the only one worth knowing about --
    // a chunk that genuinely is not being served -- was never reported.
    expect(sentry).toContain('__formyChunkRecoveryFailed')
    expect(sentry).toContain("chunk_recovery: 'exhausted'")
  })

  it('still drops the ordinary stale-deploy chunk error', () => {
    expect(sentry).toContain("allValues.includes('Loading chunk')")
    expect(sentry).toMatch(/chunk_recovery[\s\S]{0,400}return null/)
  })

  it('offers a way out instead of only sending the visitor home', () => {
    expect(errorPage).toContain('reloadFromScratch')
    expect(errorPage).toContain('errors.chunk_failure_retry')
    expect(errorPage).toContain('isChunkFailure')
  })

  it('clears the reload guard on an explicit tap, since a tap is not a loop', () => {
    expect(errorPage).toContain("removeItem('formy:chunk-recovery')")
    expect(errorPage).toContain("removeItem('nuxt:reload')")
  })

  it('gives the retry button a thumb-sized target', () => {
    expect(errorPage).toContain('min-h-12 w-full justify-center sm:w-auto')
  })

  it('tells a respondent their typing is kept, and the retry keeps it', () => {
    expect(errorPage).toMatch(/answersKept\.value = isChunkFailure\.value && hasKeptAnswers\(\)/)
    expect(errorPage).toContain("t('errors.chunk_failure_answers_kept')")
    // The retry clears only the reload guards, never the kept answers.
    expect(errorPage).not.toContain('formy:typed-before-load')
    expect(errorPage).not.toMatch(/sessionStorage\??\.clear\(/)
  })
})

describe('the public form takes back what was typed before its code loaded', () => {
  const completeForm = read('components/open/forms/OpenCompleteForm.vue')

  it('reads the fields before hydration writes the form state over them, and adopts once mounted', () => {
    expect(completeForm).toMatch(
      /onBeforeMount\(\(\) => \{\s*if \(!isLivePublicForm\.value\) return[\s\S]{0,300}typedBeforeLoad = \{ \.\.\.takeKeptAnswers\(\), \.\.\.typedHere \}/,
    )
    expect(completeForm).toMatch(/nuxtApp\?\.isHydrating \? typedAnswersFor\(formFields\(\)\) : \{\}/)
    expect(completeForm).toMatch(
      /onMounted\(\(\) => \{\s*if \(!typedBeforeLoad\) return\s*adoptTypedAnswers\(formFields\(\), formManager\.form, typedBeforeLoad, answersBefore\)/,
    )
  })

  it('never stops the form from mounting: no config yet, or no Nuxt app, keeps nothing', () => {
    expect(completeForm).toContain('const nuxtApp = tryUseNuxtApp()')
    expect(completeForm).toContain('const formFields = () => formManager.config?.value?.properties')
  })

  it.each(['OpenForm.vue', 'OpenFormFocused.vue'])('%s marks only a live auto-save form as keeping answers', (file) => {
    const source = read(`components/open/forms/${file}`)
    expect(source).toContain(":data-keeps-answers=\"keepsAnswers ? '' : undefined\"")
    expect(source).toContain('const keepsAnswers = computed(() => props.formManager.mode?.value === FormMode.LIVE && form.value?.auto_save === true)')
  })
})

describe('error page indexing', () => {
  const errorPage = read('error.vue')

  // The behaviour itself is rendered in opn-seo-meta.test.ts; this pins where
  // the flag comes from, which that harness has to pass in.
  it('noindexes only error responses the server sent', () => {
    expect(errorPage).toMatch(/useState\('formy:server-error-response',\s*\(\)\s*=>\s*import\.meta\.server\)/)
    expect(errorPage).toMatch(/noindex:\s*isServerErrorResponse/)
    expect(errorPage).not.toMatch(/robots:\s*['"]noindex/)
  })

  it('forgets a dismissed server error so a later browser error is not noindexed', () => {
    expect(errorPage).toMatch(/onBeforeUnmount\(\(\) => \{\s*isServerErrorResponse\.value = false/)
  })
})

describe('hebrew copy', () => {
  const he = JSON.parse(read('i18n/lang/he.json'))
  const en = JSON.parse(read('i18n/lang/en.json'))

  it.each(['chunk_failure_title', 'chunk_failure_body', 'chunk_failure_retry', 'chunk_failure_answers_kept'])(
    'has %s in both languages',
    (key) => {
      expect(he.errors[key]).toBeTruthy()
      expect(en.errors[key]).toBeTruthy()
      // No English leaking into the Hebrew build.
      expect(he.errors[key]).toMatch(/[\u0590-\u05FF]/)
    },
  )
})

describe('a page load that cannot recover reports itself once', () => {
  beforeEach(() => {
    store.clear()
    delete (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed
    resetExhaustedReportingForTests()
    vi.mocked(reloadNuxtApp).mockClear()
    vi.stubGlobal('navigator', PERSON)
    visit('/')
  })

  it('reloads once and reports nothing while the reload is still pending', () => {
    const doc = startDocument()
    doc.setup()

    doc.navigationFailed(chunkError(), '/')
    doc.navigationFailed(chunkError(), '/')
    doc.navigationFailed(chunkError(), '/')

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
    expect(recoveryFlag()).toBeUndefined()
  })

  it('raises the flag once per document and leaves lowering it to the report', () => {
    // What the reloaded document sees: the attempt is on record, written by a
    // document that is gone, and the same handful of chunks fail again.
    store.set('formy:chunk-recovery', spentReloads('/', MAX_AUTOMATIC_RELOADS))
    const doc = startDocument()
    doc.setup()

    doc.navigationFailed(chunkError(), '/')
    expect(recoveryFlag()).toBe(true)

    // The same failed navigation reaches recovery again through the app:error
    // hook and the error watcher, all before Sentry's own app:error handler
    // sends the report. Taking the flag down here would lose that report.
    doc.showError(chunkError())
    expect(recoveryFlag()).toBe(true)

    // beforeSend lowers the flag once it has sent the report, and the rest of
    // the burst does not raise it again.
    ;(globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed = false
    doc.navigationFailed(chunkError(), '/')
    doc.navigationFailed(chunkError(), '/')
    expect(recoveryFlag()).toBe(false)

    // Reloading has been proven not to work, so it is not tried again.
    expect(reloadNuxtApp).not.toHaveBeenCalled()
  })

  it('still reports the failure when only one chunk breaks', () => {
    store.set('formy:chunk-recovery', spentReloads('/', MAX_AUTOMATIC_RELOADS))
    const doc = startDocument()
    doc.setup()
    doc.navigationFailed(chunkError(), '/')

    expect(recoveryFlag()).toBe(true)
  })

  it('ignores an error that is not a chunk failure', () => {
    const doc = startDocument()
    doc.setup()

    doc.navigationFailed(new Error('Request failed with status 500'), '/')
    doc.showError(new Error('Request failed with status 500'))

    expect(reloadNuxtApp).not.toHaveBeenCalled()
    expect(recoveryFlag()).toBeUndefined()
  })
})

// Google recorded "Page with redirect" to the home page for URLs that answer
// 200: while the first navigation is resolving, `router.currentRoute` is the
// start location, whose fullPath is "/", and the old recovery reloaded there.
describe('a person whose page could not load its code', () => {
  beforeEach(() => {
    store.clear()
    delete (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed
    resetExhaustedReportingForTests()
    vi.mocked(reloadNuxtApp).mockClear()
    vi.stubGlobal('navigator', PERSON)
  })

  it('reloads the page they are on when the first navigation fails, never the home page', () => {
    visit('/templates/employee-benefits-enrollment-form-template?utm_source=x#faq')
    const doc = startDocument()
    // Nuxt's router plugin shows the error before any app plugin has run.
    const error = chunkError()
    doc.chunkFailed(error)
    doc.showError(error)
    doc.setup()

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
    // The bare pathname of the current page makes reloadNuxtApp reload in
    // place, which keeps the query and the hash.
    expect(reloadNuxtApp).toHaveBeenCalledWith({
      path: '/templates/employee-benefits-enrollment-form-template',
      persistState: true,
    })
    expect(JSON.parse(store.get('formy:chunk-recovery') as string).path).toBe(
      '/templates/employee-benefits-enrollment-form-template?utm_source=x',
    )
  })

  it('reloads at the current address when the error page is about to show after setup', () => {
    visit('/features/conversion-tracking')
    const doc = startDocument()
    doc.setup()
    doc.showError(chunkError())

    expect(reloadNuxtApp).toHaveBeenCalledWith({ path: '/features/conversion-tracking', persistState: true })
  })

  it('reloads at the current address when an earlier plugin could not load its code', () => {
    // A plugin that fails stops Nuxt from running the plugins after it, this
    // one's setup included. Its hooks are registered before any plugin runs.
    visit('/templates/types/donation_forms')
    const doc = startDocument()
    const error = new Error('Importing a module script failed.')
    doc.chunkFailed(error)
    doc.hooks['app:error'](error)

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
    expect(reloadNuxtApp).toHaveBeenCalledWith({ path: '/templates/types/donation_forms', persistState: true })
  })

  it('reloads at the target of a navigation that could not load its page', () => {
    visit('/')
    const doc = startDocument()
    doc.setup()
    doc.navigationFailed(chunkError(), '/templates/types/donation_forms?page=2')

    expect(reloadNuxtApp).toHaveBeenCalledWith({ path: '/templates/types/donation_forms?page=2', persistState: true })
  })

  it('keeps the app base path on the navigation target', () => {
    visit('/app/')
    const doc = startDocument()
    doc.app.$config.app.baseURL = '/app/'
    doc.setup()
    doc.navigationFailed(chunkError(), '/features/quote-acceptance')

    expect(reloadNuxtApp).toHaveBeenCalledWith({ path: '/app/features/quote-acceptance', persistState: true })
  })

  it('recognises a chunk failure Nuxt reported even when the wording is unfamiliar', () => {
    visit('/solutions/customer-feedback-survey')
    const doc = startDocument()
    doc.setup()
    const error = new Error('Something unusual about /_nuxt/a.js')
    doc.chunkFailed(error)
    doc.navigationFailed(error, '/solutions/customer-feedback-survey')

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
  })

  it('does not reload for a chunk nothing on the page was waiting for', () => {
    // A link prefetch that scrolled into view, or a lazy feature that failed
    // to load: optional, and the page is working.
    visit('/templates/customer-complaint-form-template')
    const doc = startDocument()
    doc.setup()
    doc.chunkFailed(chunkError())
    doc.chunkFailed(new Error('error loading dynamically imported module: /_nuxt/b.js'))

    expect(reloadNuxtApp).not.toHaveBeenCalled()
    expect(doc.app.payload.error).toBeUndefined()
    expect(recoveryFlag()).toBeUndefined()
    expect(store.has('formy:chunk-recovery')).toBe(false)
  })

  it('reloads only once for a failed navigation, which is the one reload Nuxt would have done', () => {
    visit('/features/google-drive-integration')
    const doc = startDocument()
    doc.setup()
    const error = chunkError()
    doc.chunkFailed(error)
    doc.navigationFailed(error, '/features/google-drive-integration')
    doc.showError(error)

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
  })

  it('does not reload while an MCP sign-in is handing off to its client', () => {
    visit('/settings/mcp/consent')
    const win = globalThis.window as Record<string, unknown>
    win.__formyMcpPrivate = true
    win.__formyMcpContinuing = true
    try {
      const doc = startDocument()
      doc.setup()
      doc.showError(chunkError())
      doc.navigationFailed(chunkError(), '/settings/mcp/consent')
      expect(reloadNuxtApp).not.toHaveBeenCalled()
    } finally {
      delete win.__formyMcpPrivate
      delete win.__formyMcpContinuing
    }
  })
})

// FORMY-PHP-35: a respondent behind a government office's proxy typed into the
// server-rendered form for 0.6s before its code failed to load twice, and the
// error page replaced the form and the typing with it.
describe('a respondent who typed while the page could not load its code', () => {
  const FORM_PATH = '/forms/legal-intake'
  const NAME = 'b071e0a2-34be-419f-9347-e0a0d02da10a'
  const EMAIL = '34e4f21f-bd58-4633-9d1f-0b7ea86214fc'
  const globals = globalThis as Record<string, unknown>

  /** The server-rendered form in the stubbed document, as typed into so far. */
  const typedForm = (answers: Record<string, string>, { keepsAnswers = true } = {}) => {
    const controls = Object.entries(answers).map(([name, value]) => ({
      tagName: 'INPUT', type: 'text', name, value, defaultValue: '',
    }))
    const form = { querySelectorAll: () => controls }
    globals.document = {
      querySelectorAll: (selector: string) =>
        keepsAnswers && selector === 'form[data-keeps-answers]' ? [form] : [],
    }
  }
  const kept = () => {
    const raw = store.get('formy:typed-before-load')
    return raw ? JSON.parse(raw) : null
  }

  beforeEach(() => {
    store.clear()
    delete (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed
    resetExhaustedReportingForTests()
    vi.mocked(reloadNuxtApp).mockClear()
    vi.stubGlobal('navigator', PERSON)
    // keepTypedAnswers reads the page the way a browser exposes it.
    globals.sessionStorage = sessionStorage
    globals.location = location
    visit(FORM_PATH)
  })

  afterEach(() => {
    delete globals.document
    delete globals.sessionStorage
    delete globals.location
  })

  it('keeps the typing before the reload, for the reloaded page to take back', () => {
    typedForm({ [NAME]: 'דנה כהן' })
    const doc = startDocument()
    const error = chunkError()
    doc.chunkFailed(error)
    doc.showError(error)
    doc.setup()

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
    expect(kept()).toMatchObject({ path: FORM_PATH, answers: { [NAME]: 'דנה כהן' } })
  })

  /** What the browser does with a reload: a new document, which has a new id. */
  const reloadLanded = () => {
    resetExhaustedReportingForTests()
    const attempt = JSON.parse(store.get('formy:chunk-recovery') as string)
    store.set('formy:chunk-recovery', JSON.stringify({ ...attempt, doc: 'a-previous-document' }))
  }

  it('keeps the typing from every copy when both reloads fail too and the error page takes over', () => {
    typedForm({ [NAME]: 'דנה כהן' })
    const first = startDocument()
    first.setup()
    first.showError(chunkError())
    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)

    // The reloaded copy: a new document, served the server's empty form, typed
    // into again, failing again. Nuxt's own guard would skip a reload to the
    // same page this soon, so the second one is forced past it.
    reloadLanded()
    typedForm({ [EMAIL]: 'dana@example.com' })
    const second = startDocument()
    second.setup()
    second.showError(chunkError())
    expect(reloadNuxtApp).toHaveBeenCalledTimes(2)
    expect(reloadNuxtApp).toHaveBeenLastCalledWith({ path: FORM_PATH, persistState: true, force: true })
    expect(recoveryFlag()).toBeUndefined()

    reloadLanded()
    typedForm({})
    const third = startDocument()
    third.setup()
    third.showError(chunkError())

    expect(reloadNuxtApp).toHaveBeenCalledTimes(2)
    expect(recoveryFlag()).toBe(true)
    expect(kept()).toMatchObject({
      path: FORM_PATH,
      answers: { [NAME]: 'דנה כהן', [EMAIL]: 'dana@example.com' },
    })
  })

  it('counts the second reload from the first, so the window covers the whole cycle', () => {
    typedForm({})
    const first = startDocument()
    first.setup()
    first.showError(chunkError())
    const firstAt = JSON.parse(store.get('formy:chunk-recovery') as string).at

    reloadLanded()
    const second = startDocument()
    second.setup()
    second.navigationFailed(chunkError(), FORM_PATH)

    expect(JSON.parse(store.get('formy:chunk-recovery') as string)).toMatchObject({
      path: FORM_PATH,
      at: firstAt,
      attempts: 2,
    })
  })

  it('keeps nothing from a form whose owner did not turn on auto-save', () => {
    typedForm({ [NAME]: 'דנה כהן' }, { keepsAnswers: false })
    const doc = startDocument()
    doc.setup()
    doc.showError(chunkError())

    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
    expect(kept()).toBeNull()
  })

  it('keeps nothing for a crawler, which is never reloaded', () => {
    vi.stubGlobal('navigator', GOOGLEBOT)
    typedForm({ [NAME]: 'דנה כהן' })
    const doc = startDocument()
    doc.setup()
    doc.showError(chunkError())

    expect(reloadNuxtApp).not.toHaveBeenCalled()
    expect(kept()).toBeNull()
  })
})

// Google indexes what its renderer ends up with. A reload there is a redirect
// and the error page is a noindex page, for URLs whose server HTML was fine.
describe('a crawler whose renderer missed a chunk', () => {
  beforeEach(() => {
    store.clear()
    delete (globalThis.window as Record<string, unknown>).__formyChunkRecoveryFailed
    resetExhaustedReportingForTests()
    vi.mocked(reloadNuxtApp).mockClear()
    vi.stubGlobal('navigator', GOOGLEBOT)
    visit('/templates/employee-benefits-enrollment-form-template')
  })

  const pending = (promise: unknown) =>
    Promise.race([promise, new Promise((done) => setTimeout(() => done('still pending'), 20))])

  it('keeps the server-rendered page when the first navigation cannot load its code', async () => {
    const doc = startDocument()
    const error = chunkError()
    doc.chunkFailed(error)
    doc.showError(error)
    doc.setup()

    expect(reloadNuxtApp).not.toHaveBeenCalled()
    // No error page...
    expect(doc.app.payload.error).toBeUndefined()
    // ...no error-page title or robots written over the server's head...
    expect(doc.headWouldRender()).toBe(false)
    // ...and no hydration against an app that could not resolve the page.
    await expect(pending(doc.hooks['app:beforeMount']())).resolves.toBe('still pending')
    expect(store.has('formy:chunk-recovery')).toBe(false)
    expect(recoveryFlag()).toBeUndefined()
  })

  it('drops a chunk error that would otherwise put up the error page after the app started', () => {
    const doc = startDocument()
    doc.setup()
    expect(doc.hooks['app:beforeMount']()).toBeUndefined()

    doc.showError(chunkError())
    doc.navigationFailed(chunkError(), '/features/conversion-tracking')

    expect(doc.app.payload.error).toBeUndefined()
    expect(reloadNuxtApp).not.toHaveBeenCalled()
    expect(doc.headWouldRender()).toBe(true)
  })

  it('leaves other errors to the error page', () => {
    const doc = startDocument()
    doc.setup()
    doc.hooks['app:beforeMount']()
    doc.showError(new Error('Request failed with status 500'))

    expect(doc.app.payload.error).toBeTruthy()
  })

  it('does not prefetch links just because they are on screen', () => {
    // Googlebot lays the page out in one very tall viewport, so every link on
    // it is "visible": dozens of chunks the page does not need.
    const doc = startDocument()
    doc.setup()

    expect(doc.app._observer).toBeDefined()
    const callback = vi.fn()
    const unobserve = doc.app._observer.observe({}, callback)
    expect(typeof unobserve).toBe('function')
    expect(callback).not.toHaveBeenCalled()
  })

  it('mounts normally when nothing failed', () => {
    const doc = startDocument()
    doc.setup()

    expect(doc.hooks['app:beforeMount']()).toBeUndefined()
    expect(doc.headWouldRender()).toBe(true)
  })

  it('treats a browser driven by automation the same way', async () => {
    vi.stubGlobal('navigator', { ...PERSON, webdriver: true })
    const doc = startDocument()
    const error = chunkError()
    doc.chunkFailed(error)
    doc.showError(error)
    doc.setup()

    expect(reloadNuxtApp).not.toHaveBeenCalled()
    expect(doc.app.payload.error).toBeUndefined()
    await expect(pending(doc.hooks['app:beforeMount']())).resolves.toBe('still pending')
  })

  it('still mounts a page the server did not render, since there is nothing to keep', () => {
    const doc = startDocument({ serverRendered: false })
    doc.showError(new Error('Request failed with status 500'))
    doc.setup()

    expect(doc.hooks['app:beforeMount']()).toBeUndefined()
  })
})

describe('wiring', () => {
  it('leaves route chunk errors to this plugin rather than a second reloader', () => {
    // 'manual' keeps app:chunkError but drops nuxt:chunk-reload, which would
    // otherwise reload on the same failure.
    expect(read('nuxt.config.ts')).toMatch(/emitRouteChunkError:\s*'manual'/)
  })

  it('relies on NuxtLink taking its visibility observer from the app', () => {
    // keepServerRenderedPage() swaps the observer to stop visibility prefetch
    // for crawlers; if Nuxt stops reading it from here, that silently stops.
    const nuxtLink = read('node_modules/nuxt/dist/app/components/nuxt-link.js')
    expect(nuxtLink).toContain('nuxtApp._observer')
  })
})

// FORMY-PHP-35: a respondent on a government network sat on a form whose code
// never finished arriving. Nothing failed, so nothing reloaded and nothing was
// reported; they were simply lost.
describe('a page whose code never finishes arriving', () => {
  const FORM_PATH = '/forms/legal-intake'
  const win = globalThis.window as Record<string, unknown>
  const flushReport = () => new Promise((done) => setTimeout(done, 0))
  const pageStarted = (doc: ReturnType<typeof startDocument>) =>
    (doc.appHooks['app:suspense:resolve'] || []).forEach((fn) => fn())
  const stall = (evidence: Record<string, unknown> = { visible_ms: 30_000 }) => watchdog.onStall?.(evidence)

  beforeEach(() => {
    store.clear()
    delete win.__formyChunkRecoveryFailed
    resetExhaustedReportingForTests()
    vi.mocked(reloadNuxtApp).mockClear()
    watchdog.start.mockClear()
    watchdog.stop.mockClear()
    watchdog.report.mockClear()
    watchdog.showNotice.mockClear()
    watchdog.removeNotice.mockClear()
    watchdog.onStall = null
    vi.stubGlobal('navigator', PERSON)
    visit(FORM_PATH)
  })

  afterEach(() => {
    delete win.top
    delete win.self
  })

  it('watches a server-rendered page a person is on', () => {
    startDocument().setup()
    expect(watchdog.start).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a crawler', () => vi.stubGlobal('navigator', GOOGLEBOT), {}],
    ['a page rendered only in the browser', () => {}, { serverRendered: false }],
    ['a form embedded in another site', () => { win.self = {}; win.top = {} }, {}],
  ])('does not watch %s', (_label, arrange, options) => {
    arrange()
    startDocument(options).setup()
    expect(watchdog.start).not.toHaveBeenCalled()
  })

  it('reports the stall and reloads the page in place, once the report has had its chance to leave', async () => {
    startDocument().setup()
    stall({ visible_ms: 30_000, chunks_loaded: 61 })

    expect(watchdog.report).toHaveBeenCalledWith('reloading', { visible_ms: 30_000, chunks_loaded: 61, reloads_spent: 0 })
    expect(reloadNuxtApp).not.toHaveBeenCalled()
    await flushReport()
    expect(reloadNuxtApp).toHaveBeenCalledWith({ path: FORM_PATH, persistState: true })
    expect(JSON.parse(store.get('formy:chunk-recovery') as string)).toMatchObject({ path: FORM_PATH, attempts: 1 })
  })

  it('spends the second reload on a copy that stalls too, forced past Nuxt\u2019s own guard', async () => {
    store.set('formy:chunk-recovery', spentReloads(FORM_PATH, 1))
    startDocument().setup()
    stall()

    expect(watchdog.report).toHaveBeenCalledWith('reloading', expect.objectContaining({ reloads_spent: 1 }))
    await flushReport()
    expect(reloadNuxtApp).toHaveBeenCalledWith({ path: FORM_PATH, persistState: true, force: true })
  })

  it('shares the budget with a broken chunk, and gives up visibly once it is spent', async () => {
    store.set('formy:chunk-recovery', spentReloads(FORM_PATH, MAX_AUTOMATIC_RELOADS))
    startDocument().setup()
    stall()
    await flushReport()

    expect(watchdog.report).toHaveBeenCalledWith('gave_up', expect.objectContaining({ reloads_spent: 2 }))
    expect(watchdog.showNotice).toHaveBeenCalledTimes(1)
    expect(reloadNuxtApp).not.toHaveBeenCalled()
    // A stall is not a chunk error: nothing for beforeSend to pass through.
    expect(recoveryFlag()).toBeUndefined()
  })

  it('stands down for good once the page has started', async () => {
    const doc = startDocument()
    doc.setup()
    pageStarted(doc)

    expect(watchdog.stop).toHaveBeenCalledTimes(1)
    expect(watchdog.removeNotice).toHaveBeenCalledTimes(1)
  })

  it('does not reload a page that started while the report was leaving', async () => {
    const doc = startDocument()
    doc.setup()
    stall()
    pageStarted(doc)
    await flushReport()

    expect(reloadNuxtApp).not.toHaveBeenCalled()
  })

  it('leaves a page alone that a broken chunk is already reloading', async () => {
    const doc = startDocument()
    doc.setup()
    doc.showError(chunkError())
    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)

    stall()
    await flushReport()
    expect(watchdog.report).not.toHaveBeenCalled()
    expect(reloadNuxtApp).toHaveBeenCalledTimes(1)
  })
})
