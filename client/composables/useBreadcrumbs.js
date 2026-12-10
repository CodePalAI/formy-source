/**
 * Dashboard breadcrumbs.
 *
 * The dashboard is used by people who do not think in URLs. Before this, a
 * deep page such as `/forms/{slug}/show/submissions` offered a single
 * "חזרה להטפסים שלי" link, which said where one link went but never said where
 * the reader currently *was* — three levels down, in one tab of one form. The
 * trail replaces that with the whole path:
 *
 *   הטפסים שלי › ניהול הטופס ״שם הטופס״ › תגובות
 *
 * Two pieces live here:
 *
 * 1. `useBreadcrumbs()` — builders for the crumbs that repeat across pages
 *    (the dashboard root, a form hub). Keeping the label *and* the target in
 *    one place is what stops "הטפסים שלי" from drifting into "בית" on one
 *    screen and "דף הבית" on the next.
 *
 * 2. `useChildBreadcrumbs()` / `useChildBreadcrumbsState()` — a small
 *    parent↔child channel. Nested route groups (`forms/[slug]/show.vue`,
 *    `admin.vue`) render one trail in the parent, but the deepest label is
 *    often only known to the child page that loaded the record. The child
 *    publishes its extra crumbs; the parent appends them.
 *
 * Pages render `<AppBreadcrumbs :items="…" />` themselves rather than having
 * the layout do it, because every dashboard page centres its content on a
 * different max width — a layout-level bar could not line up with all of them.
 * `test/unit/dashboard-breadcrumb-coverage.test.ts` is what keeps a new page
 * from quietly shipping without one.
 */

import { isolate } from '~/lib/bidi.js'

/** Nuxt payload key for the crumbs published by a nested child page. */
export const CHILD_BREADCRUMBS_STATE_KEY = 'app:breadcrumbs:child'

/**
 * Identifies which page component currently owns the child crumbs.
 *
 * During a client-side route change the incoming page's `setup()` runs before
 * the outgoing page's scope is disposed. Without an owner token the outgoing
 * page's cleanup would wipe crumbs the incoming page had already published.
 */
let ownerSequence = 0

/**
 * @param {Array | Function | import('vue').Ref} source
 * @returns {Array<object>}
 */
function resolveItems(source) {
  const value = typeof source === 'function' ? source() : unref(source)
  return Array.isArray(value) ? value.filter(Boolean) : []
}

/**
 * Read side: the crumbs published by the currently mounted child page.
 *
 * @returns {import('vue').Ref<{ owner: string | null, items: Array<object> }>}
 */
export function useChildBreadcrumbsState() {
  return useState(CHILD_BREADCRUMBS_STATE_KEY, () => ({ owner: null, items: [] }))
}

/**
 * Write side: called by a nested page to append crumbs to the trail its parent
 * route renders. Automatically cleans up when the page unmounts.
 *
 * @param {Array | Function | import('vue').Ref} source - crumbs to append
 */
export function useChildBreadcrumbs(source) {
  const state = useChildBreadcrumbsState()
  const owner = `breadcrumbs-${++ownerSequence}`

  const stop = watch(
    () => resolveItems(source),
    (items) => {
      state.value = { owner, items }
    },
    { immediate: true, deep: true },
  )

  onScopeDispose(() => {
    stop()
    if (state.value.owner === owner) {
      state.value = { owner: null, items: [] }
    }
  })

  return state
}

/**
 * Builders for the crumbs shared across dashboard pages.
 *
 * @returns {{ dashboardCrumb: Function, formCrumb: Function, adminCrumb: Function }}
 */
export function useBreadcrumbs() {
  const { t } = useI18n()

  /** The dashboard root — always the first crumb of every dashboard trail. */
  const dashboardCrumb = (overrides = {}) => ({
    label: t('breadcrumbs.dashboard'),
    icon: 'i-heroicons-home',
    to: { name: 'home' },
    ...overrides,
  })

  /**
   * A form's management hub. Named rather than generic ("ניהול הטופס ״X״"
   * instead of "טופס") so the trail reads as a sentence to someone who owns a
   * dozen forms and recognises them by name, not by position in a list.
   *
   * The title is wrapped in a Unicode isolate (`isolate`): an English title that
   * ends in punctuation ("Event RSVP!") otherwise has the "!" pulled to the
   * wrong end by the Hebrew around it.
   */
  const formCrumb = (form, overrides = {}) => ({
    label: form?.title
      ? t('breadcrumbs.form', { title: isolate(form.title) })
      : t('breadcrumbs.form_fallback'),
    to: form?.slug
      ? { name: 'forms-slug-show-submissions', params: { slug: form.slug } }
      : undefined,
    ...overrides,
  })

  /** The staff backoffice root. */
  const adminCrumb = (overrides = {}) => ({
    label: t('breadcrumbs.admin'),
    icon: 'i-heroicons-shield-check',
    to: { name: 'admin' },
    ...overrides,
  })

  return { dashboardCrumb, formCrumb, adminCrumb }
}
