import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isInjectedInAppBrowserEvent } from '../../lib/sentry/injectedBrowserBridge'

/**
 * Meta's in-app browsers inject a native bridge into whatever page they show.
 * When the native side is absent the error is raised by `window.onerror`
 * inside our document, so Sentry files it against a Formy route.
 *
 * The payloads below are the real shapes taken from the production Sentry
 * project, so this suite pins behaviour against what actually arrives rather
 * than against a guess.
 */

/** The exact frames Sentry recorded for FORMY-PHP-1M (Facebook 540, iOS 26). */
const facebookIosEvent = {
  exception: {
    values: [
      {
        type: 'TypeError',
        value: "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
        mechanism: { type: 'onerror', handled: false },
        stacktrace: {
          frames: [
            {
              function: null,
              filename: 'https://formy.co.il/templates/price-quote-form-template',
              lineno: 1,
              colno: 3585,
            },
            {
              function: 'T',
              filename: 'https://formy.co.il/templates/price-quote-form-template',
              lineno: 1,
              colno: 2552,
            },
            {
              function: 'x',
              filename: 'https://formy.co.il/templates/price-quote-form-template',
              lineno: 1,
              colno: 724,
            },
          ],
        },
      },
    ],
  },
}

/** The older Instagram iOS shape, which still exposes readable frame names. */
const instagramIosEvent = {
  exception: {
    values: [
      {
        type: 'TypeError',
        value: "null is not an object (evaluating 'window.webkit.messageHandlers')",
        stacktrace: {
          frames: [
            { function: 'sendDataToNative', filename: 'https://formy.co.il/', lineno: 1 },
            { function: 'sendPageHideMessage', filename: 'https://formy.co.il/', lineno: 1 },
          ],
        },
      },
    ],
  },
}

/** The Instagram Android bridge, which reports a stable iabjs:// filename. */
const instagramAndroidEvent = {
  exception: {
    values: [
      {
        type: 'Error',
        value: 'Error invoking postMessage: Java object is gone',
        stacktrace: {
          frames: [
            {
              function: 'sendDataToNative',
              filename: 'iabjs://navigation_performance_logger_android',
              lineno: 1,
            },
          ],
        },
      },
    ],
  },
}

/** A genuine Formy error: at least one frame from our own build assets. */
const realAppEvent = {
  exception: {
    values: [
      {
        type: 'TypeError',
        value: "Cannot read properties of undefined (reading 'slice')",
        stacktrace: {
          frames: [
            { function: 'rows', filename: 'https://formy.co.il/_nuxt/C0TbRUHx.js', lineno: 12 },
          ],
        },
      },
    ],
  },
}

