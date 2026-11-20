import { computed, nextTick, onScopeDispose, ref } from 'vue'

/**
 * Shared guided-tour engine (driver.js).
 *
 * Owns everything that is the same for every tour — the driver.js lifecycle,
 * RTL handling, the skip affordance, anchor resolution and completion — so an
 * individual tour is only a list of steps plus an i18n prefix. See
 * `useDashboardTour.js` and `useFormBuilderTour.js` for the two callers, and
 * `docs/front-end/guided-tours.mdx` for the reasoning.
 *
 * ## Anchoring contract
 *
 * Steps anchor to a dedicated `data-tour="…"` attribute, **not** `data-testid`.
 * Test ids belong to the test suite and get renamed as specs evolve; onboarding
 * must not break silently when that happens. Adding a step therefore means
 * adding a `data-tour` attribute to the target element first.
 *
 * ## Keeping tours short
 *
 * Steps whose anchor is not on the page are dropped *before* the tour starts,
 * so the step counter is always accurate and a tour naturally shrinks on a
 * smaller screen or an emptier page instead of highlighting nothing.
 *
 * ## Loading cost
 *
 * driver.js and both stylesheets load through a dynamic `import()` inside
 * `startTour()`, so none of it ships to users who already finished the tour.
 */

/**
 * @typedef {object} TourStepDefinition
 * @property {string} key - i18n key, resolved as `<prefix>.steps.<key>.{title,description}`.
 * @property {string|null} element - `data-tour` selector, or null for a centered screen.
 * @property {'top'|'bottom'} [side] - only direction-neutral sides are used; `align` is mirrored for RTL.
 * @property {'start'|'center'|'end'} [align]
 * @property {string} [requires] - selector that must also be present for this step to make sense.
 * @property {string} [forbids] - selector whose presence retires this step. Pairs
 *   with `requires` on two steps that describe the same region of the page in
 *   opposite states, so exactly one of them can ever run.
 * @property {{src: string, width: number, height: number}} [media] - illustration
 *   shown above the copy. Reserved for the opening step: every other step is
 *   already pointing at something real on screen.
 * @property {() => void|Promise<void>} [enter] - put the screen into the state
 *   this step describes, before it is highlighted. A wizard's later panels
 *   only exist once the wizard is on them, so a tour of one has to drive it.
 *   See `useBulkSendTour.js`.
 */

/** Longest we will wait for a page to paint before giving up on the tour. */
const ANCHOR_TIMEOUT_MS = 8000

/**
 * Below this width a tour is not offered on its own.
 *
 * Both screens collapse into tabbed layouts on a phone, where half the anchors
 * live behind a tab the tour would have to drive for the user, and an
 * unrequested full-screen overlay is an interruption rather than help. Matches
 * Tailwind's `sm`. Note this gates the *automatic* first-visit tour only — an
 * explicit replay is always honoured, because that was asked for.
 */
const MIN_AUTOSTART_VIEWPORT = 640

/**
 * Quiet period after an automatic tour before another one may start itself.
 *
 * Someone new can cross three tour-bearing screens in a couple of minutes —
 * dashboard, then the builder, then the form's results — and being met by a
 * second overlay straight after finishing the first reads as nagging, however
 * good each one is on its own. Only *automatic* starts wait; a replay is always
 * honoured. Nothing is recorded as completed when a tour defers, so it simply
 * greets them on their next visit, which is usually the better moment anyway.
 */
const AUTO_TOUR_COOLDOWN_MS = 5 * 60 * 1000

/** How long the "your tour lives here" hint stays up. */
const HINT_VISIBLE_MS = 4200

/**
 * Illustration for a tour's opening step.
 *
 * The brand mark, and deliberately nothing more inventive. Every other step
 * highlights a real control, so the product itself is the picture; the opening
 * step is the only one with nothing to point at, and a drawing invented for it
 * would be decoration. The mark says "this is Formy talking" and gives the
 * welcome card a shape, which is all it needs to do. Served from `public/`, so
 * it costs one small request on a screen the user sees once.
 */
export const TOUR_WELCOME_MEDIA = { src: '/img/logo-96.png', width: 96, height: 96 }

/**
 * Mirror the popover alignment for RTL. `side` is deliberately left untouched:
 * steps use top/bottom, which read the same in both directions.
 *
 * Exported for unit tests.
 */
