import { describe, it, expect } from 'vitest'
import { mirrorAlign, isAnchorVisible, resolveSteps } from '../../composables/useGuidedTour.js'
import { resolveDashboardSteps } from '../../composables/useDashboardTour.js'
import { resolveFormBuilderSteps } from '../../composables/useFormBuilderTour.js'
import { resolveSubmissionsSteps } from '../../composables/useSubmissionsTour.js'
import { resolveBulkSendSteps, buildBulkSendSteps } from '../../composables/useBulkSendTour.js'
import { resolveContactsSteps } from '../../composables/useContactsTour.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Guided tour helpers (dashboard + form builder).
 *
 * The driver.js wiring itself needs a real DOM and is covered by
 * `test/nuxt/guided-tours.spec.ts`. What lives here is everything pure: RTL
 * popover mirroring, the "is this anchor actually on screen" check, and — most
 * importantly — the step matrix for each tour, because the length of a tour is
 * the single thing most likely to regress into something overwhelming.
 */

const present =
  (...selectors: string[]) =>
  (selector: string) =>
    selectors.includes(selector)

describe('mirrorAlign', () => {
  it('leaves alignment untouched in LTR', () => {
    expect(mirrorAlign('start', false)).toBe('start')
    expect(mirrorAlign('end', false)).toBe('end')
    expect(mirrorAlign('center', false)).toBe('center')
  })

  it('flips start/end in RTL so the popover hugs the correct edge', () => {
    expect(mirrorAlign('start', true)).toBe('end')
    expect(mirrorAlign('end', true)).toBe('start')
  })

  it('keeps center symmetric in RTL', () => {
    expect(mirrorAlign('center', true)).toBe('center')
  })

  it('passes through an undefined alignment', () => {
    expect(mirrorAlign(undefined, true)).toBeUndefined()
  })
})

describe('isAnchorVisible', () => {
  const anchor = (width: number, height: number) => ({
    getBoundingClientRect: () => ({ width, height }),
  })

  it('accepts an anchor that occupies space', () => {
    expect(isAnchorVisible(anchor(120, 40))).toBe(true)
  })

  it('rejects a missing anchor', () => {
    expect(isAnchorVisible(null)).toBe(false)
    expect(isAnchorVisible(undefined)).toBe(false)
  })

  it('rejects a rendered but collapsed anchor', () => {
    // `v-show="false"` and display:none elements report a zero-size rect, and
    // highlighting one would draw an empty cut-out in the middle of the page.
    expect(isAnchorVisible(anchor(0, 0))).toBe(false)
    expect(isAnchorVisible(anchor(140, 0))).toBe(false)
    expect(isAnchorVisible(anchor(0, 32))).toBe(false)
  })
})

describe('resolveSteps', () => {
  it('keeps element-less steps regardless of the DOM', () => {
    const steps = resolveSteps([{ key: 'welcome', element: null }], () => false)
    expect(steps.map((s) => s.key)).toEqual(['welcome'])
  })

  it('drops a step whose `requires` anchor is absent even when its own is present', () => {
    const steps = resolveSteps(
      [{ key: 'organize', element: '#toolbar', requires: '#list' }],
      present('#toolbar')
    )
    expect(steps).toEqual([])
  })

  it('retires a step whose `forbids` anchor turned up', () => {
    const steps = resolveSteps(
      [{ key: 'awaiting', element: '#empty', forbids: '#count' }],
      present('#empty', '#count')
    )
    expect(steps).toEqual([])
  })

  it('keeps a `forbids` step while that anchor stays away', () => {
    const steps = resolveSteps(
      [{ key: 'awaiting', element: '#empty', forbids: '#count' }],
      present('#empty')
    )
    expect(steps.map((s) => s.key)).toEqual(['awaiting'])
  })

  it('judges a step that moves the screen on presence, not on visibility', () => {
    // A wizard's later panels are `v-show`-hidden until the tour drives it
    // there, so measuring their box here would drop every step the tour exists
    // to reach. `enter` is what gives them a box.
    const steps = resolveSteps(
      [{ key: 'recipients', element: '#panel-two', enter: () => {} }],
      () => false,
      present('#panel-two')
    )
    expect(steps.map((s) => s.key)).toEqual(['recipients'])
  })

  it('still drops a moving step whose anchor is not in the document at all', () => {
    const steps = resolveSteps(
      [{ key: 'recipients', element: '#panel-two', enter: () => {} }],
      () => false,
      () => false
    )
    expect(steps).toEqual([])
  })

  it('keeps judging a plain step on visibility even when a presence probe exists', () => {
    const steps = resolveSteps(
      [{ key: 'mode', element: '#switch' }],
      () => false,
      present('#switch')
    )
    expect(steps).toEqual([])
  })

  it('resolves `requires` against visibility even for a moving step', () => {
    // `requires` asks "is the screen in this state", which is a question about
    // what the user can see — not about what happens to be in the document.
    const steps = resolveSteps(
      [{ key: 'find', element: '#panel', enter: () => {}, requires: '#list' }],
      () => false,
      present('#panel', '#list')
    )
    expect(steps).toEqual([])
  })
})