describe('injected in-app browser bridge detection', () => {
  it('drops the obfuscated Facebook iOS bridge (FORMY-PHP-1M)', () => {
    // Facebook 540 mangles the bridge function names to `T` and `x`, so the
    // named-frame rule alone missed it and the issue reached production.
    expect(isInjectedInAppBrowserEvent(facebookIosEvent)).toBe(true)
  })

  it('still drops the named Instagram iOS and Android bridges', () => {
    expect(isInjectedInAppBrowserEvent(instagramIosEvent)).toBe(true)
    expect(isInjectedInAppBrowserEvent(instagramAndroidEvent)).toBe(true)
  })

  it('keeps a real app error even when it mentions the bridge', () => {
    // The ownership test is the fallback, so an error carrying a `/_nuxt/`
    // frame must survive no matter what its message says.
    const appErrorMentioningBridge = {
      exception: {
        values: [
          {
            type: 'TypeError',
            value: "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
            stacktrace: {
              frames: [
                { function: 'x', filename: 'https://formy.co.il/templates/x', lineno: 1 },
                { function: 'setup', filename: 'https://formy.co.il/_nuxt/abc.js', lineno: 42 },
              ],
            },
          },
        ],
      },
    }

    expect(isInjectedInAppBrowserEvent(appErrorMentioningBridge)).toBe(false)
  })

  it('keeps ordinary application errors', () => {
    expect(isInjectedInAppBrowserEvent(realAppEvent)).toBe(false)
  })

  it('never drops an unrelated error that happens to have no asset frame', () => {
    // Only the injected-script messages may reach the ownership test; a
    // frameless app error must still be reported.
    const framelessAppError = {
      exception: {
        values: [{ type: 'Error', value: 'Something broke', stacktrace: { frames: [] } }],
      },
    }

    expect(isInjectedInAppBrowserEvent(framelessAppError)).toBe(false)
  })

  it('tolerates malformed and empty events', () => {
    expect(isInjectedInAppBrowserEvent(undefined)).toBe(false)
    expect(isInjectedInAppBrowserEvent(null)).toBe(false)
    expect(isInjectedInAppBrowserEvent({})).toBe(false)
    expect(isInjectedInAppBrowserEvent({ exception: { values: [] } })).toBe(false)
    expect(isInjectedInAppBrowserEvent({ exception: { values: [null] } })).toBe(false)
  })

  it('reads the bridge message from any value in a chained exception', () => {
    const chained = {
      exception: {
        values: [
          { type: 'Error', value: 'wrapper', stacktrace: { frames: [] } },
          {
            type: 'TypeError',
            value: "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
            stacktrace: { frames: [{ function: 'T', filename: 'https://formy.co.il/', lineno: 1 }] },
          },
        ],
      },
    }

    expect(isInjectedInAppBrowserEvent(chained)).toBe(true)
  })

  it('recognises our assets via abs_path when Sentry normalises filename', () => {
    // Sentry's server-side normalisation rewrites `filename` to a bare path
    // and moves the full URL to `abs_path`, so both must be inspected.
    const normalised = {
      exception: {
        values: [
          {
            type: 'TypeError',
            value: "undefined is not an object (evaluating 'window.webkit.messageHandlers')",
            stacktrace: {
              frames: [
                {
                  function: 'setup',
                  filename: '/_nuxt/abc.js',
                  abs_path: 'https://formy.co.il/_nuxt/abc.js',
                  lineno: 42,
                },
              ],
            },
          },
        ],
      },
    }

    expect(isInjectedInAppBrowserEvent(normalised)).toBe(false)
  })

  /**
   * The exact frames Sentry recorded for the Facebook 575.1.0 / Android 16
   * event that reached production while the filter matched only the older
   * "Java object is gone" wording. It is raised while the in-app browser tears
   * the page down, so it can never be delivered either.
   */
  const facebookAndroidCloseEvent = {
    exception: {
      values: [
        {
          type: 'Error',
          value: 'Error invoking postMessage: Java exception was raised during method invocation',
          mechanism: { type: 'onerror', handled: false },
          stacktrace: {
            frames: [
              { function: null, filename: '<anonymous>' },
              { function: null, filename: '<anonymous>' },
              {
                function: 'window._handleBrowserPreparingToClose',
                filename: 'iabjs://navigation_performance_logger_android',
              },
              {
                function: 'sendBeforeUnloadMessage',
                filename: 'iabjs://navigation_performance_logger_android',
              },
              {
                function: 'sendDataToNative',
                filename: 'iabjs://navigation_performance_logger_android',
              },
            ],
          },
        },
      ],
    },
  }

  it('drops the Android bridge failure raised while the page is being closed', () => {
    expect(isInjectedInAppBrowserEvent(facebookAndroidCloseEvent)).toBe(true)
  })

  it('identifies the bridge by its script scheme, not by the failure wording', () => {
    // The WebView appends a different reason per app version. Matching the
    // wording is what let the event above through, so an unknown reason from
    // the same injected script must still be recognised.
    const unknownWording = {
      exception: {
        values: [
          {
            type: 'Error',
            value: 'Error invoking postMessage: some future reason nobody has seen yet',
            stacktrace: {
              frames: [
                {
                  function: 'sendDataToNative',
                  filename: 'iabjs://navigation_performance_logger_android',
                },
              ],
            },
          },
        ],
      },
    }

    expect(isInjectedInAppBrowserEvent(unknownWording)).toBe(true)
  })

  it('still drops the older Java-object-is-gone wording', () => {
    const legacy = {
      exception: {
        values: [
          {
            type: 'Error',
            value: 'Error invoking postMessage: Java object is gone',
            stacktrace: {
              frames: [
                {
                  function: 'sendDataToNative',
                  filename: 'iabjs://navigation_performance_logger_android',
                },
              ],
            },
          },
        ],
      },
    }

    expect(isInjectedInAppBrowserEvent(legacy)).toBe(true)
  })

  it('keeps a genuine Formy error that merely mentions postMessage', () => {
    // The scheme test must not become a licence to drop our own bugs: this one
    // has a real Formy build frame and no injected script anywhere.
    const ours = {
      exception: {
        values: [
          {
            type: 'TypeError',
            value: "Cannot read properties of null (reading 'postMessage')",
            stacktrace: {
              frames: [
                {
                  function: 'sendToEditor',
                  filename: 'https://formy.co.il/_nuxt/editor.abc123.js',
                  lineno: 12,
                },
              ],
            },
          },
        ],
      },
    }

    expect(isInjectedInAppBrowserEvent(ours)).toBe(false)
  })
})

