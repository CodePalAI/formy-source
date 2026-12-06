import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

/**
 * Guided tours — end-to-end wiring against a real DOM.
 *
 * `test/unit/guided-tours.test.ts` covers the pure helpers. This suite proves
 * the parts that only fail at runtime:
 *   - the dynamic `import('driver.js')` and its CSS actually resolve,
 *   - steps whose anchor is missing are dropped before the tour starts, so the
 *     counter never promises more screens than the user will see,
 *   - the progress text reaches driver.js with its own `{{current}}`/`{{total}}`
 *     tokens intact after passing through vue-i18n,
 *   - the worded skip control is present and ends the tour,
 *   - arrow keys read the right way round in RTL,
 *   - `onFinish` fires exactly once, on every exit path.
 */

const messages: Record<string, string> = {
  'dashboard.tour.progress': 'שלב {current} מתוך {total}',
  'dashboard.tour.next': 'הבא',
  'dashboard.tour.previous': 'הקודם',
  'dashboard.tour.done': 'סיום',
  'dashboard.tour.skip': 'דילוג על הסיור',
  'dashboard.tour.replay_hint': 'הסיור זמין כאן בכל עת, בתפריט המשתמש.',
  'editor.tour.progress': 'שלב {current} מתוך {total}',
  'editor.tour.next': 'הבא',
  'editor.tour.previous': 'הקודם',
  'editor.tour.done': 'סיום',
  'editor.tour.skip': 'דילוג על הסיור',
  'editor.tour.replay_hint': 'הסיור זמין כאן בכל עת, בתפריט העזרה.',
  'bulk_send.tour.progress': 'שלב {current} מתוך {total}',
  'bulk_send.tour.next': 'הבא',
  'bulk_send.tour.previous': 'הקודם',
  'bulk_send.tour.done': 'סיום',
  'bulk_send.tour.skip': 'דילוג על הסיור',
  'bulk_send.tour.replay_hint': 'הסיור זמין כאן בכל עת, בכפתור העזרה.',
}

/** jsdom reports a zero-size rect for everything, which the anchor filter
 *  treats as "not on screen". Give every anchor a real box. */
function giveAnchorsABox() {
  for (const el of Array.from(document.body.querySelectorAll('[data-tour], [data-tour-replay]'))) {
    ;(el as HTMLElement).getBoundingClientRect = () =>
      ({ x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 }) as DOMRect
  }
}

const locale = ref('he')

// `useAppDirection` is auto-imported inside the composable, so it resolves to
// the real implementation — RTL is therefore driven through the active locale
// rather than by stubbing the direction composable itself.
vi.stubGlobal('useI18n', () => ({
  locale,
  t: (key: string, params?: Record<string, unknown>) => {
    const template = messages[key] ?? key
    if (!params) return template
    return template.replace(/\{(\w+)\}/g, (_m, name) => String(params[name] ?? `{${name}}`))
  },
}))

/**
 * Render the tour anchors for a populated workspace: the forms list is on the
 * page, so the empty-state launchpad is not — exactly as in the real dashboard.
 */
function mountDashboard({ withInsights = true, empty = false } = {}) {
  document.body.innerHTML = `
    <button data-tour="create-form">create</button>
    <section data-tour="forms-toolbar">search + filters</section>
    ${empty ? '<div data-tour="quick-start">launchpad</div>' : '<div data-tour="forms-list">forms</div>'}
    ${withInsights ? '<button data-tour="insights-tab">insights</button>' : ''}
    <button data-tour-replay="dashboard">account</button>
  `
  giveAnchorsABox()
}

async function importComposable() {
  const { useDashboardTour } = await import('~/composables/useDashboardTour.js')
  return useDashboardTour
}

async function loadComposable() {
  return (await importComposable())()
}

const progressText = () => document.querySelector('.driver-popover-progress-text')?.textContent