describe('dashboard tour steps', () => {
  const keys = (hasAnchor: (selector: string) => boolean) =>
    resolveDashboardSteps(hasAnchor).map((step) => step.key)

  it('shows a brand-new workspace four short steps', () => {
    // The whole point of the tour is that a first-time, non-technical user is
    // not buried. An empty workspace has nothing to search or analyse, so it
    // gets the launchpad and nothing else.
    expect(keys(present('[data-tour="create-form"]', '[data-tour="quick-start"]'))).toEqual([
      'welcome',
      'create',
      'quickstart',
      'finish',
    ])
  })

  it('shows a populated workspace at most six steps', () => {
    const all = keys(
      present(
        '[data-tour="create-form"]',
        '[data-tour="forms-list"]',
        '[data-tour="forms-toolbar"]',
        '[data-tour="insights-tab"]'
      )
    )

    expect(all).toEqual(['welcome', 'create', 'forms', 'organize', 'insights', 'finish'])
    expect(all.length).toBeLessThanOrEqual(6)
  })

  it('drops the search/filter step when there is nothing to filter', () => {
    // The toolbar renders even for an empty workspace, so presence of its
    // anchor is not enough — it only earns a step once forms exist.
    expect(
      keys(present('[data-tour="create-form"]', '[data-tour="forms-toolbar"]'))
    ).not.toContain('organize')
  })

  it('keeps only the bookends when the dashboard has not painted', () => {
    // `startTour` treats this as "nothing worth pointing at" and stays silent.
    expect(keys(() => false)).toEqual(['welcome', 'finish'])
  })
})

describe('form builder tour steps', () => {
  const keys = (hasAnchor: (selector: string) => boolean) =>
    resolveFormBuilderSteps(hasAnchor).map((step) => step.key)

  const DESKTOP_POPULATED = [
    '[data-tour="fields-list"]',
    '[data-tour="add-field"]',
    '[data-tour="ai-chat"]',
    '[data-tour="preview"]',
    '[data-tour="publish"]',
  ]

  it('shows a populated desktop editor at most seven steps', () => {
    // The builder is the densest screen in the product, which makes it the
    // easiest one to drown someone in. Seven is the ceiling, bookends included
    // — raised from six for the AI assistant, which is the one control here
    // nobody discovers on their own and the only one that edits the form
    // without the user touching a field.
    const all = keys(present(...DESKTOP_POPULATED))
    expect(all).toEqual(['welcome', 'fields', 'add', 'ai-chat', 'preview', 'publish', 'finish'])
    expect(all.length).toBeLessThanOrEqual(7)
  })

  it('drops the field-list step on a blank form', () => {
    // A brand-new form renders the empty state instead of the draggable list.
    // The `add` step still lands, because the empty state carries the very same
    // `data-tour="add-field"` anchor on its own button.
    const all = keys(
      present('[data-tour="add-field"]', '[data-tour="ai-chat"]', '[data-tour="preview"]', '[data-tour="publish"]')
    )
    expect(all).toEqual(['welcome', 'add', 'ai-chat', 'preview', 'publish', 'finish'])
    expect(all).not.toContain('fields')
  })

  it('drops the preview and assistant steps on a phone', () => {
    // On mobile the preview lives behind a tab and the assistant collapses into
    // the overflow menu, so neither is rendered and pointing at them would
    // highlight nothing.
    const all = keys(
      present('[data-tour="fields-list"]', '[data-tour="add-field"]', '[data-tour="publish"]')
    )
    expect(all).toEqual(['welcome', 'fields', 'add', 'publish', 'finish'])
  })

  it('keeps only the bookends when the editor has not painted', () => {
    expect(keys(() => false)).toEqual(['welcome', 'finish'])
  })

  it('never points at anything the editor does not expose', () => {
    // Guards against a step being added with a typo'd anchor that silently
    // never resolves. Every selector must appear in the desktop matrix above.
    const anchored = resolveFormBuilderSteps(() => true)
      .map((step) => step.element)
      .filter(Boolean)
    expect(anchored).toEqual(DESKTOP_POPULATED)
  })
})