export function mirrorAlign(align, isRtl) {
  if (!isRtl) return align
  if (align === 'start') return 'end'
  if (align === 'end') return 'start'
  return align
}

/**
 * An anchor only counts as present if it is rendered *and* occupies space —
 * a `v-show`-hidden or zero-size node would produce an empty highlight box.
 *
 * Exported for unit tests.
 */
export function isAnchorVisible(element) {
  if (!element) return false
  const rect = element.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0
}

/**
 * Resolve a step list against the live DOM.
 *
 * Exported so each tour can unit-test its own step matrix without a browser.
 *
 * A step that carries an `enter` hook is probed with `hasNode` instead: it
 * describes a part of the screen that is deliberately not on show yet — the
 * second panel of a wizard, say — so measuring its box here would drop every
 * step the tour exists to reach. Presence in the document is the honest
 * question for those, because `enter` is what gives them a box.
 *
 * @param {TourStepDefinition[]} definitions
 * @param {(selector: string) => boolean} hasAnchor - anchor is on screen.
 * @param {(selector: string) => boolean} [hasNode] - anchor is in the document
 *   at all, whether or not it currently occupies space.
 * @returns {TourStepDefinition[]}
 */
export function resolveSteps(definitions, hasAnchor, hasNode = hasAnchor) {
  return definitions.filter((step) => {
    if (step.requires && !hasAnchor(step.requires)) return false
    if (step.forbids && hasAnchor(step.forbids)) return false
    if (!step.element) return true
    return step.enter ? hasNode(step.element) : hasAnchor(step.element)
  })
}

// ---------------------------------------------------------------------------
// Module-level singleton state.
//
// A tour can be auto-started by a page and replayed from a menu, and the app
// can hold more than one tour definition at a time. Those are separate
// `useGuidedTour()` call sites; per-instance state would let two of them drive
// at once and stack two overlays. There is only ever one tour on screen, so the
// state that tracks it lives here.
// ---------------------------------------------------------------------------
const isRunning = ref(false)
/** When the last automatic tour ended. Session-scoped, deliberately not stored:
 *  it exists to space out tours inside one sitting, and a reload is a new one. */
let lastAutoTourEndedAt = 0
let activeDriver = null
let settleActiveTour = null
let releaseKeyboardMirror = null
let dismissActiveHint = null

/**
 * Point at the control that brings the tour back, then fade away.
 *
 * Clicking the backdrop now ends the tour (people reach for it expecting
 * exactly that), but silently vanishing teaches someone that they just lost
 * their onboarding for good. This is the smallest possible reassurance that it
 * is still there: a halo on the replay control and one line of text, both gone
 * on their own within a few seconds. It never traps focus and cannot be clicked.
 */
function showReplayHint({ selector, message }) {
  dismissActiveHint?.()
  if (!selector || !message) return

  const target = document.querySelector(selector)
  if (!isAnchorVisible(target)) return

  const hint = document.createElement('div')
  hint.className = 'formy-tour-hint'
  hint.setAttribute('role', 'status')
  hint.textContent = message
  document.body.appendChild(hint)
  target.classList.add('formy-tour-hint-target')

  // Measured after insertion so the bubble's own size is known, and clamped to
  // the viewport rather than mirrored by hand — the replay control sits in a
  // corner in both directions, so "flip for RTL" would be the wrong rule.
  const anchor = target.getBoundingClientRect()
  const bubble = hint.getBoundingClientRect()
  const margin = 8
  const left = Math.min(
    Math.max(margin, anchor.left + anchor.width / 2 - bubble.width / 2),
    Math.max(margin, window.innerWidth - bubble.width - margin)
  )
  const below = anchor.bottom + margin
  const top = below + bubble.height > window.innerHeight
    ? Math.max(margin, anchor.top - bubble.height - margin)
    : below
  hint.style.left = `${left}px`
  hint.style.top = `${top}px`

  // Next frame so the transition has a start value to animate from.
  const raf = window.requestAnimationFrame(() => hint.setAttribute('data-visible', 'true'))

  let dismissed = false
  const dismiss = () => {
    if (dismissed) return
    dismissed = true
    window.cancelAnimationFrame(raf)
    window.clearTimeout(timer)
    window.removeEventListener('scroll', dismiss, true)
    window.removeEventListener('resize', dismiss)
    target.classList.remove('formy-tour-hint-target')
    hint.remove()
    if (dismissActiveHint === dismiss) dismissActiveHint = null
  }

  const timer = window.setTimeout(dismiss, HINT_VISIBLE_MS)
  // The bubble is positioned once, so anything that moves the page underneath
  // it should take it away rather than leave it pointing at nothing.
  window.addEventListener('scroll', dismiss, true)
  window.addEventListener('resize', dismiss)
  dismissActiveHint = dismiss
}

