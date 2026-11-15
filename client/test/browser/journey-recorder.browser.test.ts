import { expect, it } from 'vitest'
import { chromium } from '@playwright/test'
import { build } from 'esbuild'
import { resolve } from 'node:path'

it('records real masked DOM into independently playable, resource-free segments', async () => {
  const result = await build({
    stdin: {
      contents: `
        import { createJourneyRecorder } from './lib/journey/replay.js';
        import { readWebsiteReplay } from './lib/backoffice/website-journey.js';
        window.journeyRecorderTest = { createJourneyRecorder, readWebsiteReplay };
      `,
      resolveDir: resolve(__dirname, '../..'),
    },
    bundle: true, write: false, format: 'iife', platform: 'browser',
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><html><head></head><body><h1>PRIVATE HEADING</h1><button>PRIVATE BUTTON</button><input value="PRIVATE INPUT"><p>Example</p></body></html>')
    const injected = await page.addScriptTag({ content: result.outputFiles[0].text })
    await injected.evaluate(node => node.remove())
    const recorded = await page.evaluate(async () => {
      const harness = (window as Window & {
        journeyRecorderTest: {
          createJourneyRecorder: (options: object) => { stop: () => void }
          readWebsiteReplay: (response: object) => { events: object[] }
        }
      }).journeyRecorderTest
      const segments: Array<{ events: Array<{ type: number }> }> = []
      const statuses: string[] = []
      const idleBudgets: number[] = []
      let rotate: (() => void) | null = null
      const recorderNavigator = { hardwareConcurrency: 8 }
      const recorder = harness.createJourneyRecorder({
        visit: { id: 'synthetic', path: '/pricing' }, document,
        // This checks capture compatibility; budget boundaries have deterministic unit coverage.
        now: () => 0,
        window: {
          navigator: recorderNavigator, requestIdleCallback: callback => window.requestIdleCallback(deadline => {
            idleBudgets.push(deadline.timeRemaining())
            callback({ timeRemaining: () => 50 })
          }),
          cancelIdleCallback: id => window.cancelIdleCallback(id),
          setInterval: callback => { rotate = callback; return 1 }, clearInterval: () => {},
        },
        upload: async segment => { segments.push(segment) },
        status: status => statuses.push(status),
      })
      const until = async (condition: () => boolean) => {
        for (let attempt = 0; attempt < 100 && !condition(); attempt++) await new Promise(resolve => setTimeout(resolve, 20))
        if (!condition()) throw new Error(`Recorder did not become ready: ${JSON.stringify({
          statuses, idleBudgets, focused: document.hasFocus(),
          hostCores: navigator.hardwareConcurrency, recorderCores: recorderNavigator.hardwareConcurrency,
        })}`)
      }
      await until(() => rotate !== null)
      document.querySelector('p')!.textContent = 'PRIVATE MUTATION'
      document.querySelector('button')!.click()
      await new Promise(resolve => setTimeout(resolve, 30))
      rotate!()
      await until(() => segments.length === 1)
      recorder.stop()
      await until(() => statuses.at(-1) === 'ready')
      return {
        segments, statuses,
        playable: segments.map(segment => harness.readWebsiteReplay({ data: segment }).events.length),
      }
    })
    expect(recorded.segments).toHaveLength(2)
    expect(recorded.playable.every(count => count > 0)).toBe(true)
    expect(JSON.stringify(recorded.segments)).not.toContain('PRIVATE')
    for (const segment of recorded.segments) {
      const snapshot = segment.events.findIndex(event => event.type === 2)
      expect(snapshot).toBeGreaterThanOrEqual(0)
      expect(segment.events.slice(0, snapshot).every(event => event.type === 4)).toBe(true)
    }
  } finally {
    await browser.close()
  }
})
