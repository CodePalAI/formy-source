import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AI_GENERATION_RESUME_KEY,
  AI_GENERATION_RESUME_TTL_MS,
  forgetAiGeneration,
  markAiGenerationDelivered,
  readAiGeneration,
  rememberAiGeneration,
} from '~/lib/forms/ai-generation-resume.js'

/**
 * A form takes up to a few minutes to build, which is long enough for a phone
 * to throw the page away. These pin that the run the server accepted comes
 * back on the next page load, in the workspace it belongs to, and never
 * anywhere it would build the same form twice.
 */
const NOW = 1_750_000_000_000

function createSessionStorage() {
  const values = new Map<string, string>()

  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)) },
    removeItem: (key: string) => { values.delete(key) },
    clear: () => values.clear(),
  }
}

let originalSessionStorage: PropertyDescriptor | undefined

beforeEach(() => {
  originalSessionStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  Object.defineProperty(globalThis, 'sessionStorage', { value: createSessionStorage(), configurable: true })
})

afterEach(() => {
  if (originalSessionStorage) {
    Object.defineProperty(globalThis, 'sessionStorage', originalSessionStorage)
  } else {
    delete (globalThis as Record<string, unknown>).sessionStorage
  }
})

function keep(overrides: Record<string, unknown> = {}) {
  return rememberAiGeneration({
    completionId: 412,
    workspaceId: 7,
    prompt: 'טופס הרשמה לחוג',
    presentationStyle: 'focused',
    mode: 'automatic',
    attachmentCount: 2,
    now: NOW,
    ...overrides,
  })
}

describe('ai generation resume record', () => {
  it('brings back what is needed to finish the run, and nothing else', () => {
    expect(keep()).toBe(true)

    expect(readAiGeneration({ workspaceId: 7, now: NOW + 60_000 })).toEqual({
      version: 1,
      completion_id: 412,
      accepted_at: NOW,
      workspace_id: 7,
      prompt: 'טופס הרשמה לחוג',
      presentation_style: 'focused',
      mode: 'automatic',
      attachment_count: 2,
    })
  })

  it('remembers the linked prompt an edited request started from', () => {
    keep({ prompt: 'טופס הרשמה לחוג ציור', linkedPrompt: '  טופס הרשמה לחוג  ' })

    expect(readAiGeneration({ workspaceId: 7, now: NOW })).toMatchObject({
      prompt: 'טופס הרשמה לחוג ציור',
      linked_prompt: 'טופס הרשמה לחוג',
    })
  })

  it('keeps nothing for a job the server never named', () => {
    expect(keep({ completionId: null })).toBe(false)
    expect(keep({ completionId: 0 })).toBe(false)
    expect(keep({ completionId: '../../etc' })).toBe(false)
    expect(sessionStorage.getItem(AI_GENERATION_RESUME_KEY)).toBeNull()
  })

  it('falls back to the defaults for choices it does not recognise', () => {
    keep({ presentationStyle: 'brutalist', mode: 'telepathic', attachmentCount: -3 })

    expect(readAiGeneration({ workspaceId: 7, now: NOW })).toMatchObject({
      presentation_style: 'classic',
      mode: 'interactive',
      attachment_count: 0,
    })
  })

  it('lets go of a run nobody is waiting for any more', () => {
    keep()

    expect(readAiGeneration({ workspaceId: 7, now: NOW + AI_GENERATION_RESUME_TTL_MS })).not.toBeNull()
    expect(readAiGeneration({ workspaceId: 7, now: NOW + AI_GENERATION_RESUME_TTL_MS + 1 })).toBeNull()
    // Dropped on the way out, so a stale record costs one read and no more.
    expect(sessionStorage.getItem(AI_GENERATION_RESUME_KEY)).toBeNull()
  })

  it('does not trust an age measured by a clock that went backwards', () => {
    keep()

    expect(readAiGeneration({ workspaceId: 7, now: NOW - 10 * 60_000 })).toBeNull()
  })

  it('only resumes in the workspace the run was started in', () => {
    keep()

    // Built for one workspace and saved in another would put the form in
    // the wrong place.
    expect(readAiGeneration({ workspaceId: 8, now: NOW })).toBeNull()
    expect(sessionStorage.getItem(AI_GENERATION_RESUME_KEY)).toBeNull()
  })

  it('drops anything it cannot read rather than throwing', () => {
    sessionStorage.setItem(AI_GENERATION_RESUME_KEY, '{not json')
    expect(readAiGeneration({ workspaceId: 7, now: NOW })).toBeNull()

    sessionStorage.setItem(AI_GENERATION_RESUME_KEY, JSON.stringify({ version: 99, completion_id: 1 }))
    expect(readAiGeneration({ workspaceId: 7, now: NOW })).toBeNull()
    expect(sessionStorage.getItem(AI_GENERATION_RESUME_KEY)).toBeNull()
  })

  it('is offered again after a reload, but not to the page load it was delivered to', () => {
    keep()

    expect(markAiGenerationDelivered(412, { pageLoad: 'load-a' })).toBe(true)
    expect(readAiGeneration({ workspaceId: 7, now: NOW, pageLoad: 'load-b' })).toMatchObject({ completion_id: 412 })
    expect(readAiGeneration({ workspaceId: 7, now: NOW, pageLoad: 'load-a' })).toBeNull()
  })

  it('marks only the run it was told about', () => {
    keep()

    expect(markAiGenerationDelivered(999, { pageLoad: 'load-a' })).toBe(false)
    expect(readAiGeneration({ workspaceId: 7, now: NOW, pageLoad: 'load-a' })).toMatchObject({ completion_id: 412 })
  })

  it('forgets on request', () => {
    keep()
    forgetAiGeneration()

    expect(readAiGeneration({ workspaceId: 7, now: NOW })).toBeNull()
  })

  it('degrades to "nothing to resume" when storage is blocked', () => {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
    })

    expect(keep()).toBe(false)
    expect(readAiGeneration({ workspaceId: 7, now: NOW })).toBeNull()
    expect(markAiGenerationDelivered(412)).toBe(false)
    expect(() => forgetAiGeneration()).not.toThrow()
  })
})