/**
 * In RTL, "forward" is the left arrow. driver.js hard-codes ArrowRight -> next,
 * which sends a Hebrew user backwards through their own tour. The listener runs
 * in the capture phase and stops the event before driver.js sees it, then drives
 * the intended direction itself.
 *
 * It goes through the tour's own navigation rather than `moveNext()` /
 * `movePrevious()`, so a keyboard user gets exactly what the buttons give: the
 * step's `enter` hook runs, and back on the first step does nothing instead of
 * stepping off the front of the list, which destroys the tour.
 */
function mirrorArrowKeysForRtl({ next, previous }) {
  const onKeyup = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.stopImmediatePropagation()
    if (event.key === 'ArrowLeft') next()
    else previous()
  }

  window.addEventListener('keyup', onKeyup, true)
  return () => window.removeEventListener('keyup', onKeyup, true)
}

/**
 * Wait for a page to actually paint the tour anchors.
 *
 * Replaces the usual "sleep for 600ms and hope" approach: pages render
 * skeletons first, and banners resolving above the fold keep shifting the
 * layout. Resolves as soon as the anchors are there, gives up after a deadline.
 */
function waitForAnchors(definitions, hasAnchor, hasNode, timeoutMs = ANCHOR_TIMEOUT_MS) {
  const ready = () => resolveSteps(definitions, hasAnchor, hasNode).some((step) => step.element)
  if (ready()) return Promise.resolve(true)

  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      observer.disconnect()
      window.clearTimeout(timer)
      resolve(value)
    }

    const observer = new MutationObserver(() => {
      if (ready()) finish(true)
    })
    const timer = window.setTimeout(() => finish(false), timeoutMs)

    observer.observe(document.body, { childList: true, subtree: true })
  })
}

/**
 * @param {object} options
 * @param {TourStepDefinition[]} options.steps
 * @param {string} options.i18nPrefix - e.g. `dashboard.tour`; chrome copy lives
 *   directly under it, step copy under `<prefix>.steps.<key>`.
 * @param {string} [options.replayAnchor] - selector for the control that brings
 *   this tour back. Used to point at it when the tour is dismissed by a
 *   backdrop click.
 */
