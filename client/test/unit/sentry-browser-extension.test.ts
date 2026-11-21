import { describe, it, expect } from 'vitest'
import { isBrowserExtensionEvent } from '../../lib/sentry/browserExtension.js'

/**
 * Frames are transcribed from the real production event, oldest-first, exactly
 * as the Sentry API returned them.
 */

/** FORMY-PHP — Chrome 151, /blog/digital-stamp-guide, MetaMask installed. */
const metaMaskEvent = {
  exception: {
    values: [
      {
        type: 'Error',
        value: 'MetaMask extension not found',
        stacktrace: {
          frames: [
            {
              filename:
                'chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn/scripts/inpage.js',
              in_app: true,
              function: null,
            },
          ],
        },
      },
      {
        type: 'i',
        value: 'Failed to connect to MetaMask',
        stacktrace: {
          frames: [
            {
              filename:
                'chrome-extension://nkbihfbeogaeaoehlefnkodbefgpgknn/scripts/inpage.js',
              in_app: true,
              function: 'Object.connect',
            },
          ],
        },
      },
    ],
  },
}

/** A genuine Formy error, for the "must still be reported" side. */
const formyApplicationEvent = {
  exception: {
    values: [
      {
        type: 'TypeError',
        value: "Cannot read properties of undefined (reading 'id')",
        stacktrace: {
          frames: [
            {
              filename: './pages/forms/[slug]/edit.vue',
              absPath: 'https://formy.co.il/_nuxt/edit.DfQ1x2.js',
              function: 'setup',
            },
            {
              filename: './components/open/forms/components/FormEditor.vue',
              absPath: 'https://formy.co.il/_nuxt/FormEditor.B7t0k9.js',
              function: 'onSubmit',
            },
          ],
        },
      },
    ],
  },
}

describe('isBrowserExtensionEvent', () => {
  it('drops an error raised inside an extension content script', () => {
    expect(isBrowserExtensionEvent(metaMaskEvent)).toBe(true)
  })

  it('keeps a genuine Formy error', () => {
    expect(isBrowserExtensionEvent(formyApplicationEvent)).toBe(false)
  })

  it.each([
    'chrome-extension://abc/inpage.js',
    'moz-extension://abc/inpage.js',
    'safari-extension://abc/inpage.js',
    'safari-web-extension://abc/inpage.js',
    'ms-browser-extension://abc/inpage.js',
  ])('recognises %s', (filename) => {
    const event = {
      exception: { values: [{ stacktrace: { frames: [{ filename }] } }] },
    }

    expect(isBrowserExtensionEvent(event)).toBe(true)
  })

  it('reads the URL from whichever path field the SDK populated', () => {
    for (const field of ['filename', 'module', 'abs_path', 'absPath']) {
      const event = {
        exception: {
          values: [
            {
              stacktrace: {
                frames: [{ [field]: 'moz-extension://abc/content.js' }],
              },
            },
          ],
        },
      }

      expect(isBrowserExtensionEvent(event)).toBe(true)
    }
  })

  /**
   * The reason the check is innermost-frame-only rather than "any frame".
   * Extensions routinely monkey-patch page APIs, which sandwiches their frames
   * into the middle of stacks belonging to real Formy errors.
   */
  it('keeps a Formy error that merely passes through a patched extension frame', () => {
    const event = {
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'submission.answers is not iterable',
            stacktrace: {
              frames: [
                { filename: './components/FormEditor.vue', function: 'submit' },
                {
                  filename: 'chrome-extension://abc/inpage.js',
                  function: 'patchedFetch',
                },
                {
                  filename: './composables/useSubmissions.js',
                  absPath: 'https://formy.co.il/_nuxt/useSubmissions.a1b2.js',
                  function: 'normalise',
                },
              ],
            },
          },
        ],
      },
    }

    expect(isBrowserExtensionEvent(event)).toBe(false)
  })

  it('does not match a Formy URL that merely contains an extension-ish word', () => {
    const event = {
      exception: {
        values: [
          {
            stacktrace: {
              frames: [
                {
                  filename:
                    'https://formy.co.il/_nuxt/chrome-extension://not-really.js',
                },
              ],
            },
          },
        ],
      },
    }

    expect(isBrowserExtensionEvent(event)).toBe(false)
  })

  it.each([
    ['no event', undefined],
    ['no exception', {}],
    ['empty values', { exception: { values: [] } }],
    ['no stacktrace', { exception: { values: [{ type: 'Error' }] } }],
    ['no frames', { exception: { values: [{ stacktrace: { frames: [] } }] } }],
  ])('reports rather than drops when there is %s to attribute', (_label, event) => {
    expect(isBrowserExtensionEvent(event)).toBe(false)
  })
})
