// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  STALLED_PAGE_COPY,
  removeStalledPageNotice,
  showStalledPageNotice,
} from '../../lib/browser/stalled-page-notice.js'

const read = (p: string) => readFileSync(resolve(__dirname, '../..', p), 'utf8')

describe('the notice on a page that never started', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="__nuxt"><form><input name="a"></form></div>'
    document.documentElement.setAttribute('lang', 'he')
    sessionStorage.clear()
  })

  afterEach(() => {
    removeStalledPageNotice()
    vi.restoreAllMocks()
  })

  it('says what the error page says for a chunk that failed', () => {
    const he = JSON.parse(read('i18n/lang/he.json')).errors
    const en = JSON.parse(read('i18n/lang/en.json')).errors
    expect(STALLED_PAGE_COPY.he).toEqual({
      title: he.chunk_failure_title,
      body: he.chunk_failure_body,
      answersKept: he.chunk_failure_answers_kept,
      retry: he.chunk_failure_retry,
    })
    expect(STALLED_PAGE_COPY.en).toEqual({
      title: en.chunk_failure_title,
      body: en.chunk_failure_body,
      answersKept: en.chunk_failure_answers_kept,
      retry: en.chunk_failure_retry,
    })
  })

  it('is announced, right to left, outside the app it stands in for', () => {
    const notice = showStalledPageNotice()!
    expect(notice.parentElement).toBe(document.body)
    expect(document.getElementById('__nuxt')!.contains(notice)).toBe(false)
    expect(notice.getAttribute('role')).toBe('alert')
    expect(notice.getAttribute('dir')).toBe('rtl')
    expect(notice.getAttribute('lang')).toBe('he')
    expect(notice.textContent).toContain(STALLED_PAGE_COPY.he.title)
    expect(notice.textContent).not.toContain(STALLED_PAGE_COPY.he.answersKept)
  })

  it('speaks the language of an English form', () => {
    document.documentElement.setAttribute('lang', 'en')
    const notice = showStalledPageNotice()!
    expect(notice.getAttribute('dir')).toBe('ltr')
    expect(notice.textContent).toContain(STALLED_PAGE_COPY.en.retry)
  })

  it('tells a respondent their typing is kept when it is', () => {
    sessionStorage.setItem('formy:typed-before-load', JSON.stringify({
      path: location.pathname,
      at: Date.now(),
      answers: { a: 'דנה' },
    }))
    expect(showStalledPageNotice()!.textContent).toContain(STALLED_PAGE_COPY.he.answersKept)
  })

  it('shows once, and goes away if the page starts after all', () => {
    showStalledPageNotice()
    expect(showStalledPageNotice()).toBeNull()
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1)
    removeStalledPageNotice()
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0)
  })

  it('offers a thumb-sized retry that starts over without throwing away the typing', () => {
    sessionStorage.setItem('formy:chunk-recovery', '{}')
    sessionStorage.setItem('nuxt:reload', '{}')
    sessionStorage.setItem('formy:typed-before-load', '{}')
    const reload = vi.fn()
    vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, reload } as Location)

    const button = showStalledPageNotice()!.querySelector('button')!
    expect(button.type).toBe('button')
    expect(button.style.minHeight).toBe('48px')
    button.click()

    expect(reload).toHaveBeenCalledTimes(1)
    expect(sessionStorage.getItem('formy:chunk-recovery')).toBeNull()
    expect(sessionStorage.getItem('nuxt:reload')).toBeNull()
    expect(sessionStorage.getItem('formy:typed-before-load')).toBe('{}')
  })
})
