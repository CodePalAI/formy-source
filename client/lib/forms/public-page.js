/**
 * The element a form's respondent-facing theme is applied to.
 *
 * Deliberately *not* `<html>`. `plugins/force-light.client.ts` locks the app
 * shell to light and strips `dark` back off `<html>` through a MutationObserver,
 * so a form whose owner chose "dark" rendered light for every respondent — the
 * setting existed in the editor and did nothing. That observer watches only
 * `<html>`'s own attributes, so `<body>` is outside the lock, and the `dark`
 * variant matches `.dark` on any ancestor. Theming `<body>` therefore covers
 * the whole page, including `#app`'s `bg-white` (see the
 * `:where(.dark .bg-white)` rule in css/app.css) and the `body.dark *` border
 * rule that had never been able to match.
 */
export function getThemeRoot () {
  return typeof document === 'undefined' ? null : document.body
}

let darkModeNodeParent = getThemeRoot()

/**
 * The class a public form page used to be concealed with while a form that
 * follows the device waited for the app to theme it. Nothing adds it any more —
 * see `publicFormCanvasScript` — and it has no CSS left. The page still strips
 * it, with the older `hidden`, from HTML rendered before that change.
 */
export const AWAITING_COLOR_SCHEME_CLASS = 'formy-awaiting-color-scheme'

/**
 * Marks the page canvas as belonging to the embedder rather than to us, so the
 * decorative gradient on html/body stops painting over the host site. Styled in
 * css/app.css.
 */
export const TRANSPARENT_CANVAS_CLASS = 'formy-transparent-canvas'

/**
 * An inline script for the very top of a public form's <body>. It settles what
 * the first paint depends on but the server cannot know: whether the device is
 * in dark mode, for a form that follows it (`dark_mode: 'auto'`), and whether
 * the page is framed, for a form with a transparent background. It runs before
 * anything in <body> is parsed, so the first frame is already right.
 *
 * Those forms used to ship concealed instead — `visibility: hidden` on <html>
 * until the app had booted and themed the page, with a CSS failsafe after
 * 1.2s. Most forms follow the device, so most respondents saw nothing until
 * the whole app had downloaded and run. On a slow phone the failsafe won that
 * race and revealed the page in the wrong theme anyway.
 *
 * `handleDarkMode` and `handleTransparentMode` still run at hydration: they
 * keep the page following the device, and they agree with what this did.
 * Each step is guarded on its own, so a failure costs only the first frame and
 * never stops the page. Returns null when there is nothing to settle.
 */
export function publicFormCanvasScript ({ followsDevice = false, transparent = false } = {}) {
  const steps = []
  if (followsDevice) {
    steps.push("if(matchMedia('(prefers-color-scheme: dark)').matches){b.classList.add('dark');b.style.colorScheme='dark'}")
  }
  // The same test as composables/useIsIframe.js.
  if (transparent) {
    steps.push(`if(window.location!==window.parent.location||window.frameElement!==null)b.classList.add('${TRANSPARENT_CANVAS_CLASS}')`)
  }
  if (!steps.length) return null
  return `(function(){var b=document.body;${steps.map(step => `try{${step}}catch(e){}`).join('')}})()`
}

/**
 * Handle form public pages dark mode and transparent mode
 */
export function handleDarkMode (darkMode, elem = null) {
  if (import.meta.server)
    return

  darkModeNodeParent = elem ?? getThemeRoot()

  // Dark mode
  if (['dark', 'light'].includes(darkMode))
    return handleDarkModeToggle(darkMode === 'dark')

  // Case auto
  handleDarkModeToggle(
    window.matchMedia('(prefers-color-scheme: dark)').matches
  )

  // Create listener
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener('change', handleDarkModeToggle)
}

export function useClassWatcher (elem, className) {
  const hasClass = ref(false)

  const updateClassPresence = () => {
    hasClass.value = elem.value?.classList.contains(className) ?? false
  }

  let observer = null

  const startObserving = () => {
    if (elem.value) {
      updateClassPresence()
      observer = new MutationObserver(updateClassPresence)
      observer.observe(elem.value, { attributes: true, attributeFilter: ['class'] })
    }
  }

  const stopObserving = () => {
    if (observer) {
      observer.disconnect()
      observer = null
    }
  }

  onMounted(() => {
    watch(elem, (newElem, oldElem, onCleanup) => {
      stopObserving()
      startObserving()
      onCleanup(stopObserving)
    }, { immediate: true })
  })

  onUnmounted(() => {
    stopObserving()
  })

  return computed(() => hasClass.value)
}

export function useDarkMode (elem = ref(null)) {
  // Define a computed property to handle the element reference reactively
  const effectiveElem = computed(() => {
    return elem.value || getThemeRoot()
  })

  // Pass the computed property to useClassWatcher
  return useClassWatcher(effectiveElem, 'dark')
}

