import { describe, it, expect } from 'vitest'
import { isReplayRecorderEvent } from '../../lib/sentry/replayRecorder.js'

/**
 * Frames are transcribed from the real production events, oldest-first, exactly
 * as the Sentry API returned them.
 */

/** FORMY-PHP-1Q — Chrome 151 / Windows, /blog/rental-agreement-guide. */
const replayCrossOriginIframeEvent = {
  exception: {
    values: [
      {
        type: 'SecurityError',
        value:
          "Failed to read a named property 'Element' from 'Window': An attempt was made to break through the security policy of the user agent.",
        stacktrace: {
          frames: [
            {
              filename: './node_modules/@sentry/browser/build/npm/esm/helpers.js',
              abs_path: null,
              absPath: 'https://formy.co.il/_nuxt/node_modules/@sentry/browser/build/npm/esm/helpers.js',
              module: '@sentry/browser/build/npm/esm/helpers',
              function: 'sentryWrapped',
            },
            {
              filename: './node_modules/@sentry-internal/replay/build/npm/esm/index.js',
              abs_path: null,
              absPath: 'https://formy.co.il/_nuxt/node_modules/@sentry-internal/replay/build/npm/esm/index.js',
              module: '@sentry-internal/replay/build/npm/esm/index',
              function: 'HTMLIFrameElement.<anonymous>',
            },
            {
              filename: './node_modules/@sentry-internal/replay/build/npm/esm/index.js',
              abs_path: null,
              absPath: 'https://formy.co.il/_nuxt/node_modules/@sentry-internal/replay/build/npm/esm/index.js',
              module: '@sentry-internal/replay/build/npm/esm/index',
              function: 'sn.onIframeLoad',
            },
          ],
        },
      },
    ],
  },
}

/**
 * FORMY-PHP-K — a genuine Vue unmount bug. Every frame is third-party, which is
 * precisely why "the whole stack is node_modules" would be an unsafe test.
 */
const genuineAppErrorEvent = {
  exception: {
    values: [
      {
        type: 'TypeError',
        value: "Cannot read properties of undefined (reading 'dispose')",
        stacktrace: {
          frames: [
            {
              filename: './node_modules/@unhead/vue/dist/shared/vue.BYLJNEcq.mjs',
              module: '@unhead/vue/dist/shared/vue.BYLJNEcq',
              function: 'hook',
            },
            {
              filename: './node_modules/@vue/runtime-core/dist/runtime-core.esm-bundler.js',
              module: '@vue/runtime-core/dist/runtime-core.esm-bundler',
              function: 'unmountComponent',
            },
            {
              filename: './node_modules/@vue/runtime-core/dist/runtime-core.esm-bundler.js',
              module: '@vue/runtime-core/dist/runtime-core.esm-bundler',
              function: 'unmount',
            },
          ],
        },
      },
    ],
  },
}

describe('isReplayRecorderEvent', () => {
  it('drops the cross-origin iframe error raised inside the bundled recorder', () => {
    // Regression: the previous filter matched only the string `rrweb`, which the
    // bundled build never emits, so this event reached the issue stream.
    expect(isReplayRecorderEvent(replayCrossOriginIframeEvent)).toBe(true)
  })

  it('still recognises an unbundled rrweb frame', () => {
    expect(
      isReplayRecorderEvent({
        exception: {
          values: [
            {
              stacktrace: {
                frames: [
                  { filename: './node_modules/rrweb/es/rrweb/src/record/index.js', function: 'wrappedEmit' },
                ],
              },
            },
          ],
        },
      }),
    ).toBe(true)
  })

  it('keeps a real application error whose stack is entirely third-party', () => {
    expect(isReplayRecorderEvent(genuineAppErrorEvent)).toBe(false)
  })

  it('keeps an app error that merely passes through replay-adjacent code', () => {
    // The recorder appears in the stack but is not where the throw happened,
    // so the event must survive.
    expect(
      isReplayRecorderEvent({
        exception: {
          values: [
            {
              stacktrace: {
                frames: [
                  {
                    filename: './node_modules/@sentry-internal/replay/build/npm/esm/index.js',
                    function: 'handler',
                  },
                  { filename: 'https://formy.co.il/_nuxt/entry.CHN0K60L.js', function: 'submitForm' },
                ],
              },
            },
          ],
        },
      }),
    ).toBe(false)
  })

  it('does not match a SecurityError raised by our own storage helpers', () => {
    // The iOS Safari `localStorage` crash class fixed in an earlier pass shares
    // the SecurityError name. Filtering must never be message-driven.
    expect(
      isReplayRecorderEvent({
        exception: {
          values: [
            {
              type: 'SecurityError',
              value: 'The operation is insecure.',
              stacktrace: {
                frames: [
                  { filename: 'https://formy.co.il/_nuxt/entry.CHN0K60L.js', function: 'readHeroStructure' },
                ],
              },
            },
          ],
        },
      }),
    ).toBe(false)
  })

  it('tolerates events with no exception, no frames, or null paths', () => {
    expect(isReplayRecorderEvent(undefined)).toBe(false)
    expect(isReplayRecorderEvent({})).toBe(false)
    expect(isReplayRecorderEvent({ exception: { values: [] } })).toBe(false)
    expect(isReplayRecorderEvent({ exception: { values: [{ stacktrace: { frames: [] } }] } })).toBe(false)
    expect(
      isReplayRecorderEvent({
        exception: {
          values: [{ stacktrace: { frames: [{ filename: null, module: null, absPath: null }] } }],
        },
      }),
    ).toBe(false)
  })
})