describe('useDashboardTour', () => {
  beforeEach(() => {
    locale.value = 'he'
    document.body.innerHTML = ''
  })

  afterEach(async () => {
    // Tour state is a module-level singleton (there is only ever one tour on
    // screen), so a run left open would leak into the next test.
    const { stopTour } = await loadComposable()
    stopTour()
    document.body.innerHTML = ''
  })

  it('never auto-starts for staff impersonating the account', async () => {
    const globals = globalThis as unknown as Record<string, unknown>
    const original = globals.useAuthStore
    globals.useAuthStore = () => ({ isImpersonating: true })
    try {
      mountDashboard()
      const { startTour, isRunning } = await loadComposable()

      expect(await startTour({ auto: true })).toBe(false)
      expect(isRunning.value).toBe(false)
    } finally {
      globals.useAuthStore = original
    }
  })

  it('drives a tour over the anchors that are present', async () => {
    mountDashboard()
    const { startTour, isRunning } = await loadComposable()

    await startTour()

    expect(isRunning.value).toBe(true)
    const popover = document.querySelector('.driver-popover')
    expect(popover).not.toBeNull()
    expect(popover?.classList.contains('formy-tour-popover')).toBe(true)
    // First step is the element-less welcome screen.
    expect(document.querySelector('.driver-popover-title')?.textContent).toBe(
      'dashboard.tour.steps.welcome.title'
    )
  })

  it('hands driver.js a progress template with both counters intact', async () => {
    mountDashboard()
    const { startTour } = await loadComposable()

    await startTour()

    // vue-i18n resolved the wording; driver.js then substitutes the counters.
    // Six is the ceiling for a fully populated dashboard.
    expect(progressText()).toBe('שלב 1 מתוך 6')
  })

  it('does not give the invisible welcome-step placeholder popup-trigger semantics', async () => {
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()
    await vi.waitFor(() => {
      const placeholder = document.getElementById('driver-dummy-element')
      expect(placeholder).not.toBeNull()
      expect(placeholder?.getAttribute('aria-hidden')).toBe('true')
      expect(placeholder?.hasAttribute('aria-expanded')).toBe(false)
      expect(placeholder?.hasAttribute('aria-haspopup')).toBe(false)
      expect(placeholder?.hasAttribute('aria-controls')).toBe(false)
    })
  })

  it('keeps a brand-new workspace down to four steps', async () => {
    // Nothing to search, filter or analyse yet — those steps would be noise for
    // the exact user the tour exists to help.
    mountDashboard({ empty: true, withInsights: false })
    const { startTour } = await loadComposable()

    await startTour()

    expect(progressText()).toBe('שלב 1 מתוך 4')
  })

  it('drops steps whose anchor is not rendered', async () => {
    mountDashboard({ withInsights: false })
    const { startTour } = await loadComposable()

    await startTour()

    expect(progressText()).toBe('שלב 1 מתוך 5')
  })

  it('offers a worded skip control that ends the tour', async () => {
    // A bare ✕ is not a legible exit for a non-technical audience, and a tour
    // you cannot obviously leave is worse than no tour at all.
    mountDashboard()
    const onFinish = vi.fn()
    const { startTour, isRunning } = await loadComposable()

    await startTour({ onFinish })

    const skip = document.querySelector<HTMLElement>('.formy-tour-skip')
    expect(skip?.textContent).toBe('דילוג על הסיור')

    skip?.click()

    expect(isRunning.value).toBe(false)
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })

  it('mirrors the arrow keys so RTL users move forward with the left arrow', async () => {
    // driver.js hard-codes ArrowRight -> next, which walks a Hebrew reader
    // backwards through their own tour.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    expect(progressText()).toBe('שלב 1 מתוך 6')

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }))
    expect(progressText()).toBe('שלב 2 מתוך 6')

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }))
    expect(progressText()).toBe('שלב 1 מתוך 6')
  })

  it('records completion even when the user bails during the opening transition', async () => {
    // Regression guard: driver.js skips `onDestroyed` until its opening
    // transition has committed an active step. Relying on that hook alone meant
    // an early Esc left `dashboard_tour_completed_at` unset, so the tour came
    // back on every single visit.
    mountDashboard()
    const onFinish = vi.fn()
    const { startTour } = await loadComposable()

    await startTour({ onFinish })
    document.querySelector<HTMLElement>('.driver-popover-close-btn')?.click()

    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })

  it('lays the close button out beside the title, not on top of it', async () => {
    // driver.js absolutely positions the ✕ into the corner an RTL title starts
    // in. Making them flex siblings is what stops them colliding, so the
    // grouping itself is the fix and has to survive.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    const header = document.querySelector('.formy-tour-header')
    const title = document.querySelector('.driver-popover-title')
    const close = document.querySelector('.driver-popover-close-btn')

    expect(header).not.toBeNull()
    expect(title?.parentElement).toBe(header)
    expect(close?.parentElement).toBe(header)
    // Last in the row, so the browser resolves "the far end" per direction.
    expect(header?.lastElementChild).toBe(close)
  })

  it('regroups the header exactly once across steps', async () => {
    // `onPopoverRender` fires on every step against a reused popover, so an
    // unguarded wrap would nest a new header inside the last one each time.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 600))

    expect(document.querySelectorAll('.formy-tour-header')).toHaveLength(1)
  })

  it('illustrates the opening step and only the opening step', async () => {
    // Every other step highlights a real control, which is the picture.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    const media = document.querySelector('.formy-tour-media img')
    expect(media?.getAttribute('src')).toBe('/img/logo-96.png')
    // Decorative next to a heading that already names the screen.
    expect(media?.getAttribute('alt')).toBe('')

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 600))

    expect(document.querySelector('.formy-tour-media')).toBeNull()
  })

  it('focuses the dialog rather than the dismiss button', async () => {
    // driver.js focuses the first focusable element and its own DOM puts the ✕
    // first, so every step used to open with a focus ring on the way out. The
    // wrapper carries role="dialog" with the copy associated to it.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))

    const popover = document.querySelector('.driver-popover')
    expect(document.activeElement).toBe(popover)
    expect(popover?.getAttribute('role')).toBe('dialog')
  })

  /**
   * Click the dimmed backdrop the way a person does.
   *
   * driver.js draws it as an SVG cut-out and only recognises a click that lands
   * on the `<path>` itself, and it does not draw one at all until a step
   * highlights an element — so this advances past the element-less welcome
   * screen first and lets the opening transition settle.
   */
  async function clickBackdrop() {
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 600))

    const path = document.querySelector('.driver-overlay path')
    expect(path).not.toBeNull()
    path?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  }

  it('leaves the tour when the backdrop is clicked', async () => {
    // People reach for the backdrop expecting exactly this, and blocking it
    // reads as being trapped.
    mountDashboard()
    const onFinish = vi.fn()
    const { startTour, isRunning } = await loadComposable()

    await startTour({ onFinish })
    await clickBackdrop()

    expect(isRunning.value).toBe(false)
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })

  it('points at the replay control after a backdrop dismissal', async () => {
    // Vanishing silently teaches someone they just lost their onboarding for
    // good. The hint is the smallest reassurance that it is still there.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    await clickBackdrop()

    const hint = document.querySelector('.formy-tour-hint')
    expect(hint?.textContent).toBe(messages['dashboard.tour.replay_hint'])
    expect(hint?.getAttribute('role')).toBe('status')
    // Purely informational — it must never take focus or swallow a click.
    expect(
      document.querySelector<HTMLElement>('[data-tour-replay="dashboard"]')?.classList.contains(
        'formy-tour-hint-target'
      )
    ).toBe(true)
  })

  it('does not hint when the tour is closed deliberately', async () => {
    // Pressing "skip" or finishing is an informed exit; a nudge afterwards
    // would just be nagging.
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    document.querySelector<HTMLElement>('.formy-tour-skip')?.click()

    expect(document.querySelector('.formy-tour-hint')).toBeNull()
  })

  it('defers an automatic tour on a phone but still honours a replay', async () => {
    // Both screens collapse into tabbed layouts below `sm`, where half the
    // anchors sit behind a tab. Nothing is recorded, so the tour is still
    // waiting on a screen that can actually show it.
    mountDashboard()
    const original = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
    const onFinish = vi.fn()
    const { startTour, isRunning } = await loadComposable()

    try {
      expect(await startTour({ auto: true, onFinish })).toBe(false)
      expect(isRunning.value).toBe(false)
      expect(onFinish).not.toHaveBeenCalled()

      expect(await startTour()).toBe(true)
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: original, configurable: true })
    }
  })

  it('spaces out automatic tours but still honours a replay', async () => {
    // Someone new can cross all three tour-bearing screens in a couple of
    // minutes. Each tour is worth showing; two of them back to back is nagging.
    // `resetModules` on both sides keeps the cooldown clock this test winds
    // forward out of every other test's way.
    vi.resetModules()
    const t0 = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0)

    try {
      mountDashboard()
      const { startTour, stopTour } = await loadComposable()

      expect(await startTour({ auto: true })).toBe(true)
      stopTour()

      clock.mockReturnValue(t0 + 60_000)
      expect(await startTour({ auto: true })).toBe(false)
      // Nothing was recorded, so the deferred tour greets them next visit.
      expect(document.querySelector('.driver-popover')).toBeNull()

      // An explicit replay was asked for, so it never waits.
      expect(await startTour()).toBe(true)
      stopTour()

      clock.mockReturnValue(t0 + 6 * 60_000)
      expect(await startTour({ auto: true })).toBe(true)
      stopTour()
    } finally {
      clock.mockRestore()
      vi.resetModules()
    }
  })

  it('does not start when the dashboard has not painted', async () => {
    // No anchors at all: only the two element-less bookends would survive.
    const { startTour, isRunning } = await loadComposable()

    await startTour()

    expect(isRunning.value).toBe(false)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })

  it('never stacks two tours on top of each other', async () => {
    // The dashboard auto-starts the tour and the user menu can replay it. Those
    // are separate call sites, and two overlays at once would be unusable.
    mountDashboard()
    const first = await loadComposable()
    const second = await loadComposable()

    expect(await first.startTour()).toBe(true)
    expect(await second.startTour()).toBe(false)
    expect(document.querySelectorAll('.driver-popover')).toHaveLength(1)
  })

  it('calls onFinish once when the tour is closed', async () => {
    mountDashboard()
    const onFinish = vi.fn()
    const { startTour, stopTour, isRunning } = await loadComposable()

    await startTour({ onFinish })
    expect(onFinish).not.toHaveBeenCalled()

    stopTour()
    // Idempotent: a second destroy must not double-count the completion write.
    stopTour()

    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(isRunning.value).toBe(false)
  })

  it('mirrors popover alignment for the Hebrew RTL layout', async () => {
    mountDashboard()
    const { startTour } = await loadComposable()
    await startTour()

    // Step 2 anchors the create button with `align: 'end'`, which mirrors to
    // `start` in RTL. driver.js writes the resolved side/align onto the popover.
    document.querySelector<HTMLElement>('.driver-popover-next-btn')?.click()

    const popover = document.querySelector('.driver-popover')
    expect(popover?.className).toContain('driver-popover-side-bottom')
  })

  it('waits for the dashboard to paint before starting', async () => {
    // The first-visit auto-start fires while the page is still skeletons. It
    // observes the DOM rather than guessing with a fixed delay.
    const { startTour, isRunning } = await loadComposable()

    const started = startTour({ waitForAnchors: true })
    expect(isRunning.value).toBe(false)

    mountDashboard()

    expect(await started).toBe(true)
    expect(isRunning.value).toBe(true)
  })

  it('abandons a pending start when the page goes away', async () => {
    // Navigating off /home while the tour is still waiting for anchors must not
    // pop the overlay open on top of whatever the user opened next.
    const useDashboardTour = await importComposable()
    const scope = effectScope()
    const tour = scope.run(() => useDashboardTour())!

    const started = tour.startTour({ waitForAnchors: true })
    scope.stop()
    mountDashboard()

    expect(await started).toBe(false)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })
})