export function darkModeEnabled (elem = ref(null)) {
  return useDarkMode(elem)
}

function handleDarkModeToggle (enabled) {
  if (enabled !== false && enabled !== true) {
    // if we received an event
    enabled = enabled.matches
  }
  if (!darkModeNodeParent) return

  enabled
    ? darkModeNodeParent.classList.add('dark')
    : darkModeNodeParent.classList.remove('dark')

  // Native controls — date pickers, select menus, scrollbars — are painted by
  // the browser from `color-scheme`, not from our classes. Without this a dark
  // form still shows a white date picker.
  if (darkModeNodeParent.style) {
    darkModeNodeParent.style.colorScheme = enabled ? 'dark' : ''
  }
}

export function disableDarkMode () {
  if (import.meta.server)
    return
  const themeRoot = getThemeRoot()
  themeRoot?.classList.remove('dark')
  if (themeRoot?.style) themeRoot.style.colorScheme = ''
  // Remove event listener
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .removeEventListener('change', handleDarkModeToggle)
}

export function handleTransparentMode (transparentModeEnabled) {
  if (import.meta.server)
    return
  if (!useIsIframe() || !transparentModeEnabled)
    return

  const app = document.getElementById('app')
  app.classList.remove('bg-white')
  app.classList.remove('dark:bg-notion-dark')
  app.classList.add('bg-transparent')
  document.body.classList.add('bg-transparent')
  // `bg-transparent` clears background-color only. The page canvas is painted
  // from a `background` shorthand on html/body that carries a gradient image,
  // so it needs clearing too or the embed is not transparent at all — see the
  // `.formy-transparent-canvas` rule in css/app.css.
  document.body.classList.add(TRANSPARENT_CANVAS_CLASS)
}

const FIRST_FORM_ELEMENT_SELECTOR = 'input,button,textarea,[role="button"]'

// `overflow: hidden` still creates a scrollport the browser can scroll
// programmatically, so it counts here just like `auto`/`scroll`.
const SCROLLPORT_OVERFLOW = /\b(auto|scroll|hidden|overlay)\b/

/**
 * Public form pages start with the respondent-facing header (cover image, logo,
 * title and description). Scope the auto-focus lookup to the rendered form so
 * page chrome injected outside of it can never win the race.
 */
export function getPublicFormRoot (doc) {
  const container = doc?.getElementById?.('public-form')
  return container?.querySelector('form') ?? container ?? null
}

export function findFirstFocusableFormElement (root) {
  if (!root?.querySelectorAll) return null
  for (const ele of root.querySelectorAll(FIRST_FORM_ELEMENT_SELECTOR)) {
    if (ele.offsetWidth !== 0 || ele.offsetHeight !== 0) return ele
  }
  return null
}

/**
 * `HTMLElement.focus()` scrolls every scrollport between the element and the
 * viewport until the element is fully revealed. It therefore only leaves the
 * page untouched when the element is *already* fully visible.
 */
export function isVisibleWithoutScrolling (element, win) {
  const doc = win?.document
  if (!element?.getBoundingClientRect || !doc) return false

  const rect = element.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return false

  const viewportHeight = win.innerHeight || doc.documentElement?.clientHeight || 0
  const viewportWidth = win.innerWidth || doc.documentElement?.clientWidth || 0
  if (!viewportHeight || !viewportWidth) return false
  if (rect.top < 0 || rect.left < 0 || rect.bottom > viewportHeight || rect.right > viewportWidth) return false

  let parent = element.parentElement
  while (parent && parent !== doc.body && parent !== doc.documentElement) {
    const style = win.getComputedStyle?.(parent)
    const isScrollport = !!style && SCROLLPORT_OVERFLOW.test(
      `${style.overflow ?? ''} ${style.overflowX ?? ''} ${style.overflowY ?? ''}`
    )
    if (isScrollport) {
      const bounds = parent.getBoundingClientRect()
      if (
        rect.top < bounds.top || rect.bottom > bounds.bottom ||
        rect.left < bounds.left || rect.right > bounds.right
      ) return false
    }
    parent = parent.parentElement
  }

  return true
}

/**
 * Auto-focus the first field of a public form — but never at the cost of
 * scrolling the respondent past the form header. Forms with a tall header push
 * the first field below the fold, and focusing it there made the browser jump
 * mid-form, hiding the cover image, title and instructions. In that case we
 * leave the page at the top and skip the focus entirely.
 *
 * Returns `true` when a field was focused.
 */
export function focusOnFirstFormElement (targetWindow = null) {
  if (import.meta.server) return false

  const win = targetWindow ?? (typeof window === 'undefined' ? null : window)
  if (!win?.document) return false

  const element = findFirstFocusableFormElement(getPublicFormRoot(win.document))
  if (typeof element?.focus !== 'function') return false
  if (!isVisibleWithoutScrolling(element, win)) return false

  element.focus({ preventScroll: true })
  return true
}