describe('submissions tour steps', () => {
  const keys = (hasAnchor: (selector: string) => boolean) =>
    resolveSubmissionsSteps(hasAnchor).map((step) => step.key)

  const ANSWERED = [
    '[data-tour="form-sections"]',
    '[data-tour="submissions-table"]',
    '[data-tour="submissions-count"]',
    '[data-tour="submissions-search"]',
    '[data-tour="submissions-export"]',
  ]

  it('shows a form with responses at most six steps', () => {
    const all = keys(present(...ANSWERED))
    expect(all).toEqual(['welcome', 'sections', 'responses', 'find', 'export', 'finish'])
    expect(all.length).toBeLessThanOrEqual(6)
  })

  it('shows a form nobody has answered yet four steps, and says so', () => {
    // Searching, filtering and exporting nothing is busywork. What a user with
    // an unanswered form needs is where the responses will land and how to go
    // get some, which is what `awaiting` says.
    const all = keys(
      present(
        '[data-tour="form-sections"]',
        '[data-tour="submissions-table"]',
        '[data-tour="submissions-search"]',
        '[data-tour="submissions-export"]',
        '[data-tour="submissions-empty"]'
      )
    )
    expect(all).toEqual(['welcome', 'sections', 'awaiting', 'finish'])
  })

  it('never shows both the table step and the nothing-yet step', () => {
    // A filter that matches no rows renders the empty state on a form that
    // *does* have responses, so presence of the empty state is not enough on
    // its own — "nothing has come in yet" would be untrue there.
    const all = keys(present(...ANSWERED, '[data-tour="submissions-empty"]'))
    expect(all).toContain('responses')
    expect(all).not.toContain('awaiting')
  })

  it('keeps only the bookends when the screen has not painted', () => {
    expect(keys(() => false)).toEqual(['welcome', 'finish'])
  })

  it('never points at anything the screen does not expose', () => {
    const anchored = resolveSubmissionsSteps((selector) => selector !== '[data-tour="submissions-count"]')
      .map((step) => step.element)
      .filter(Boolean)
    expect(anchored).toEqual([
      '[data-tour="form-sections"]',
      '[data-tour="submissions-empty"]',
    ])
  })
})

