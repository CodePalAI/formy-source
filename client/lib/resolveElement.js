/**
 * Resolve a template ref to the DOM Element it actually points at.
 *
 * `@vueuse/core`'s `unrefElement` is `value?.$el ?? value`, and its
 * `useResizeObserver` only skips *falsy* targets before calling
 * `observer.observe(target)`. That combination is a trap for component refs:
 *
 * A component whose render root is a Fragment — multiple roots, a root
 * `v-if`/`v-for`, or a component that ultimately renders a scoped slot —
 * exposes the fragment's **start anchor** as `$el`. Vue creates that anchor
 * with `document.createTextNode('')`, so `$el` is a Text node: truthy, not an
 * Element, and `ResizeObserver.observe()` throws
 * `parameter 1 is not of type 'Element'` on it.
 *
 * Nuxt UI's `UButton` is exactly this shape (`UButton` -> `ULink` ->
 * `NuxtLink custom`, which renders its slot and therefore a Fragment), which
 * is why `mentionButton.value.$el` is a Text node in the browser even though
 * it is a plain `<button>` when stubbed in tests.
 *
 * Walking to `nextElementSibling` is how Vue's own ecosystem recovers the
 * intended element from a fragment anchor (reka-ui's `useForwardExpose` does
 * the same), because the anchor is inserted immediately before the fragment's
 * children.
 *
 * @param {unknown} value A template ref value: an Element, a component public
 *   instance, or nullish.
 * @returns {Element | null} The element, or `null` when there isn't one — which
 *   is what every DOM observer wants, since they all skip nullish targets.
 */
export function resolveElement(value) {
  if (typeof Element === 'undefined') return null

  const node = value?.$el ?? value
  if (node instanceof Element) return node

  const sibling = node?.nextElementSibling
  return sibling instanceof Element ? sibling : null
}

export default resolveElement