/**
 * Firefox for iOS, and Brave on iOS which is built on it, inject user scripts
 * under a `__firefox__` namespace; Brave adds a `window.ethereum` wallet shim.
 * These are the exact shapes FORMY-PHP-4F and FORMY-PHP-4E recorded (Brave,
 * iOS 18.7, release 5c517f0c2): one "global code" frame at line 1 of the form
 * page itself, never a `/_nuxt/` chunk. The form's own API calls all returned
 * 200, so the respondent saw nothing.
 */
function braveIosEvent(type: string, value: string, colno: number) {
  return {
    exception: {
      values: [
        {
          type,
          value,
          mechanism: { type: 'onerror', handled: false },
          stacktrace: {
            frames: [
              {
                function: 'global code',
                filename: 'https://formy.co.il/forms/hskm-rshvt-laksvn-stvdnt-bmvnvt-8hoywt',
                lineno: 1,
                colno,
                in_app: true,
              },
            ],
          },
        },
      ],
    },
  }
}

describe('Firefox-for-iOS and Brave user scripts', () => {
  it('drops the missing __firefox__ namespace (FORMY-PHP-4F)', () => {
    expect(
      isInjectedInAppBrowserEvent(
        braveIosEvent('ReferenceError', "Can't find variable: __firefox__", 12),
      ),
    ).toBe(true)
    expect(
      isInjectedInAppBrowserEvent(
        braveIosEvent('TypeError', "undefined is not an object (evaluating 'window.__firefox__.reader')", 19),
      ),
    ).toBe(true)
  })

  it('drops the Brave wallet shim (FORMY-PHP-4E)', () => {
    expect(
      isInjectedInAppBrowserEvent(
        braveIosEvent(
          'TypeError',
          "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
          16,
        ),
      ),
    ).toBe(true)
  })

  it('keeps a Formy error that mentions those globals from our own code', () => {
    const ours = braveIosEvent(
      'TypeError',
      "undefined is not an object (evaluating 'window.ethereum.request')",
      16,
    )
    ours.exception.values[0].stacktrace.frames.push({
      function: 'connect',
      filename: 'https://formy.co.il/_nuxt/D4x9Qe1a.js',
      lineno: 3,
      colno: 1180,
      in_app: true,
    })

    expect(isInjectedInAppBrowserEvent(ours)).toBe(false)
  })
})

describe('the premise that makes the ownership test safe', () => {
  // Every message the ownership test is allowed to drop names a global that
  // only an injected script touches. The day Formy code reads one of them, an
  // error it raised without a usable stack could be dropped as somebody else's,
  // so the filter has to change with it.
  const clientRoot = resolve(__dirname, '../..')
  const sourceRoots = [
    'app.vue',
    'error.vue',
    'components',
    'composables',
    'layouts',
    'lib',
    'middleware',
    'mixins',
    'pages',
    'plugins',
    'server',
    'stores',
  ]
  const filterSource = resolve(clientRoot, 'lib/sentry/injectedBrowserBridge.js')

  function sourceFiles(path: string): string[] {
    const full = resolve(clientRoot, path)
    if (/\.(?:js|mjs|ts|vue)$/.test(full)) return [full]

    return readdirSync(full, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sourceFiles(relative(clientRoot, join(full, entry.name)))
        : /\.(?:js|mjs|ts|vue)$/.test(entry.name)
          ? [join(full, entry.name)]
          : [],
    )
  }

  it('finds no Formy source that reads an injected-script global', () => {
    const injectedGlobals = /window\.webkit\b|__firefox__|\bethereum\b/
    const offenders = sourceRoots
      .flatMap(sourceFiles)
      .filter((file) => file !== filterSource)
      .filter((file) => injectedGlobals.test(readFileSync(file, 'utf8')))
      .map((file) => relative(clientRoot, file))

    expect(offenders).toEqual([])
  })
})