describe('bulk send tour steps', () => {
  const keys = (hasNode: (selector: string) => boolean) =>
    resolveBulkSendSteps(() => false, hasNode).map((step) => step.key)

  const WIZARD = [
    '[data-tour="bulk-mode"]',
    '[data-tour="bulk-forms"]',
    '[data-tour="bulk-sources"]',
    '[data-tour="bulk-review"]',
    '[data-tour="bulk-cost"]',
  ]

  it('shows the wizard at most seven steps', () => {
    // The screen that spends the user's money earns the full ceiling: two of
    // its three panels are invisible from panel one, and the running price is
    // the one thing nobody should meet for the first time at the end.
    const all = keys(present(...WIZARD))
    expect(all).toEqual([
      'welcome',
      'mode',
      'form',
      'recipients',
      'review',
      'cost',
      'finish',
    ])
    expect(all.length).toBeLessThanOrEqual(7)
  })

  it('resolves every step from panel one, where the tour actually starts', () => {
    // The proof that the presence probe is doing its job: panels two and three
    // are `v-show`-hidden at this moment and measure zero, and the tour is
    // still seven steps long. With visibility alone it would be four.
    expect(resolveBulkSendSteps(() => false, () => true).map((step) => step.key)).toHaveLength(7)
  })

  it('keeps only the bookends when the wizard has not painted', () => {
    expect(keys(() => false)).toEqual(['welcome', 'finish'])
  })

  it('never points at anything the wizard does not expose', () => {
    const anchored = resolveBulkSendSteps(() => true)
      .map((step) => step.element)
      .filter(Boolean)
    expect(anchored).toEqual(WIZARD)
  })

  it('sends every step to the panel it lives on, backwards included', () => {
    // Going *back* from a panel-two step to a panel-one step has to return the
    // wizard as reliably as going forward, so no step may be left without a
    // destination — including the bookends, which is where a replay lands.
    const visited: number[] = []
    const steps = buildBulkSendSteps((pane: number) => visited.push(pane))

    expect(steps.every((step) => typeof step.enter === 'function')).toBe(true)

    for (const step of steps) step.enter!()
    expect(visited).toEqual([0, 0, 0, 1, 2, 2, 2])
  })
})

describe('contacts tour steps', () => {
  const keys = (hasAnchor: (selector: string) => boolean) =>
    resolveContactsSteps(hasAnchor).map((step) => step.key)

  const POPULATED = [
    '[data-tour="contacts-add"]',
    '[data-tour="contacts-tools"]',
    '[data-tour="contacts-filters"]',
    '[data-tour="contacts-list"]',
    '[data-tour="nav-bulk-send"]',
  ]

  it('shows a populated address book at most seven steps', () => {
    const all = keys(present(...POPULATED))
    expect(all).toEqual(['welcome', 'add', 'tools', 'find', 'list', 'send', 'finish'])
    expect(all.length).toBeLessThanOrEqual(7)
  })

  it('shows an empty address book what to put in it instead of how to search it', () => {
    const all = keys(
      present(
        '[data-tour="contacts-add"]',
        '[data-tour="contacts-tools"]',
        '[data-tour="contacts-filters"]',
        '[data-tour="contacts-empty"]',
        '[data-tour="nav-bulk-send"]'
      )
    )
    expect(all).toEqual(['welcome', 'add', 'tools', 'empty', 'send', 'finish'])
    expect(all).not.toContain('find')
  })

  it('never shows both the list step and the nothing-here-yet step', () => {
    const all = keys(present(...POPULATED, '[data-tour="contacts-empty"]'))
    expect(all).toContain('list')
    expect(all).not.toContain('empty')
  })

  it('says nothing about an empty book when it was a filter that emptied it', () => {
    // The "no results" card carries no anchor of its own, so a mistyped search
    // gets neither step — "your address book is empty" would be false, and
    // "here is your list" would be pointing at a shrug.
    const all = keys(
      present(
        '[data-tour="contacts-add"]',
        '[data-tour="contacts-tools"]',
        '[data-tour="contacts-filters"]',
        '[data-tour="nav-bulk-send"]'
      )
    )
    expect(all).toEqual(['welcome', 'add', 'tools', 'send', 'finish'])
  })

  it('keeps only the bookends when the screen has not painted', () => {
    expect(keys(() => false)).toEqual(['welcome', 'finish'])
  })

  it('never points at anything the screen does not expose', () => {
    // Guards against a step being added with a typo'd anchor that silently
    // never resolves. Two probes, because `list` and `empty` exclude each
    // other by design and no single DOM can produce both.
    const anchors = new Set(
      [
        ...resolveContactsSteps(() => true),
        ...resolveContactsSteps((selector) => selector !== '[data-tour="contacts-list"]'),
      ]
        .map((step) => step.element)
        .filter(Boolean)
    )

    expect([...anchors].sort()).toEqual(
      [
        '[data-tour="contacts-add"]',
        '[data-tour="contacts-tools"]',
        '[data-tour="contacts-filters"]',
        '[data-tour="contacts-list"]',
        '[data-tour="contacts-empty"]',
        '[data-tour="nav-bulk-send"]',
      ].sort()
    )
  })
})