/**
 * Render the builder anchors. `blank` swaps the draggable field list for the
 * empty state, which carries the very same `data-tour="add-field"` anchor on
 * its own button; `mobile` drops the preview pane, which lives behind a tab,
 * and the AI assistant, which collapses into the navbar's overflow menu.
 */
function mountBuilder({ blank = false, mobile = false } = {}) {
  document.body.innerHTML = `
    ${blank
      ? '<button data-tour="add-field">add first</button>'
      : '<div data-tour="fields-list">fields</div><button data-tour="add-field">add</button>'}
    ${mobile ? '' : '<button data-tour="ai-chat">ai</button><div data-tour="preview">preview</div>'}
    <button data-tour="publish">publish</button>
  `
  giveAnchorsABox()
}

describe('useFormBuilderTour', () => {
  beforeEach(() => {
    locale.value = 'he'
    document.body.innerHTML = ''
  })

  afterEach(async () => {
    const { useFormBuilderTour } = await import('~/composables/useFormBuilderTour.js')
    useFormBuilderTour().stopTour()
    document.body.innerHTML = ''
  })

  const loadBuilderTour = async () => {
    const { useFormBuilderTour } = await import('~/composables/useFormBuilderTour.js')
    return useFormBuilderTour()
  }

  it('keeps a fully populated desktop editor to four steps, starting at "add"', async () => {
    // The builder is the densest screen in the product. The tour stays short.
    mountBuilder()
    const { startTour } = await loadBuilderTour()

    await startTour()

    expect(progressText()).toBe('שלב 1 מתוך 4')
    expect(document.querySelector('.driver-popover-title')?.textContent).toBe(
      'editor.tour.steps.add.title'
    )
  })

  it('gives a blank form the same four steps', async () => {
    mountBuilder({ blank: true })
    const { startTour } = await loadBuilderTour()

    await startTour()

    expect(progressText()).toBe('שלב 1 מתוך 4')
  })

  it('lands the add step on whichever add control the pane is showing', async () => {
    // Empty state and populated list expose the same anchor and are mutually
    // exclusive, so the tour needs no branching — but only if exactly one is
    // ever on the page.
    mountBuilder({ blank: true })
    expect(document.querySelectorAll('[data-tour="add-field"]')).toHaveLength(1)
    mountBuilder()
    expect(document.querySelectorAll('[data-tour="add-field"]')).toHaveLength(1)
  })

  it('drops the preview and assistant steps on a phone', async () => {
    mountBuilder({ mobile: true })
    const { startTour } = await loadBuilderTour()

    await startTour()

    expect(progressText()).toBe('שלב 1 מתוך 2')
  })

  it('does not start before the editor has painted', async () => {
    const { startTour, isRunning } = await loadBuilderTour()

    await startTour()

    expect(isRunning.value).toBe(false)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })

  it('shares one overlay with the dashboard tour', async () => {
    // Both tours run through the same module-level singleton, so a replay from
    // the builder can never stack on top of a dashboard tour still on screen.
    mountBuilder()
    const builder = await loadBuilderTour()
    const { useDashboardTour } = await import('~/composables/useDashboardTour.js')

    expect(await builder.startTour()).toBe(true)
    expect(await useDashboardTour().startTour()).toBe(false)
    expect(document.querySelectorAll('.driver-popover')).toHaveLength(1)
  })

  it('runs `prepare` before it measures a single anchor', async () => {
    // The builder auto-opens a scrim-backed field palette, and the anchor check
    // only measures an element's box — a control behind that scrim measures as
    // perfectly visible. `prepare` is where a screen closes its own overlays,
    // so it has to run first or it is pointless.
    const { startTour } = await loadBuilderTour()
    const prepare = vi.fn(() => {
      mountBuilder()
    })

    expect(await startTour({ prepare })).toBe(true)
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(progressText()).toBe('שלב 1 מתוך 4')
  })

  it('awaits an async `prepare`', async () => {
    const { startTour } = await loadBuilderTour()
    const prepare = vi.fn(async () => {
      await Promise.resolve()
      mountBuilder()
    })

    expect(await startTour({ prepare })).toBe(true)
    expect(progressText()).toBe('שלב 1 מתוך 4')
  })

  it('records completion when the user bails out early', async () => {
    mountBuilder()
    const onFinish = vi.fn()
    const { startTour } = await loadBuilderTour()

    await startTour({ onFinish })
    document.querySelector<HTMLElement>('.formy-tour-skip')?.click()

    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })
})

