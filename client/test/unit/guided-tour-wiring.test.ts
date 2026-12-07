import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '../..')
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8')

const EDITOR = 'components/open/forms/components/FormEditor.vue'
const NAVBAR = 'components/open/forms/components/FormEditorNavbar.vue'
const HOME = 'pages/home.vue'
const SIDEBAR = 'components/layouts/AppSidebar.vue'
const SUBMISSIONS = 'components/open/forms/components/FormSubmissions.vue'
const FORM_SHOW = 'pages/forms/[slug]/show.vue'
const TABLE = 'components/open/tables/OpenTable.vue'
const BULK_SEND = 'pages/bulk-send.vue'
const CONTACTS = 'pages/contacts.vue'
const ENGINE = 'composables/useGuidedTour.js'
const SKIN = 'css/tour.css'

/**
 * Wiring contracts for the first-visit tour offers.
 *
 * Both host components are far too large to mount, and the failures these guard
 * against are silent: the tour simply never appears, or appears over a screen
 * it cannot narrate. Neither shows up as a broken test anywhere else.
 */

describe('first-visit tour watchers', () => {
  it.each([
    ['form builder', EDITOR],
    ['submissions', SUBMISSIONS],
    ['bulk send', BULK_SEND],
    ['contacts', CONTACTS],
  ])('%s watcher can stop itself on its own immediate first run', (_name, path) => {
    // `watch(..., { immediate: true })` runs its callback synchronously inside
    // the `watch()` call, so a `const` bound to the return value is still in
    // its temporal dead zone. A returning user with everything already cached
    // takes exactly that path and would get a ReferenceError instead of a tour.
    const source = read(path)

    expect(source).not.toMatch(/const stopTourWatcher = watch\(/)
    expect(source).toMatch(/let stopTourWatcher = \(\) => \{\}/)
    // The handle only exists after assignment, so an immediate run that already
    // fired has to be released afterwards.
    expect(source).toContain('if (tourAttempted.value) stopTourWatcher()')
  })

  it.each([
    ['form builder', EDITOR, 'form-builder'],
    ['submissions', SUBMISSIONS, 'submissions'],
    ['bulk send', BULK_SEND, 'bulk-send'],
    ['contacts', CONTACTS, 'contacts'],
  ])('%s records completion against its own flag', (_name, path, tour) => {
    expect(read(path)).toContain(`useAuth().completeTour('${tour}')`)
  })

  it('skips the builder tour for guests, who have no account to record it on', () => {
    expect(read(EDITOR)).toContain('if (tourAttempted.value || props.isGuest) return')
  })

  it('gates the builder tour on a form being present rather than saved', () => {
    // A form being created has no id until its first save, and landing in the
    // editor straight after creating a form is the most common way to see the
    // builder for the first time.
    const source = read(EDITOR)
    expect(source).toContain('if (!form.value || showBlockingOverlay.value) return')
    expect(source).not.toMatch(/if \(!form\.value\?\.id \|\| showBlockingOverlay/)
  })
})

describe('builder tour normalises the editor before it starts', () => {
  it('closes the editor overlays and selects the build tab', () => {
    // The builder auto-opens the field palette for an empty form, and below
    // `xl` that palette is a scrim-backed overlay. The engine's anchor check
    // only measures an element's box, so a control behind the scrim measures as
    // visible and the tour would point at things the user cannot reach.
    const source = read(EDITOR)
    expect(source).toMatch(
      /const prepareForTour = \(\) => \{\n\s+workingFormStore\.closeAllSidebars\(\)\n\s+workspaceTab\.value = 'build'\n\}/
    )
  })

  it('passes prepare on both the auto-start and the replay path', () => {
    const source = read(EDITOR)
    expect((source.match(/prepare: prepareForTour/g) ?? []).length).toBe(2)
  })

  it('hands the palette back for a form that is still empty', () => {
    const source = read(EDITOR)
    expect(source).toMatch(/const restoreAfterTour = \(\) => \{\n\s+openPaletteOnArrival\(\)\n\}/)
    // The arrival rule: an empty form only, and never the full-screen sheet on
    // a phone. A generated or template form is what the author came to see.
    expect(source).toMatch(
      /const openPaletteOnArrival = \(\) => \{\n\s+if \(formHasFields\.value \|\| isMobileViewport\.value\) return/
    )
  })

  it('arrives the same way whether or not the tour is offered', () => {
    // The tour is only offered, so nothing is held back for it on arrival;
    // taking it up closes the palette through `prepareForTour`.
    const source = read(EDITOR)
    expect(source).toMatch(/\n  if \(props\.isEdit\) openDefaultAddSidebarForEdit\(\)\n  else nextTick\(openPaletteOnArrival\)\n\}\)/)
    expect(source).not.toContain('if (!tourAttempted.value) {')
  })

  it('waits for the arrival notices to be read before starting', () => {
    // Both are modals; a tour started under the notices dims them and fights
    // them for focus.
    const source = read(EDITOR)
    expect(source).toContain('showBlockingOverlay, editorEntryNotices.hasNotices]')
    expect(source).toContain('if (editorEntryNotices.hasNotices.value) return')
  })

  it('has the navbar emit replay upward instead of starting a tour itself', () => {
    // Only the editor can close the palette and select the build tab, so the
    // navbar must not be able to start a tour over an un-normalised screen.
    const navbar = read(NAVBAR)
    expect(navbar).toContain("emit('start-tour')")
    expect(navbar).toContain("'start-tour'")
    expect(navbar).not.toContain('useFormBuilderTour')
    expect(read(EDITOR)).toContain('@start-tour="replayTour"')
  })
})

describe('builder tour anchors', () => {
  it.each([
    ['fields-list', 'components/open/forms/components/FormFieldsEditor.vue'],
    ['add-field', 'components/open/forms/components/FormFieldsEditor.vue'],
    ['ai-chat', NAVBAR],
    ['preview', 'components/open/forms/components/form-components/FormEditorPreview.vue'],
    ['publish', NAVBAR],
  ])('exposes data-tour="%s"', (anchor, path) => {
    expect(read(path)).toContain(`data-tour="${anchor}"`)
  })

  it('anchors adding a field to the reachable empty, inline or overflow control', () => {
    // Count markup attributes, not the focus-recovery querySelector string.
    // Live exclusivity across field changes and resizing is covered in
    // form-fields-editor-interactions.spec.ts and the creation browser suite.
    const source = read('components/open/forms/components/FormFieldsEditor.vue')
    expect((source.match(/^\s+data-tour="add-field"/gm) ?? []).length).toBe(2)
    // `&& !botProtectionActive`: bot protection is not one of `fields`, so a
    // form carrying only protection would otherwise show the empty state over
    // the one block it does have.
    expect(source).toContain('v-if="fields.length === 0 && !botProtectionActive"')
    expect(source).toContain('v-else')
    expect(source).toContain(':data-tour="listOverflows ? undefined : \'add-field\'"')
    expect(source).toMatch(/<button\s+v-if="listOverflows"[^>]*data-tour="add-field"/)
  })
})

describe('replay affordances', () => {
  it.each([
    ['dashboard', SIDEBAR, 'composables/useDashboardTour.js'],
    ['form-builder', NAVBAR, 'composables/useFormBuilderTour.js'],
    ['submissions', FORM_SHOW, 'composables/useSubmissionsTour.js'],
    ['bulk-send', BULK_SEND, 'composables/useBulkSendTour.js'],
    ['contacts', CONTACTS, 'composables/useContactsTour.js'],
  ])(
    'marks the %s replay control so a dismissed tour can point back at it',
    (tour, host, composable) => {
      // Backdrop clicks end the tour, and the hint is the only thing telling
      // someone where it went. A renamed or dropped attribute would make that
      // reassurance silently disappear.
      expect(read(host)).toContain(`data-tour-replay="${tour}"`)
      expect(read(composable)).toContain(`replayAnchor: '[data-tour-replay="${tour}"]'`)
    }
  )

  it('ends the tour on a backdrop click and points at the replay control', () => {
    // Blocking the backdrop reads as being trapped; ending silently reads as
    // losing the onboarding for good. The pairing is the whole design.
    expect(read(ENGINE)).toContain('overlayClickBehavior: () => stopTour({ hint: true })')
  })
})

describe('holding a tour back', () => {
  it('defers only the automatic tour, never a replay', () => {
    // These screens collapse into tabbed layouts below `sm`, and three tours can
    // be crossed in a couple of minutes. Both guards live inside `if
    // (options.auto)`, because showing nothing when someone actually asks for
    // help is worse than a cramped or closely-spaced tour. The behaviour itself
    // is driven in test/nuxt/guided-tours.spec.ts; this pins the gating.
    const engine = read(ENGINE)
    expect(engine).toContain('const MIN_AUTOSTART_VIEWPORT = 640')
    expect(engine).toContain('const AUTO_TOUR_COOLDOWN_MS = 5 * 60 * 1000')

    const gateStart = engine.indexOf('if (options.auto) {')
    const gate = engine.slice(gateStart, engine.indexOf('}', engine.indexOf('AUTO_TOUR_COOLDOWN_MS) return false', gateStart)))
    expect(gate).toContain('window.innerWidth < MIN_AUTOSTART_VIEWPORT')
    expect(gate).toContain('Date.now() - lastAutoTourEndedAt < AUTO_TOUR_COOLDOWN_MS')
  })

})

describe('onboarding tours are offered, never started on their own', () => {
  it('never starts the dashboard tour on arrival', () => {
    const home = read(HOME)
    expect(home).not.toContain('auto: true')
    expect(home).not.toMatch(/stopTourWatcher/)
  })

  it('offers the builder tour on the first visit instead of starting it', () => {
    const source = read(EDITOR)
    const watcher = source.slice(source.indexOf('stopTourWatcher = watch('), source.indexOf('{ immediate: true }', source.indexOf('stopTourWatcher = watch(')))
    expect(watcher).toContain('tourOffered.value = true')
    expect(watcher).not.toContain('startBuilderTour(')
    expect(source).not.toContain('auto: true')
    expect(source).toContain('<EditorTourOffer')
    // Taking the offer and turning it down both count as seen.
    expect(source.slice(source.indexOf('const dismissTourOffer'), source.indexOf('const prepareForTour'))).toContain('completeBuilderTourMutation.mutate()')
  })

  it.each([
    ['submissions', SUBMISSIONS, 'forms.submissions.tour.offer', 'startTour('],
    ['bulk send', BULK_SEND, 'bulk_send.tour.offer', 'startBulkSendTour('],
    ['contacts', CONTACTS, 'contacts.tour.offer', 'startContactsTour('],
  ])('offers the %s tour on the first visit instead of starting it', (_name, path, prefix, start) => {
    const source = read(path)
    const watcher = source.slice(source.indexOf('stopTourWatcher = watch('), source.indexOf('{ immediate: true }', source.indexOf('stopTourWatcher = watch(')))
    expect(watcher).toContain('offerTour()')
    expect(watcher).not.toContain(start)
    expect(source).not.toContain('auto: true')
    expect(source).toContain('<TourOffer')
    expect(source).toContain(`i18n-prefix="${prefix}"`)
    // Turning the offer down counts as seen, like finishing the tour.
    const offer = source.slice(source.indexOf('useTourOffer({'), source.indexOf('\n})', source.indexOf('useTourOffer({')))
    expect(offer).toContain('complete: () => completeTourMutation.mutate()')
    expect(offer).toContain('onFinish')
  })
})

describe('popover chrome', () => {
  it('keeps the close button in flow instead of pinning it to a corner', () => {
    // The whole point of the flex header. Re-introducing an absolute inset here
    // brings back the RTL collision with the title, and no unit test that only
    // reads the DOM would notice, because jsdom computes no layout.
    const rule = read(SKIN).split('.driver-popover-close-btn {')[1]?.split('}')[0] ?? ''
    expect(rule).toContain('position: static')
    expect(rule).toContain('margin-inline-start: auto')
    expect(rule).not.toMatch(/\b(inset|top|right|bottom|left)(-inline-end)?:/)
  })

  it('does not restyle the driver.js arrow beyond its width', () => {
    // The arrow is a CSS triangle with three transparent borders; setting
    // `border-color` on the base class paints all four and it renders as a
    // white rectangle.
    const arrow = read(SKIN).split('.driver-popover-arrow {')[1]?.split('}')[0] ?? ''
    expect(arrow).toContain('border-width')
    expect(arrow).not.toContain('border-color')
  })
})

describe('submissions tour', () => {
  it.each([
    ['form-sections', FORM_SHOW],
    ['submissions-search', TABLE],
    ['submissions-export', TABLE],
    ['submissions-count', TABLE],
    ['submissions-empty', TABLE],
    ['submissions-empty', 'components/open/tables/SubmissionCards.vue'],
  ])('exposes data-tour="%s"', (anchor, path) => {
    expect(read(path)).toContain(`data-tour="${anchor}"`)
  })

  it('puts the table anchor on both mutually exclusive row layouts', () => {
    // The card list and the data grid are `md:hidden` / `hidden md:flex`
    // counterparts, so exactly one of them ever has a box — but only while that
    // stays true. It deliberately sits on the rows rather than on the card that
    // wraps them, so this step and the search step do not highlight the same
    // region one screen apart.
    const source = read(TABLE)
    expect((source.match(/data-tour="submissions-table"/g) ?? []).length).toBe(2)
    expect(source).not.toMatch(/data-testid="submissions-table"\n\s*data-tour="submissions-table"/)
  })

  it('waits for the responses query and error recovery before starting', () => {
    // The form header paints long before the table does, and the engine's
    // `waitForAnchors` is satisfied by *any* live anchor — so an earlier start
    // would resolve the itinerary against a half-painted screen and silently
    // drop the steps the tour exists for.
    expect(read(SUBMISSIONS)).toContain('if (isLoading.value || isError.value) return')
    expect(read(SUBMISSIONS)).toContain('() => isError.value')
  })

  it('moves to the responses tab before a replay from another tab', () => {
    // The help button lives in the shared form header. Replaying from
    // Analytics without this would find nothing to point at and do nothing.
    const source = read(FORM_SHOW)
    expect(source).toContain("if (route.name === 'forms-slug-show-submissions') return")
    expect(source).toMatch(/prepare: async \(\) => \{/)
  })
})

describe('bulk send tour', () => {
  it.each([
    ['bulk-mode', 'components/bulk-send/BulkSendModeSwitch.vue'],
    ['bulk-forms', 'components/bulk-send/BulkSendFormStep.vue'],
    ['bulk-sources', 'components/bulk-send/BulkSendRecipientsStep.vue'],
    ['bulk-review', 'components/bulk-send/BulkSendReviewStep.vue'],
    ['bulk-cost', 'components/bulk-send/BulkSendActionBar.vue'],
  ])('exposes data-tour="%s"', (anchor, path) => {
    expect(read(path)).toContain(`data-tour="${anchor}"`)
  })

  it('drives the wizard rather than pointing only at the panel on show', () => {
    // Two of the three panels are `v-show`-hidden behind the first, so a tour
    // that only pointed at things would be a tour of the form picker. Losing
    // this makes the tour silently four steps shorter, which no other test on
    // the page would notice.
    const source = read(BULK_SEND)
    expect(source).toContain('useBulkSendTour(goToPane)')
    expect(source).toMatch(/const goToPane = \(pane\) => \{/)
    expect(source).toContain('step.value = pane')
  })

  it('leaves the stepper gate exactly as it found it', () => {
    // `maxReached` is the wizard's guarantee that nobody reaches "review"
    // without a batch to review. Being *shown* a panel is not reaching it, so
    // the tour must not bank the panels it walks through — the stepper would
    // then offer a confident summary of nothing to a user who has selected no
    // form at all.
    const source = read(BULK_SEND)
    expect(source).not.toContain('maxReached.value = Math.max(maxReached.value, pane)')
    expect(source).toContain('maxReachedBeforeTour = maxReached.value')
    expect(source).toContain('maxReached.value = maxReachedBeforeTour')
  })

  it('puts the user back where the tour found them', () => {
    // A replay is reachable from any panel, and finishing three panels away
    // from a half-filled batch is a tour that cost someone their work.
    const source = read(BULK_SEND)
    expect(source).toContain('paneBeforeTour = step.value')
    expect(source).toContain('step.value = paneBeforeTour')
    // Auto-start restores *and* records completion; the replay only restores.
    expect((source.match(/restorePane/g) ?? []).length).toBeGreaterThanOrEqual(3)
  })

  it('closes the wizard overlays before measuring anything', () => {
    // The engine's anchor check only measures an element's box, so a control
    // behind an open modal measures as perfectly visible.
    const source = read(BULK_SEND)
    for (const overlay of ['confirmOpen', 'saveGroupOpen', 'batchOpen', 'previewOpen']) {
      expect(source).toContain(`${overlay}.value = false`)
    }
    expect((source.match(/prepare: prepareTour/g) ?? []).length).toBe(2)
  })

  it('waits for the form list before starting', () => {
    // `waitForAnchors` is satisfied by any live anchor, and the mode switch
    // paints long before the forms do — starting earlier would resolve the
    // itinerary against a skeleton.
    expect(read(BULK_SEND)).toContain('if (formsLoading.value) return')
  })
})

describe('contacts tour', () => {
  it.each([
    ['contacts-add', CONTACTS],
    ['contacts-tools', CONTACTS],
    ['contacts-filters', CONTACTS],
    ['contacts-list', CONTACTS],
    ['contacts-empty', CONTACTS],
  ])('exposes data-tour="%s"', (anchor, path) => {
    expect(read(path)).toContain(`data-tour="${anchor}"`)
  })

  it('ends by pointing at the screen the address book exists to feed', () => {
    // The anchor is on a sidebar nav item, which is built from a plain object.
    // `createNavItem` and `NavigationList` both spread unknown keys onto the
    // rendered button — a refactor that stops doing so would strand this step.
    expect(read(SIDEBAR)).toContain("'data-tour': 'nav-bulk-send'")
    expect(read('composables/useContactsTour.js')).toContain('nav-bulk-send')
  })

  it('closes the address-book overlays before measuring anything', () => {
    const source = read(CONTACTS)
    expect(source).toMatch(/function closeOverlays\(\) \{/)
    for (const overlay of [
      'modalOpen',
      'importOpen',
      'groupsOpen',
      'detailOpen',
      'deleteOpen',
      'bulkDeleteOpen',
    ]) {
      expect(source).toContain(`${overlay}.value = false`)
    }
    expect((source.match(/prepare: closeOverlays/g) ?? []).length).toBe(2)
  })

  it('waits for the contacts query before starting', () => {
    // Which steps the tour has depends on whether the book is empty, and a
    // skeleton is neither empty nor populated.
    expect(read(CONTACTS)).toContain('if (isLoading.value) return')
  })
})

describe('steps that move the screen', () => {
  it('runs a step transition before driver.js measures its anchor', () => {
    const engine = read(ENGINE)
    expect(engine).toContain('onNextClick: () => goToStep(')
    expect(engine).toContain('onPrevClick: () => goToStep(')
    // `nextTick` between the transition and the move: the panel on its way out
    // is still the one in the DOM until Vue has patched it.
    expect(engine).toMatch(/enter\(step\)[\s\S]{0,120}?nextTick\(\)[\s\S]{0,120}?land/)
  })

  it('does not let a failed transition freeze the tour', () => {
    // Next is the only way forward, so a page hook that throws would otherwise
    // leave someone behind a full-screen overlay with a dead button. The
    // rejection is handled inside the existing `then` rather than in a trailing
    // `catch`, because an extra link is an extra microtask on the happy path
    // and an arrow key pressed during it would read a stale active index.
    const engine = read(ENGINE)
    expect(engine).toContain('.then(() => nextTick(), reportEnterFailure)')
    expect(engine).not.toMatch(/\.catch\(reportEnterFailure\)/)
    expect(engine).toMatch(/function enter\(step\) \{\n\s+try \{\n\s+return Promise\.resolve\(step\.enter\(\)\)/)
  })

  it('keeps an ordinary step synchronous', () => {
    // The overwhelming majority of steps have no transition and must not gain
    // a frame in which the Next button can be pressed twice.
    expect(read(ENGINE)).toMatch(/if \(!step\.enter\) \{\n\s+instance\.moveTo\(index\)\n\s+return\n\s+\}/)
  })

  it('refuses to step off the front of the itinerary', () => {
    // driver.js destroys the tour when asked for step -1, and the RTL arrow
    // mirror bypasses driver.js's own first-step guard.
    expect(read(ENGINE)).toContain('if (!instance || index < 0) return')
  })

  it('routes the RTL arrow mirror through the same navigation as the buttons', () => {
    // Otherwise a keyboard user in Hebrew skips the transitions and lands on
    // a highlighted panel that is not on screen.
    const engine = read(ENGINE)
    expect(engine).toMatch(/function mirrorArrowKeysForRtl\(\{ next, previous \}\)/)
    expect(engine).toContain('releaseKeyboardMirror = mirrorArrowKeysForRtl({')
  })
})

describe('reaching a tour from a phone', () => {
  /**
   * No screen starts a tour on its own any more: each first visit offers it
   * in a corner card, at every width. Once that offer is answered, the
   * page-header replay button is the only route back to the tour, and hiding
   * it below `sm` would leave a phone owner none, on the narrowest layout and
   * for the least technical half of the audience.
   *
   * The tours themselves are fine at 390px: steps whose anchors belong to the
   * desktop layout are skipped rather than broken, and the survivors fit and
   * renumber themselves. So the button stays.
   */
  it.each([
    ['bulk-send', BULK_SEND],
    ['contacts', CONTACTS],
    ['submissions', FORM_SHOW],
  ])('keeps the %s tour reachable at every width', (tour, path) => {
    const source = read(path)
    const button = source.slice(
      source.lastIndexOf('<UButton', source.indexOf(`data-tour-replay="${tour}"`)),
      source.indexOf(`data-tour-replay="${tour}"`),
    )

    // Guard the guard: if the markup ever stops matching, this would pass on
    // an empty string and prove nothing.
    expect(button).toContain('i-heroicons-question-mark-circle')
    expect(button).not.toMatch(/\bhidden\b/)
    expect(button).not.toMatch(/\bsm:inline-flex\b/)
  })

  it('still leaves the automatic tour off a phone', () => {
    // The fix is a route *in*, not an overlay somebody did not ask for. If
    // this ever flips, every phone visit opens with a full-screen tour.
    const engine = read(ENGINE)
    expect(engine).toContain('const MIN_AUTOSTART_VIEWPORT = 640')
    expect(engine).toContain('if (window.innerWidth < MIN_AUTOSTART_VIEWPORT) return false')
  })
})