export function useGuidedTour({ steps: definitions, i18nPrefix, replayAnchor }) {
  const { t } = useI18n()
  const { isRtl } = useAppDirection()
  const authStore = useAuthStore()

  // Set when the calling component/scope goes away. `startTour` can be waiting
  // on the DOM at that moment, and a tour that starts after its page has been
  // navigated away from would highlight the wrong screen.
  let disposed = false

  const prefersReducedMotion = computed(
    () =>
      import.meta.client &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )

  const hasAnchor = (selector) => isAnchorVisible(document.querySelector(selector))
  const hasNode = (selector) => !!document.querySelector(selector)

  /**
   * The itinerary the running tour is actually walking.
   *
   * driver.js is handed a flattened copy of it, so the `enter` hooks — which it
   * knows nothing about — are looked up here by index when the tour moves.
   */
  let itinerary = []

  function buildSteps() {
    itinerary = resolveSteps(definitions, hasAnchor, hasNode)

    return itinerary.map((step) => ({
      element: step.element ?? undefined,
      ...(step.media ? { media: step.media } : {}),
      popover: {
        title: t(`${i18nPrefix}.steps.${step.key}.title`),
        description: t(`${i18nPrefix}.steps.${step.key}.description`),
        ...(step.side ? { side: step.side, align: mirrorAlign(step.align, isRtl.value) } : {}),
      },
    }))
  }

  /**
   * Move the tour, giving the destination a chance to reveal itself first.
   *
   * Takes over from driver.js's own next/previous so a step's `enter` hook runs
   * before its anchor is measured — the wizard has to be on panel two before
   * anything on panel two can be highlighted.
   *
   * A step without a hook moves synchronously, exactly as driver.js would: the
   * common case must not gain a frame of latency (nor a frame in which the
   * user can press the button again) for a feature it does not use.
   *
   * @param {number} index - target step. Past the end finishes the tour, which
   *   is what the Done button on the last screen is; before the start does
   *   nothing, because stepping off the front destroys the tour and losing
   *   onboarding to a stray arrow key is not a reasonable outcome.
   */
  function goToStep(index) {
    const instance = activeDriver
    if (!instance || index < 0) return

    const step = itinerary[index]
    if (!step) {
      stopTour()
      return
    }

    if (!step.enter) {
      instance.moveTo(index)
      return
    }

    const land = () => {
      // The tour can have been closed, or restarted, while we waited.
      if (activeDriver === instance) instance.moveTo(index)
    }

    // The screen was just asked to change; measuring before Vue has patched it
    // would highlight the panel that is on its way out. A hook that blows up is
    // reported and then stepped over: Next is the only way forward, so a button
    // that has silently stopped working traps the user behind a full-screen
    // overlay, while landing on the wrong panel is obvious and recoverable.
    //
    // The failure path is folded into the existing `then` rather than appended
    // as a `catch`, because an extra link is an extra microtask on the *happy*
    // path, and a keyboard user pressing the arrow again before the move lands
    // would then compute their next step from a stale index.
    enter(step).then(() => nextTick(), reportEnterFailure).then(land)
  }

  /** `step.enter()` as a promise, whether it throws or rejects. */
  function enter(step) {
    try {
      return Promise.resolve(step.enter())
    } catch (error) {
      return Promise.reject(error)
    }
  }

  function reportEnterFailure(error) {
    console.error(`[guided tour] ${i18nPrefix}: step transition failed`, error)
  }

  /**
   * Put the title and the ✕ in one flex row.
   *
   * driver.js absolutely positions the close button at `top: 0; right: 0` and
   * leaves the title to flow underneath it. In RTL that corner is where the
   * *title* starts, so the ✕ lands on the heading — and the usual repair
   * (neutralise the physical inset, apply a logical one, reserve padding on the
   * title) is three coupled declarations that all have to stay in the right
   * order to keep working.
   *
   * Laying them out as siblings removes the failure mode instead of correcting
   * it: flex resolves the inline direction itself, so the ✕ sits opposite the
   * title in both directions and the two can never overlap, whatever the
   * stylesheet does. Runs before driver.js measures the popover, so the new
   * height is picked up by its own positioning pass.
   */
  function groupHeader(popover) {
    if (popover.title.parentElement?.classList.contains('formy-tour-header')) return

    const header = document.createElement('div')
    header.className = 'formy-tour-header'
    popover.title.insertAdjacentElement('beforebegin', header)
    header.append(popover.title, popover.closeButton)
  }

  /**
   * Show the welcome step's illustration, and only that step's.
   *
   * Every other step points at a real control, so the screen behind the popover
   * is the picture. The opening step has nothing to highlight and would
   * otherwise be a wall of text over a dimmed page — the one moment worth
   * giving an image to. driver.js re-measures the popover once an `<img>` it
   * contains has loaded, so this cannot leave the card mispositioned.
   */
  function renderMedia(popover, step) {
    const existing = popover.wrapper.querySelector('.formy-tour-media')
    if (!step?.media) {
      existing?.remove()
      return
    }
    if (existing) return

    const figure = document.createElement('div')
    figure.className = 'formy-tour-media'

    const image = document.createElement('img')
    image.src = step.media.src
    image.width = step.media.width
    image.height = step.media.height
    // Decorative: the heading right below it already says where the user is,
    // and a screen reader repeating that is noise.
    image.alt = ''
    image.setAttribute('aria-hidden', 'true')
    figure.appendChild(image)

    popover.wrapper.insertAdjacentElement('afterbegin', figure)
  }

  /**
   * Move focus off the ✕.
   *
   * driver.js focuses the first focusable element in the popover, and its own
   * DOM puts the close button first — so every step opens with a focus ring on
   * *dismiss*, pointing the eye at the way out instead of at the content. The
   * wrapper already carries `role="dialog"` with the title and description
   * associated to it, so focusing that is both the accessible answer (a screen
   * reader reads the step) and the visually quiet one. Deferred by a frame
   * because driver.js focuses after this hook returns.
   */
  function focusDialog(popover) {
    popover.wrapper.setAttribute('tabindex', '-1')
    window.requestAnimationFrame(() => {
      if (popover.wrapper.isConnected) popover.wrapper.focus({ preventScroll: true })
    })
  }

  /**
   * Everything we add to driver.js's own popover, on every step.
   *
   * The worded "skip" control is the last piece: the bare ✕ is not an obvious
   * exit for a non-technical audience, and a tour you cannot clearly leave is
   * worse than no tour. The final step has nowhere to skip to, so it only gets
   * the done button.
   */
  function renderPopoverChrome(popover, { driver: driverInstance, config, index }) {
    groupHeader(popover)
    renderMedia(popover, config?.steps?.[index])
    focusDialog(popover)

    if (driverInstance.isLastStep()) return

    const skip = document.createElement('button')
    skip.type = 'button'
    skip.className = 'formy-tour-skip'
    skip.textContent = t(`${i18nPrefix}.skip`)
    // `stopTour()` rather than `driverInstance.destroy()`: the raw destroy
    // bypasses `onDestroyStarted`, so completion would never be recorded and
    // the tour would greet the user again on their next visit.
    skip.addEventListener('click', () => stopTour())

    popover.progress.insertAdjacentElement('afterend', skip)
  }

  /**
   * Start the tour.
   *
   * @param {object} [options]
   * @param {() => void} [options.onFinish] - fires exactly once when the tour
   *   closes, however it closed (completed, skipped, or Esc).
   * @param {boolean} [options.waitForAnchors] - wait for the page to paint its
   *   anchors before starting. Used by first-visit auto-starts.
   * @param {boolean} [options.auto] - this is an unrequested first-visit start
   *   rather than something the user asked for, so it defers on a phone.
   * @param {() => void|Promise<void>} [options.prepare] - put the screen into a
   *   state the tour can actually narrate before anything is highlighted. A
   *   screen with its own overlays (modals, slide-over panels) must close them
   *   here: the anchor check only measures an element's box, so a control
   *   sitting behind a scrim still looks perfectly visible to it.
   * @returns {Promise<boolean>} whether a tour was actually shown.
   */
  async function startTour(options = {}) {
    if (!import.meta.client || isRunning.value) return false
    // Deliberately not recorded as completed: the person still deserves the
    // tour, just on a screen where it can actually show them anything.
    if (options.auto) {
      // Staff inside somebody's account are not that person's first visit; the
      // API would not record the completion either, so it would greet them again.
      if (authStore.isImpersonating) return false
      if (window.innerWidth < MIN_AUTOSTART_VIEWPORT) return false
      if (Date.now() - lastAutoTourEndedAt < AUTO_TOUR_COOLDOWN_MS) return false
    }

    dismissActiveHint?.()

    if (options.prepare) {
      await options.prepare()
      // Let the DOM settle after whatever `prepare` closed or switched, so the
      // anchor measurements below see the layout the user will actually get.
      await nextTick()
    }

    if (options.waitForAnchors) {
      const painted = await waitForAnchors(definitions, hasAnchor, hasNode)
      // Another tour may have started, or the page may have gone away, while
      // we were waiting.
      if (!painted || disposed || isRunning.value) return false
    }

    const steps = buildSteps()
    // Only the element-less bookends survived: the page is not showing anything
    // worth pointing at, so say nothing rather than show an empty tour.
    if (steps.length <= 2) return false

    const [{ driver }] = await Promise.all([
      import('driver.js'),
      import('driver.js/dist/driver.css'),
      import('~/css/tour.css'),
    ])

    if (disposed || isRunning.value) return false

    isRunning.value = true
    let settled = false
    const settle = () => {
      if (settled) return
      settled = true
      isRunning.value = false
      if (options.auto) lastAutoTourEndedAt = Date.now()
      activeDriver = null
      settleActiveTour = null
      releaseKeyboardMirror?.()
      releaseKeyboardMirror = null
      options.onFinish?.()
    }
    settleActiveTour = settle

    activeDriver = driver({
      steps,
      animate: !prefersReducedMotion.value,
      allowClose: true,
      smoothScroll: true,
      overlayColor: '#0f172a',
      overlayOpacity: 0.55,
      stagePadding: 6,
      stageRadius: 10,
      popoverClass: 'formy-tour-popover',
      // The highlighted element is inert for the duration: a stray click on a
      // primary action would navigate away and strand the user mid-tour.
      disableActiveInteraction: true,
      // Clicking the dimmed backdrop leaves the tour, because that is what
      // people reach for and blocking it reads as being trapped. The cost of
      // getting it by accident is paid down by `showReplayHint` below, which
      // points at the control that brings the tour back.
      overlayClickBehavior: () => stopTour({ hint: true }),
      showProgress: true,
      // driver.js substitutes its own `{{current}}` / `{{total}}` tokens. They
      // are passed through vue-i18n as parameters so translators control the
      // wording *and* the word order, which RTL depends on.
      progressText: t(`${i18nPrefix}.progress`, { current: '{{current}}', total: '{{total}}' }),
      nextBtnText: t(`${i18nPrefix}.next`),
      prevBtnText: t(`${i18nPrefix}.previous`),
      doneBtnText: t(`${i18nPrefix}.done`),
      onPopoverRender: renderPopoverChrome,
      onHighlighted: (element) => {
        if (element) return
        // The centered welcome step has no trigger, only driver.js's invisible placeholder.
        const placeholder = document.getElementById('driver-dummy-element')
        if (!placeholder) return
        placeholder.setAttribute('aria-hidden', 'true')
        for (const attribute of ['aria-haspopup', 'aria-expanded', 'aria-controls']) {
          placeholder.removeAttribute(attribute)
        }
      },
      // Next and Back are taken over so a step's `enter` hook runs before its
      // anchor is measured. driver.js routes its own arrow keys through these
      // too, so the keyboard cannot skip past a transition the buttons make.
      onNextClick: () => goToStep((activeDriver?.getActiveIndex() ?? 0) + 1),
      onPrevClick: () => goToStep((activeDriver?.getActiveIndex() ?? 0) - 1),
      // Every user-initiated exit (done, ✕, skip, Esc) lands here. `onDestroyed`
      // alone is NOT enough: driver.js only invokes it once its opening
      // transition has committed an active step, so bailing out in the first
      // ~400ms would never record completion and the tour would greet the user
      // again on every single visit.
      //
      // Taking over this hook means driver.js stops tearing itself down, so the
      // teardown has to be triggered explicitly.
      onDestroyStarted: () => {
        const instance = activeDriver
        settle()
        instance?.destroy()
      },
      onDestroyed: settle,
    })

    if (isRtl.value) {
      releaseKeyboardMirror = mirrorArrowKeysForRtl({
        next: () => goToStep((activeDriver?.getActiveIndex() ?? 0) + 1),
        previous: () => goToStep((activeDriver?.getActiveIndex() ?? 0) - 1),
      })
    }

    // The opening step gets the same courtesy as every other one. `prepare`
    // normally has the screen in the right state already, so most tours skip
    // this entirely — but one that declares where its first step lives should
    // not also have to arrange it somewhere else.
    if (itinerary[0]?.enter) {
      // A throw here would reject `startTour` and strand `isRunning` at true,
      // blocking every later tour in the session, so the failure is reported
      // and the tour opens on whatever panel the page is actually showing.
      await enter(itinerary[0]).then(() => nextTick(), reportEnterFailure)
      // Navigated away mid-preparation. Tear the (undriven) instance down
      // rather than leaving `isRunning` stuck true and blocking every later
      // tour in the session.
      if (disposed) {
        stopTour()
        return false
      }
      if (!activeDriver) return false
    }

    activeDriver.drive()
    return true
  }

  /**
   * Tear down the running tour, if any. Safe to call repeatedly and when no
   * tour is running.
   *
   * @param {object} [options]
   * @param {boolean} [options.hint] - afterwards, point briefly at the control
   *   that replays this tour. Used for the backdrop click, which is the one
   *   exit someone can trigger without meaning to.
   */
  function stopTour(options = {}) {
    const instance = activeDriver
    const wasRunning = isRunning.value
    // `destroy()` bypasses `onDestroyStarted`, so completion is settled here.
    settleActiveTour?.()
    instance?.destroy()

    if (options.hint && wasRunning) {
      showReplayHint({ selector: replayAnchor, message: t(`${i18nPrefix}.replay_hint`) })
    }
  }

  // Navigating away (or unmounting the host component) must not leave an
  // orphaned overlay pinned over the next page. `failSilently` because the
  // composable is legitimately callable outside a reactive scope — there is
  // simply nothing to auto-clean in that case.
  onScopeDispose(() => {
    disposed = true
    dismissActiveHint?.()
    if (isRunning.value) stopTour()
  }, true)

  return {
    isRunning,
    startTour,
    stopTour,
  }
}
