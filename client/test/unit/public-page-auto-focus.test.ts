// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  findFirstFocusableFormElement,
  focusOnFirstFormElement,
  getPublicFormRoot,
  isVisibleWithoutScrolling,
} from '../../lib/forms/public-page.js'

const VIEWPORT = { width: 390, height: 664 }

/**
 * happy-dom has no layout engine, so geometry and paint-dependent metrics are
 * pinned per element. `rect` is expressed the way the browser reports it:
 * relative to the viewport, at the current scroll offset.
 */
const layout = (element, { top, height = 41, left = 16, width = 358 }) => {
  Object.defineProperty(element, 'offsetWidth', { value: width, configurable: true })
  Object.defineProperty(element, 'offsetHeight', { value: height, configurable: true })
  element.getBoundingClientRect = () => ({
    top,
    bottom: top + height,
    left,
    right: left + width,
    width,
    height,
    x: left,
    y: top,
  })
  return element
}

const renderPublicForm = (bodyHtml) => {
  document.body.innerHTML = bodyHtml
  return document
}

beforeEach(() => {
  window.innerWidth = VIEWPORT.width
  window.innerHeight = VIEWPORT.height
  document.body.innerHTML = ''
})

describe('getPublicFormRoot', () => {
  it('scopes to the rendered form so page chrome cannot win the race', () => {
    renderPublicForm(`
      <button id="cookie-banner">accept</button>
      <div id="public-form"><div class="wrap"><form id="the-form"><input id="first"></form></div></div>
    `)

    expect(getPublicFormRoot(document)?.id).toBe('the-form')
  })

  it('falls back to the page container when no form is rendered yet', () => {
    renderPublicForm('<div id="public-form"><p>loading</p></div>')

    expect(getPublicFormRoot(document)?.id).toBe('public-form')
  })

  it('returns null when the public form page is not mounted', () => {
    renderPublicForm('<div id="something-else"></div>')

    expect(getPublicFormRoot(document)).toBeNull()
  })
})

describe('findFirstFocusableFormElement', () => {
  it('skips zero-sized (hidden) controls', () => {
    renderPublicForm(`
      <div id="public-form"><form>
        <input id="hidden-field">
        <input id="visible-field">
      </form></div>
    `)
    layout(document.getElementById('hidden-field'), { top: 0, height: 0, width: 0 })
    layout(document.getElementById('visible-field'), { top: 120 })

    expect(findFirstFocusableFormElement(getPublicFormRoot(document))?.id).toBe('visible-field')
  })
})

describe('isVisibleWithoutScrolling', () => {
  const mount = (top) => {
    renderPublicForm('<div id="public-form"><form><input id="field"></form></div>')
    return layout(document.getElementById('field'), { top })
  }

  it('accepts a field that already sits fully inside the viewport', () => {
    expect(isVisibleWithoutScrolling(mount(120), window)).toBe(true)
  })

  it('rejects a field pushed below the fold by a tall form header', () => {
    expect(isVisibleWithoutScrolling(mount(1328), window)).toBe(false)
  })

  it('rejects a field that is only partially visible at the bottom edge', () => {
    expect(isVisibleWithoutScrolling(mount(VIEWPORT.height - 10), window)).toBe(false)
  })

  it('rejects a field scrolled above the top of the viewport', () => {
    expect(isVisibleWithoutScrolling(mount(-5), window)).toBe(false)
  })

  it('rejects a field clipped by a scrollport ancestor', () => {
    renderPublicForm(`
      <div id="public-form"><form>
        <div id="pane" style="overflow: hidden"><input id="field"></div>
      </form></div>
    `)
    const pane = document.getElementById('pane')
    pane.getBoundingClientRect = () => ({
      top: 0, bottom: 100, left: 0, right: VIEWPORT.width, width: VIEWPORT.width, height: 100, x: 0, y: 0,
    })
    const field = layout(document.getElementById('field'), { top: 200 })

    expect(isVisibleWithoutScrolling(field, window)).toBe(false)
  })

  it('ignores non-scrolling ancestors that merely overlap the field', () => {
    renderPublicForm(`
      <div id="public-form"><form>
        <div id="pane" style="overflow: visible"><input id="field"></div>
      </form></div>
    `)
    const pane = document.getElementById('pane')
    pane.getBoundingClientRect = () => ({
      top: 0, bottom: 100, left: 0, right: VIEWPORT.width, width: VIEWPORT.width, height: 100, x: 0, y: 0,
    })
    const field = layout(document.getElementById('field'), { top: 200 })

    expect(isVisibleWithoutScrolling(field, window)).toBe(true)
  })
})

describe('focusOnFirstFormElement', () => {
  it('focuses the first field of a short form without scrolling the page', () => {
    renderPublicForm('<div id="public-form"><form><input id="field"></form></div>')
    const field = layout(document.getElementById('field'), { top: 200 })
    const focus = vi.spyOn(field, 'focus')

    expect(focusOnFirstFormElement(window)).toBe(true)
    expect(focus).toHaveBeenCalledWith({ preventScroll: true })
  })

  it('leaves the page at the top when the first field is below the fold', () => {
    renderPublicForm('<div id="public-form"><form><input id="field"></form></div>')
    const field = layout(document.getElementById('field'), { top: 1328 })
    const focus = vi.spyOn(field, 'focus')

    expect(focusOnFirstFormElement(window)).toBe(false)
    expect(focus).not.toHaveBeenCalled()
  })

  it('never focuses controls rendered outside the public form', () => {
    renderPublicForm(`
      <button id="chrome">consent</button>
      <div id="public-form"><form><input id="field"></form></div>
    `)
    const chrome = layout(document.getElementById('chrome'), { top: 8, height: 32, width: 120 })
    const chromeFocus = vi.spyOn(chrome, 'focus')
    layout(document.getElementById('field'), { top: 1328 })

    expect(focusOnFirstFormElement(window)).toBe(false)
    expect(chromeFocus).not.toHaveBeenCalled()
  })

  it('is a no-op when the public form page is not mounted', () => {
    renderPublicForm('<div id="something-else"><input id="field"></div>')

    expect(focusOnFirstFormElement(window)).toBe(false)
  })
})
