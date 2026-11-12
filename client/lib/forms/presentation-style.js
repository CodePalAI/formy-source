/**
 * Canonical presentation-style transition helper.
 *
 * OpnForm v1.13.1 defines two presentation styles for a form:
 *   - 'classic' → multi-input per page, supports layout blocks + multi-page flows.
 *   - 'focused' → Typeform-like one-question-at-a-time flow.
 *
 * Multiple UI surfaces let the user switch style (the create-flow modal style
 * picker, the in-editor settings panel `PresentationStyleSwitch`, and the
 * navbar style chip in `FormEditorNavbar`). Historically these surfaces drifted
 * in subtle ways (e.g. the navbar chip flipped only `presentation_style` while
 * the settings switch also seeded focused defaults and pruned incompatible
 * blocks). This helper is the single source of truth for style transitions
 * so all three surfaces apply the exact same invariants.
 *
 * Side effects on `form` (mutated in place):
 *   focused → size='lg', ensure settings object, navigation_arrows default true,
 *             focused-component enablement (selectors / toggles), optional first-block image seed.
 *   classic → size='md', disable focused-only components.
 */

import seedFocusedFirstBlockImage from '~/lib/forms/seed-focused-image'
import { ensureSettingsObject } from '~/composables/forms/initForm'
import blocksTypes from '~/data/blocks_types.json'

const STYLES = ['classic', 'focused']

function isStyle(value) {
  return STYLES.includes(value)
}

/**
 * Names of block types that cannot exist in the target presentation style,
 * derived from the static block-types catalog.
 */
function unsupportedBlockNamesFor(target) {
  return new Set(
    Object.values(blocksTypes)
      .filter(def => !(def.available_in || ['classic', 'focused']).includes(target))
      .map(def => def.name)
  )
}

/**
 * Returns the list of blocks that would be removed when switching `form` to
 * the given target style. Each entry is `{ type, title, name }` so callers
 * can render a confirmation list.
 */
export function computeBlocksToRemove(form, target) {
  if (!form || !isStyle(target)) return []
  const disallowed = unsupportedBlockNamesFor(target)
  const props = Array.isArray(form.properties) ? form.properties : []
  return props
    .filter(p => p && disallowed.has(p.type))
    .map(p => ({ type: p.type, title: blocksTypes[p.type]?.title || p.type, name: p.name }))
}

function enableFocusedComponents(form) {
  if (!form || !Array.isArray(form.properties)) return
  form.properties.forEach(field => {
    if (!field) return
    if (['select', 'multi_select'].includes(field.type)) {
      const options = field[field.type]?.options || []
      if (options.length <= 4) {
        if (field.use_focused_selector === false) {
          delete field.use_focused_selector
        }
        field.without_dropdown = false
        field.allow_creation = false
      } else {
        field.use_focused_selector = false
      }
    }
    if (field.type === 'checkbox' && field.use_focused_toggle === false) {
      delete field.use_focused_toggle
    }
  })
}

function disableFocusedComponents(form) {
  if (!form || !Array.isArray(form.properties)) return
  form.properties.forEach(field => {
    if (!field) return
    if (['select', 'multi_select'].includes(field.type)) {
      delete field.use_focused_selector
    }
    if (field.type === 'checkbox') {
      delete field.use_focused_toggle
      delete field.focused_checkbox_style
    }
  })
}

function pruneIncompatibleBlocks(form, target) {
  if (!form || !Array.isArray(form.properties)) return
  const disallowed = unsupportedBlockNamesFor(target)
  if (disallowed.size === 0) return
  form.properties = form.properties.filter(p => !(p && disallowed.has(p.type)))
}

/**
 * Apply a presentation-style transition to a form-content object.
 *
 * @param {Object} options
 * @param {Object} options.form         The reactive working-form content (mutated).
 * @param {'classic'|'focused'} options.target Target presentation style.
 * @param {boolean} [options.prune=false]  Remove blocks unsupported by the target style.
 * @param {boolean} [options.seedImage=true]  When switching to focused, seed the first block's image.
 * @param {boolean} [options.autoNextEnabled=false]  Seed the optional auto-next setting.
 * @returns {boolean} true when the transition was applied.
 */
export function applyPresentationStyle({ form, target, prune = false, seedImage = true, autoNextEnabled = false } = {}) {
  if (!form || !isStyle(target)) return false

  if (prune) {
    pruneIncompatibleBlocks(form, target)
  }

  form.presentation_style = target

  if (target === 'focused') {
    form.size = 'lg'
    ensureSettingsObject(form)
    if (form.settings.navigation_arrows === undefined) {
      form.settings.navigation_arrows = true
    }
    if (autoNextEnabled && form.settings.auto_next === undefined) {
      form.settings.auto_next = true
    }
    enableFocusedComponents(form)
    if (seedImage) {
      seedFocusedFirstBlockImage(form)
    }
  } else {
    form.size = 'md'
    disableFocusedComponents(form)
  }

  return true
}

export default applyPresentationStyle
