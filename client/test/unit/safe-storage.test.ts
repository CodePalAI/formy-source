import { describe, it, expect, afterEach } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  getStorageArea,
  readStorageItem,
  writeStorageItem,
  removeStorageItem,
  isStorageFlagEnabled,
} from '../../lib/browser/safe-storage'

/**
 * Reproduces iOS Safari with "Block All Cookies": the storage *property getter*
 * throws, so anything that so much as names `localStorage` blows up. This is
 * the shape that produced `SecurityError: The operation is insecure.` in
 * production (FORMY-PHP-X / W, Mobile Safari 18.2 on iOS 18.2.1).
 */
function withBlockedStorage(property: 'localStorage' | 'sessionStorage', run: () => void) {
  const original = Object.getOwnPropertyDescriptor(globalThis, property)

  Object.defineProperty(globalThis, property, {
    configurable: true,
    get() {
      throw new DOMException('The operation is insecure.', 'SecurityError')
    },
  })

  try {
    run()
  } finally {
    if (original) Object.defineProperty(globalThis, property, original)
    else Reflect.deleteProperty(globalThis, property)
  }
}

function withStorage(property: 'localStorage' | 'sessionStorage', impl: unknown, run: () => void) {
  const original = Object.getOwnPropertyDescriptor(globalThis, property)

  Object.defineProperty(globalThis, property, { configurable: true, writable: true, value: impl })

  try {
    run()
  } finally {
    if (original) Object.defineProperty(globalThis, property, original)
    else Reflect.deleteProperty(globalThis, property)
  }
}

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => { values.set(k, String(v)) },
    removeItem: (k: string) => { values.delete(k) },
    values,
  }
}

describe('safe-storage: storage whose getter throws', () => {
  it('getStorageArea returns undefined instead of throwing', () => {
    withBlockedStorage('localStorage', () => {
      expect(() => getStorageArea('local')).not.toThrow()
      expect(getStorageArea('local')).toBeUndefined()
    })
  })

  it('readStorageItem yields null instead of throwing', () => {
    withBlockedStorage('localStorage', () => {
      expect(readStorageItem('local', 'formy:editor-debug')).toBeNull()
    })
  })

  it('isStorageFlagEnabled reports false instead of throwing', () => {
    // The exact probe that crashed the homepage and the form editor.
    withBlockedStorage('localStorage', () => {
      expect(isStorageFlagEnabled('local', 'formy:home-debug')).toBe(false)
      expect(isStorageFlagEnabled('local', 'formy:editor-debug')).toBe(false)
    })
  })

  it('writeStorageItem reports failure instead of throwing', () => {
    // The hero CTA path: a blocked visitor still reaches the builder.
    withBlockedStorage('sessionStorage', () => {
      expect(writeStorageItem('session', 'formy:hero-demo-form', '{}')).toBe(false)
    })
  })

  it('removeStorageItem reports failure instead of throwing', () => {
    withBlockedStorage('sessionStorage', () => {
      expect(removeStorageItem('session', 'formy:hero-demo-form')).toBe(false)
    })
  })
})

describe('safe-storage: storage whose methods throw', () => {
  const throwing = {
    getItem() { throw new DOMException('The operation is insecure.', 'SecurityError') },
    setItem() { throw new DOMException('QuotaExceededError', 'QuotaExceededError') },
    removeItem() { throw new DOMException('The operation is insecure.', 'SecurityError') },
  }

  it('survives a readable store whose operations still fail', () => {
    withStorage('localStorage', throwing, () => {
      expect(readStorageItem('local', 'k')).toBeNull()
      expect(writeStorageItem('local', 'k', 'v')).toBe(false)
      expect(removeStorageItem('local', 'k')).toBe(false)
    })
  })
})

describe('safe-storage: working storage', () => {
  it('round-trips values and reports success', () => {
    const store = memoryStorage()

    withStorage('localStorage', store, () => {
      expect(writeStorageItem('local', 'formy:x', '1')).toBe(true)
      expect(readStorageItem('local', 'formy:x')).toBe('1')
      expect(isStorageFlagEnabled('local', 'formy:x')).toBe(true)
      expect(removeStorageItem('local', 'formy:x')).toBe(true)
      expect(readStorageItem('local', 'formy:x')).toBeNull()
    })
  })

  it('keeps local and session areas separate', () => {
    const local = memoryStorage()
    const session = memoryStorage()

    withStorage('localStorage', local, () => {
      withStorage('sessionStorage', session, () => {
        writeStorageItem('session', 'only-session', 'yes')

        expect(readStorageItem('session', 'only-session')).toBe('yes')
        expect(readStorageItem('local', 'only-session')).toBeNull()
      })
    })
  })

  it('returns undefined for an unknown area rather than reading a global', () => {
    expect(getStorageArea('nope' as 'local')).toBeUndefined()
    expect(readStorageItem('nope' as 'local', 'k')).toBeNull()
  })

  it('treats a missing storage object as simply empty', () => {
    withStorage('sessionStorage', undefined, () => {
      expect(getStorageArea('session')).toBeUndefined()
      expect(readStorageItem('session', 'k')).toBeNull()
      expect(writeStorageItem('session', 'k', 'v')).toBe(false)
    })
  })

  it('only treats the exact flag value as enabled', () => {
    const store = memoryStorage()

    withStorage('localStorage', store, () => {
      writeStorageItem('local', 'flag', '0')
      expect(isStorageFlagEnabled('local', 'flag')).toBe(false)

      writeStorageItem('local', 'flag', 'true')
      expect(isStorageFlagEnabled('local', 'flag')).toBe(false)
      expect(isStorageFlagEnabled('local', 'flag', 'true')).toBe(true)
    })
  })
})

