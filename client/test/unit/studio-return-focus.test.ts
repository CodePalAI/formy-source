// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { nextTick, ref } from 'vue'
import { originOf, useReturnFocus } from '~/composables/studio/useReturnFocus'

/**
 * A studio dialog opened from code gives the keyboard back where it was: Esc
 * on the export or the request dialog left the focus on the page's body.
 */
describe('returning the focus after a dialog', () => {
  it('focuses what opened the dialog once it has closed', async () => {
    document.body.innerHTML = '<button id="opener">הורדה כ-ZIP</button><button id="inside">סגירה</button>'
    const opener = document.getElementById('opener') as HTMLButtonElement
    const open = ref(false)
    const returnFocus = useReturnFocus(() => open.value)

    opener.focus()
    open.value = true
    await nextTick()
    ;(document.getElementById('inside') as HTMLButtonElement).focus()
    open.value = false
    returnFocus()
    expect(document.activeElement).toBe(opener)
  })

  it('goes back to the menu button when the dialog opened from a menu item', () => {
    document.body.innerHTML = '<button id="more" aria-controls="menu-1">⋯</button><div id="menu-1" role="menu"><button id="item" role="menuitem">ייצוא</button></div>'
    expect(originOf(document.getElementById('item'))).toBe(document.getElementById('more'))
    expect(originOf(document.getElementById('more'))).toBe(document.getElementById('more'))
  })

  it('catches an opener when the dialog is already open at setup (a v-if dialog)', async () => {
    document.body.innerHTML = '<button id="zip">הורדה כ-ZIP</button><button id="inside">סגירה</button>'
    const zip = document.getElementById('zip') as HTMLButtonElement
    zip.focus()
    const returnFocus = useReturnFocus(() => true)
    ;(document.getElementById('inside') as HTMLButtonElement).focus()
    returnFocus()
    expect(document.activeElement).toBe(zip)
  })

  it('leaves the focus alone when the opener is gone', async () => {
    document.body.innerHTML = '<button id="opener">חזרה לגרסה 2</button><button id="other">אחר</button>'
    const open = ref(false)
    const returnFocus = useReturnFocus(() => open.value)
    ;(document.getElementById('opener') as HTMLButtonElement).focus()
    open.value = true
    await nextTick()
    document.getElementById('opener')?.remove()
    ;(document.getElementById('other') as HTMLButtonElement).focus()
    returnFocus()
    expect(document.activeElement?.id).toBe('other')
  })
})
