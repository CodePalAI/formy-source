// A page break shipped with a grip you could not drag.
//
// The row is special-cased in the template — it is a structural divider, not a
// field — and its grip was copied without `field-drag-handle`, the class
// VueDraggable's `handle` selector looks for. Visually identical, completely
// inert: an author could see the handle, press it, and nothing moved.
//
// The fix folds the drag hook into `dragHandleClasses`, so rendering a grip and
// being draggable are the same act. These tests pin that, and they are written
// against *every* grip in the file rather than against the page break, because
// the next special-cased row would otherwise reintroduce the same bug.

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const source = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormFieldsEditor.vue'),
  'utf8',
)

/** The class VueDraggable is configured to accept a drag from. */
const dragHandleSelector = () => {
  const match = source.match(/handle="\.([\w-]+)"/)
  expect(match, 'FormFieldsEditor must configure a drag handle selector').toBeTruthy()
  return match![1]
}

/** Every `<button>` in the template that renders the grip icon. */
const gripButtons = () => {
  const buttons = source.match(/<button\b[\s\S]*?<\/button>/g) || []
  return buttons.filter((html) => html.includes('heroicons:bars-2'))
}

describe('FormFieldsEditor drag handles', () => {
  it('carries the drag hook inside dragHandleClasses, not on the call sites', () => {
    const selector = dragHandleSelector()
    const classes = source.match(/const dragHandleClasses = '([^']+)'/)
    expect(classes, 'dragHandleClasses must be a plain class string').toBeTruthy()
    expect(
      classes![1].split(/\s+/),
      `dragHandleClasses must contain .${selector} so every grip is draggable`,
    ).toContain(selector)
  })

  it('gives every grip in the list the same handle, including the page break', () => {
    const buttons = gripButtons()
    // Page break + regular field. If a third row type appears, it is covered too.
    expect(buttons.length, 'expected at least the page-break and field grips').toBeGreaterThanOrEqual(2)
    for (const html of buttons) {
      expect(html, `a grip button is missing :class="dragHandleClasses"\n${html}`)
        .toMatch(/:class="dragHandleClasses"/)
    }
  })

  it('stops a grip click from also opening the field settings', () => {
    for (const html of gripButtons()) {
      expect(html, `a grip button is missing @click.stop\n${html}`).toContain('@click.stop')
    }
  })

  it('names every grip for assistive technology', () => {
    for (const html of gripButtons()) {
      expect(html, `a grip button is missing an aria-label\n${html}`)
        .toMatch(/:aria-label="\$t\('editor\.form_field\.drag_field'/)
    }
  })

  it('keeps the grip usable on touch, where the browser would scroll instead', () => {
    const classes = source.match(/const dragHandleClasses = '([^']+)'/)![1].split(/\s+/)
    expect(classes, 'a drag handle must opt out of touch scrolling').toContain('touch-none')
    expect(classes, 'a drag handle must look draggable').toContain('cursor-grab')
    expect(classes, 'a mobile grip must be at least 36px in both dimensions').toEqual(
      expect.arrayContaining(['h-9', 'w-9']),
    )
  })

  it('makes keyboard reordering discoverable on every grip', () => {
    for (const html of gripButtons()) {
      expect(html).toContain(':aria-describedby="reorderHintId"')
      expect(html).toContain('aria-keyshortcuts="ArrowUp ArrowDown"')
      expect(html).toContain('@keydown="onReorderKeydown(index, $event)"')
    }
  })
})
