/**
 * What a respondent is told when the submit itself fails.
 *
 * Every non-validation failure -- no connection, a server error, the owner's
 * plan quota, an unexplained empty result -- was reported by a toast and
 * nothing else. Three things are wrong with that on a phone:
 *
 *   1. The toast container is `position: fixed` near the bottom of the
 *      viewport. Measured on a 360x740 form it sits at y=640, which is inside
 *      the area an on-screen keyboard covers.
 *   2. It takes itself away after a few seconds.
 *   3. It announces as a JSON array rather than as words, because of an
 *      upstream reka-ui defect this project cannot patch at its pinned
 *      version (see useAlert.js).
 *
 * So the respondent pressed send, watched the button come back to life, and
 * pressed it again -- with nothing on screen saying anything had gone wrong.
 * The message is now also rendered in the page, beside the button that was
 * pressed, and stays until the next attempt.
 *
 * Field validation is deliberately NOT routed here: those errors already show
 * on the fields, focus moves to the first one, and a banner would say the same
 * thing twice.
 */
import { describe, expect, it, beforeAll } from 'vitest'

const read = async (path: string) => {
  const { readFileSync } = await import('node:fs')
  const { resolve } = await import('node:path')
  return readFileSync(resolve(__dirname, '../../components/open/forms/', path), 'utf8')
}

const LAYOUTS = ['OpenForm.vue', 'OpenFormFocused.vue']

describe('a submit that fails', () => {
  let complete: string
  beforeAll(async () => {
    complete = await read('OpenCompleteForm.vue')
  })

  it('reports through one helper, so no path can quietly skip the page', () => {
    const submitBody = complete.slice(complete.indexOf('const triggerSubmit'))
    // Every failure in the submit path goes through reportSubmissionFailure,
    // except the 422 case, which the fields themselves already show.
    const directAlerts = [...submitBody.matchAll(/alert\.(\w+)\(/g)].map(m => m[1])
    expect(directAlerts).toEqual([])
    expect(submitBody).toContain('validationToast.show(error.data)')
    expect(submitBody).toMatch(/reportSubmissionFailure\(/)
  })

  it('says it once, and not through a toast that covers the button', () => {
    // Measured at 360x740: the toast sat on top of the submit button, and the
    // sentence was announced three times (this region, the toast's live span,
    // and the toast list item). The page is now the only channel.
    const helper = complete.slice(
      complete.indexOf('const reportSubmissionFailure'),
      complete.indexOf('const queryString'),
    )
    expect(helper).toMatch(/submissionError\.value = message/)
    expect(helper).not.toMatch(/alert\.error\(/)
  })

  it('brings the message into view when it is off-screen', () => {
    const helper = complete.slice(
      complete.indexOf('const reportSubmissionFailure'),
      complete.indexOf('const queryString'),
    )
    expect(helper).toMatch(/data-submission-error/)
    expect(helper).toMatch(/scrollIntoView/)
    // Only when it is off-screen; yanking the page around otherwise is worse
    // than leaving a message the respondent is already looking at.
    expect(helper).toMatch(/offScreen/)
  })

  it('clears the message when the next attempt starts, and on success', () => {
    const trigger = complete.slice(complete.indexOf('const triggerSubmit'))
    // Before the request goes out...
    const beforeRequest = trigger.slice(0, trigger.indexOf('formManager.submit('))
    expect(beforeRequest).toMatch(/submissionError\.value = null/)
    // ...and again once a result comes back.
    const afterRequest = trigger.slice(trigger.indexOf('.then(result'))
    expect(afterRequest).toMatch(/submissionError\.value = null/)
  })

  it('hands the message to whichever layout is rendering', () => {
    expect(complete).toMatch(/:submission-error="submissionError"/)
  })
})

describe('the message in the page', () => {
  it('covers every layout the renderer can choose', async () => {
    const complete = await read('OpenCompleteForm.vue')
    const chosen = complete.slice(complete.indexOf('const FormComponent'))
    const named = [...chosen.slice(0, 200).matchAll(/\b(OpenForm\w*)\b/g)].map(m => m[1])
    expect(new Set(named)).toEqual(new Set(LAYOUTS.map(l => l.replace('.vue', ''))))
  })

  for (const layout of LAYOUTS) {
    describe(layout, () => {
      let source: string
      let template: string
      beforeAll(async () => {
        source = await read(layout)
        // Two traps, both of which silently made assertions pass against the
        // wrong text: the note explaining this region quotes the very
        // `role="alert"` it describes, and the first `</template>` in these
        // files closes a nested slot, not the block.
        template = source
          .slice(0, source.search(/^<\/template>/m))
          .replace(/<!--[\s\S]*?-->/g, '')
      })

      it('can be found by the code that scrolls to it', () => {
        expect(template).toMatch(/data-submission-error/)
      })

      it('accepts the message', () => {
        expect(source).toMatch(/submissionError: \{ type: String/)
      })

      it('announces it rather than only drawing it', () => {
        const start = template.indexOf('role="alert"')
        expect(start, 'no role="alert" region found').toBeGreaterThan(-1)
        expect(template.slice(start, start + 700)).toMatch(/submissionError/)
      })

      it('is laid out for a right-to-left form', () => {
        const start = template.indexOf('role="alert"')
        const region = template.slice(Math.max(0, start - 400), start + 900)
        // `text-start` and `gap` flip with direction; `text-left` and
        // `space-x-*` do not.
        expect(region).toMatch(/text-start/)
        expect(region).not.toMatch(/\btext-left\b/)
        expect(region).not.toMatch(/\bspace-x-/)
      })

      it('does not push the form down when there is nothing to say', () => {
        const start = template.indexOf('role="alert"')
        const opening = template.lastIndexOf('<div', start)
        expect(template.slice(opening, start)).toMatch(/v-if=/)
      })
    })
  }
})