describe('tour copy', () => {
  const TOURS = [
    {
      prefix: 'dashboard.tour',
      read: (bundle: Record<string, any>) => bundle.dashboard.tour,
      steps: ['welcome', 'create', 'quickstart', 'forms', 'organize', 'insights', 'finish'],
    },
    {
      prefix: 'editor.tour',
      read: (bundle: Record<string, any>) => bundle.editor.tour,
      steps: ['welcome', 'fields', 'add', 'ai-chat', 'preview', 'publish', 'finish'],
    },
    {
      prefix: 'forms.submissions.tour',
      read: (bundle: Record<string, any>) => bundle.forms.submissions.tour,
      steps: ['welcome', 'sections', 'responses', 'awaiting', 'find', 'export', 'finish'],
    },
    {
      prefix: 'bulk_send.tour',
      read: (bundle: Record<string, any>) => bundle.bulk_send.tour,
      steps: ['welcome', 'mode', 'form', 'recipients', 'review', 'cost', 'finish'],
    },
    {
      prefix: 'contacts.tour',
      read: (bundle: Record<string, any>) => bundle.contacts.tour,
      steps: ['welcome', 'add', 'tools', 'find', 'list', 'empty', 'send', 'finish'],
    },
  ]

  const BUNDLES: [string, unknown][] = [
    ['he.json', he],
    ['en.json', en],
  ]

  for (const { prefix, read, steps } of TOURS) {
    describe(prefix, () => {
      it.each(BUNDLES)('%s defines a title and description for every step', (_name, bundle) => {
        const tour = read(bundle as Record<string, any>)

        for (const key of [
          'progress',
          'next',
          'previous',
          'done',
          'skip',
          'replay',
          'replay_hint',
        ]) {
          expect(tour[key], `${prefix}.${key}`).toBeTruthy()
        }

        for (const step of steps) {
          expect(tour.steps[step]?.title, `${prefix}.steps.${step}.title`).toBeTruthy()
          expect(tour.steps[step]?.description, `${prefix}.steps.${step}.description`).toBeTruthy()
        }
      })

      it.each(BUNDLES)('%s defines no copy for a step that does not exist', (_name, bundle) => {
        // Orphaned copy is how a tour quietly grows: a step gets removed, its
        // strings stay, and the next person re-adds the step from the strings.
        expect(Object.keys(read(bundle as Record<string, any>).steps).sort()).toEqual(
          [...steps].sort()
        )
      })

      it.each(BUNDLES)('%s progress text carries both driver.js counters', (_name, bundle) => {
        // `progressText` is handed to driver.js with `{current}`/`{total}`
        // resolved to its own `{{current}}`/`{{total}}` tokens — dropping
        // either leaves the step counter permanently blank.
        const progress = read(bundle as Record<string, any>).progress
        expect(progress).toContain('{current}')
        expect(progress).toContain('{total}')
      })

      it('he and en share the exact same key set', () => {
        const flatten = (node: unknown, path = ''): string[] =>
          node && typeof node === 'object'
            ? Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
                flatten(v, path ? `${path}.${k}` : k)
              )
            : [path]

        expect(flatten(read(he as Record<string, any>)).sort()).toEqual(
          flatten(read(en as Record<string, any>)).sort()
        )
      })

      it('keeps every Hebrew step description short enough to read at a glance', () => {
        // A popover people actually read is one or two lines. Anything past
        // this is a paragraph, and a paragraph in an overlay gets skipped.
        const tour = read(he as Record<string, any>)
        for (const step of steps) {
          expect(
            tour.steps[step].description.length,
            `${prefix}.steps.${step}.description is too long`
          ).toBeLessThanOrEqual(110)
        }
      })
    })
  }
})