/**
 * The bulk send wizard, which is the reason the engine can move the screen at
 * all. Its second and third panels are `v-show`-hidden behind the first, so a
 * tour that only pointed at things would be a tour of the form picker.
 *
 * The fixture reproduces exactly that: every anchor is in the document, but
 * only the ones on the current panel have a box — which is all `v-show` does,
 * and all the anchor filter can see.
 */
const PANE_OF_ANCHOR: Record<string, number | null> = {
  'bulk-mode': 0,
  'bulk-forms': 0,
  'bulk-sources': 1,
  'bulk-review': 2,
  'bulk-cost': null,
}

describe('useBulkSendTour', () => {
  let pane = 0

  const applyPaneBoxes = () => {
    for (const el of Array.from(
      document.body.querySelectorAll<HTMLElement>('[data-tour], [data-tour-replay]')
    )) {
      const own = PANE_OF_ANCHOR[el.dataset.tour ?? '']
      const shown = own === null || own === undefined || own === pane
      el.getBoundingClientRect = () =>
        (shown
          ? { x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 40, width: 100, height: 40 }
          : { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }) as DOMRect
    }
  }

  const goToPane = vi.fn((next: number) => {
    pane = next
    applyPaneBoxes()
  })

  function mountWizard() {
    document.body.innerHTML = `
      <button data-tour-replay="bulk-send">help</button>
      <div data-tour="bulk-mode">mode</div>
      <section data-tour="bulk-forms">forms</section>
      <div data-tour="bulk-sources">sources</div>
      <section data-tour="bulk-review">review</section>
      <div data-tour="bulk-cost">cost</div>
    `
    applyPaneBoxes()
  }

  const loadWizardTour = async () => {
    const { useBulkSendTour } = await import('~/composables/useBulkSendTour.js')
    return useBulkSendTour(goToPane)
  }

  // A transition is a promise plus a `nextTick`, so the move lands a handful of
  // microtask turns after the click. Drained generously on purpose: asserting
  // on an exact number of turns would make every test here a tripwire for any
  // future link added to that chain.
  const settle = async () => {
    for (let i = 0; i < 6; i += 1) await nextTick()
  }

  const clickNext = async () => {
    document.querySelector<HTMLElement>('.driver-popover-next-btn')?.click()
    await settle()
  }

  const clickPrevious = async () => {
    document.querySelector<HTMLElement>('.driver-popover-prev-btn')?.click()
    await settle()
  }

  const stepTitle = () => document.querySelector('.driver-popover-title')?.textContent

  /**
   * Whether an anchor is genuinely on show right now.
   *
   * driver.js paints its stage over several animation frames and jsdom never
   * advances them, so `.driver-active-element` lags behind the step. What the
   * transition actually has to guarantee is this: by the time a step's popover
   * is up, the panel it describes is no longer hidden.
   */
  const onShow = (anchor: string) =>
    (document.querySelector(`[data-tour="${anchor}"]`)?.getBoundingClientRect().width ?? 0) > 0

  beforeEach(() => {
    locale.value = 'he'
    pane = 0
    goToPane.mockClear()
    document.body.innerHTML = ''
  })

  afterEach(async () => {
    const { stopTour } = await loadWizardTour()
    stopTour()
    document.body.innerHTML = ''
  })

  it('keeps all seven steps even though two panels are hidden', async () => {
    // The proof the presence probe is load-bearing. Judged on visibility alone
    // this tour would silently be four steps long, and the three that describe
    // what the wizard is going to ask for would be the ones missing.
    mountWizard()
    const { startTour } = await loadWizardTour()

    expect(await startTour()).toBe(true)
    expect(progressText()).toBe('שלב 1 מתוך 7')
  })

  it('flips the wizard to a panel before it highlights anything on it', async () => {
    mountWizard()
    const { startTour } = await loadWizardTour()
    await startTour()

    // welcome -> mode -> form, all on the first panel.
    await clickNext()
    await clickNext()
    expect(stepTitle()).toBe('bulk_send.tour.steps.form.title')
    expect(pane).toBe(0)
    expect(onShow('bulk-sources')).toBe(false)

    // ...and now onto a panel that was not on screen a moment ago.
    await clickNext()
    expect(pane).toBe(1)
    expect(progressText()).toBe('שלב 4 מתוך 7')
    expect(stepTitle()).toBe('bulk_send.tour.steps.recipients.title')
    expect(onShow('bulk-sources')).toBe(true)
  })

  it('brings the wizard back when the user steps backwards', async () => {
    // Going back matters more than going forward here: the panel a previous
    // step describes has been hidden again by the time it is asked for.
    mountWizard()
    const { startTour } = await loadWizardTour()
    await startTour()

    await clickNext()
    await clickNext()
    await clickNext()
    expect(pane).toBe(1)

    await clickPrevious()
    expect(pane).toBe(0)
    expect(stepTitle()).toBe('bulk_send.tour.steps.form.title')
    expect(onShow('bulk-forms')).toBe(true)
  })

  it('walks all the way to the cost rail on the last panel', async () => {
    mountWizard()
    const { startTour } = await loadWizardTour()
    await startTour()

    for (let i = 0; i < 5; i += 1) await clickNext()

    expect(pane).toBe(2)
    expect(progressText()).toBe('שלב 6 מתוך 7')
    expect(stepTitle()).toBe('bulk_send.tour.steps.cost.title')
    expect(onShow('bulk-review')).toBe(true)
  })

  it('mirrors the arrow keys through the same transitions in RTL', async () => {
    // A Hebrew keyboard user must not be able to outrun the wizard: skipping
    // the transition would highlight a panel that is not on screen.
    mountWizard()
    const { startTour } = await loadWizardTour()
    await startTour()

    for (let i = 0; i < 3; i += 1) {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }))
      await settle()
    }

    expect(pane).toBe(1)
    expect(stepTitle()).toBe('bulk_send.tour.steps.recipients.title')
    expect(onShow('bulk-sources')).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }))
    await settle()
    expect(pane).toBe(0)
  })

  it('survives the back arrow on the very first step', async () => {
    // driver.js destroys the tour when asked for step -1, and the RTL mirror
    // bypasses its own first-step guard. Onboarding must not be lost to a
    // stray arrow key.
    mountWizard()
    const { startTour, isRunning } = await loadWizardTour()
    await startTour()

    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true }))
    await settle()

    expect(isRunning.value).toBe(true)
    expect(progressText()).toBe('שלב 1 מתוך 7')
  })

  it('finishes on the last step instead of stepping off the end', async () => {
    mountWizard()
    const onFinish = vi.fn()
    const { startTour, isRunning } = await loadWizardTour()
    await startTour({ onFinish })

    for (let i = 0; i < 7; i += 1) await clickNext()

    expect(isRunning.value).toBe(false)
    expect(onFinish).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.driver-popover')).toBeNull()
  })

  it('keeps moving when a transition throws', async () => {
    // Next is the only way forward, so a page hook that blows up must not leave
    // someone behind a full-screen overlay with a button that has silently
    // stopped working. Landing on the wrong panel is recoverable; a frozen tour
    // traps the user until they find the ✕.
    mountWizard()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { startTour, isRunning } = await loadWizardTour()
    await startTour()

    await clickNext()
    await clickNext()

    goToPane.mockImplementationOnce(() => {
      throw new Error('the wizard fell over')
    })
    await clickNext()

    expect(isRunning.value).toBe(true)
    expect(progressText()).toBe('שלב 4 מתוך 7')
    expect(stepTitle()).toBe('bulk_send.tour.steps.recipients.title')
    expect(logged).toHaveBeenCalled()

    // And the next step, whose hook works again, puts the screen right.
    await clickNext()
    expect(pane).toBe(2)
    expect(onShow('bulk-review')).toBe(true)

    logged.mockRestore()
  })
})
