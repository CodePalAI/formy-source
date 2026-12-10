import { useHead } from '#imports'

/**
 * A studio template page keeps its save at the bottom of the screen. While
 * such a page is shown, nothing hides under it: a field reached with the
 * keyboard scrolls to sit above the bar (and, on a phone, below the app's top
 * bar), and below the wide layout the app's floating admin actions (the plan
 * switcher, bottom corner) step aside. Leaving the page brings everything back.
 */
export function useStudioSaveBarClear() {
  useHead({
    style: [{
      key: 'studio-template-save-bar-clear',
      innerHTML: 'html { scroll-padding-block-end: 7.5rem; } @media (max-width: 1023px) { html { scroll-padding-block: 4.75rem 10rem; } #admin-actions { display: none !important; } }',
    }],
  })
}