/**
 * Regression guard for the crash class itself.
 *
 * The unguarded `window.localStorage.getItem('formy:editor-debug') === '1'`
 * probe was copy-pasted into four components; fixing one copy left the other
 * three crashing. This scan fails the build if a raw storage access is
 * reintroduced outside a try/catch, the same way `eslint-no-undef-guard`
 * pins the undefined-identifier class shut.
 */
describe('no unguarded Web Storage access in client source', () => {
  const CLIENT_ROOT = path.resolve(__dirname, '../..')
  const SCANNED_DIRS = ['components', 'composables', 'pages', 'plugins', 'lib', 'stores', 'middleware', 'utils']

  // The SSR shim exists precisely to make `globalThis.localStorage` safe to
  // touch on the server, and safe-storage itself is the sanctioned wrapper.
  const ALLOWED = new Set([
    'lib/ensure-server-local-storage.ts',
    'lib/browser/safe-storage.js',
  ])

  function walk(dir: string, out: string[] = []) {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return out }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(full, out) }
      else if (/\.(js|ts|vue)$/.test(entry.name)) out.push(full)
    }
    return out
  }

  // Blanks comments and string/template literals so their braces and their
  // incidental mentions of "localStorage" cannot skew the scan. HTML comments
  // are stripped first, since `.vue` templates carry prose that names storage.
  function neutralize(src: string) {
    const withoutHtmlComments = src.replace(
      /<!--[\s\S]*?-->/g,
      (comment) => comment.replace(/[^\n]/g, ' '),
    )
    const out = withoutHtmlComments.split('')
    let i = 0
    while (i < withoutHtmlComments.length) {
      const c = withoutHtmlComments[i]
      const d = withoutHtmlComments[i + 1]
      if (c === '/' && d === '/') { while (i < withoutHtmlComments.length && withoutHtmlComments[i] !== '\n') { out[i] = ' '; i++ } continue }
      if (c === '/' && d === '*') {
        out[i] = out[i + 1] = ' '; i += 2
        while (i < withoutHtmlComments.length && !(withoutHtmlComments[i] === '*' && withoutHtmlComments[i + 1] === '/')) { if (withoutHtmlComments[i] !== '\n') out[i] = ' '; i++ }
        if (i < withoutHtmlComments.length) { out[i] = out[i + 1] = ' '; i += 2 }
        continue
      }
      if (c === '"' || c === "'" || c === '`') {
        const quote = c
        out[i] = ' '; i++
        while (i < withoutHtmlComments.length) {
          if (withoutHtmlComments[i] === '\\') { out[i] = ' '; out[i + 1] = ' '; i += 2; continue }
          if (withoutHtmlComments[i] === quote) { out[i] = ' '; i++; break }
          if (withoutHtmlComments[i] !== '\n') out[i] = ' '
          i++
        }
        continue
      }
      i++
    }
    return out.join('')
  }

  function insideTry(neutral: string, offset: number) {
    const stack: boolean[] = []
    for (let i = 0; i < offset && i < neutral.length; i++) {
      if (neutral[i] === '{') {
        let j = i - 1
        while (j >= 0 && /\s/.test(neutral[j])) j--
        stack.push(neutral.slice(Math.max(0, j - 2), j + 1) === 'try')
      } else if (neutral[i] === '}') {
        stack.pop()
      }
    }
    return stack.some(Boolean)
  }

  it('never names localStorage/sessionStorage outside a try or the safe wrapper', () => {
    const files = SCANNED_DIRS.flatMap((dir) => walk(path.join(CLIENT_ROOT, dir)))
    const offenders: string[] = []

    for (const file of files) {
      const relative = path.relative(CLIENT_ROOT, file)
      if (ALLOWED.has(relative)) continue

      const source = fs.readFileSync(file, 'utf8')
      if (!/localStorage|sessionStorage/.test(source)) continue

      const neutral = neutralize(source)
      const pattern = /(?<![\w.])(?:window\s*\.\s*)?(localStorage|sessionStorage)(?![\w])/g
      let match: RegExpExecArray | null

      while ((match = pattern.exec(neutral))) {
        if (insideTry(neutral, match.index)) continue
        offenders.push(`${relative}:${source.slice(0, match.index).split('\n').length}`)
      }
    }

    expect(offenders, `Use ~/lib/browser/safe-storage instead — reading the storage property throws SecurityError when the browser blocks cookies:\n${offenders.join('\n')}`).toEqual([])
  })
})
