import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { compileScript, parse } from '@vue/compiler-sfc'
import { build } from 'esbuild'
import aiRichText from '../fixtures/ai-rich-text.json'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let bundle: string
let styles: string

beforeAll(async () => {
  const result = await build({
    stdin: {
      contents: `
        import { createApp, h, nextTick, ref } from 'vue'
        import QuillyEditor from './components/forms/heavy/components/QuillyEditor.vue'
        const value = ref(window.initialRichText)
        const disabled = ref(false)
        const mounted = ref(true)
        const updates = []
        const errors = []
        let editor
        window.richTextHarness = {
          setValue: async html => { value.value = html; await nextTick() },
          setDisabled: async state => { disabled.value = state; await nextTick() },
          remount: async () => {
            mounted.value = false
            await nextTick()
            mounted.value = true
            await nextTick()
          },
          focus: index => editor.setSelection(index, 0, 'silent'),
          insert: text => editor.insertText(editor.getLength() - 1, text, 'api'),
          undo: () => editor.getModule('history').undo(),
          failNextConversion: () => {
            const convert = editor.clipboard.convert.bind(editor.clipboard)
            editor.clipboard.convert = () => {
              editor.clipboard.convert = convert
              throw new Error('Injected clipboard conversion failure')
            }
          },
          read: () => ({
            value: value.value,
            updates: [...updates],
            errors: [...errors],
            text: editor.getText(),
            html: editor.getSemanticHTML(),
            selection: editor.getSelection(),
            focused: editor.hasFocus(),
            enabled: editor.isEnabled(),
          }),
        }
        const app = createApp({
          setup: () => () => mounted.value ? h(QuillyEditor, {
            modelValue: value.value,
            disabled: disabled.value,
            dir: 'rtl',
            options: { theme: 'snow', modules: { toolbar: ['bold', 'italic'] } },
            'onUpdate:modelValue': html => { updates.push(html); value.value = html },
            onReady: instance => { editor = instance; window.richTextReady = true },
          }) : null,
        })
        app.config.errorHandler = error => errors.push(error.message)
        app.mount('#app')
      `,
      resolveDir: clientRoot,
    },
    bundle: true,
    write: false,
    format: 'iife',
    outfile: resolve(clientRoot, '.rich-text-browser-fixture.js'),
    plugins: [{
      name: 'rich-text-hydration-component',
      setup(builder) {
        builder.onResolve({ filter: /^~\// }, ({ path, kind }) => builder.resolve(
          resolve(clientRoot, path.slice(2)), { resolveDir: clientRoot, kind },
        ))
        builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
          const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
          const script = compileScript(descriptor, {
            id: 'rich-text-' + basename(path, '.vue'),
            inlineTemplate: true,
            genDefaultAs: 'Component',
          })
          return { contents: `${script.content}\nexport default Component`, resolveDir: dirname(path) }
        })
      },
    }],
    define: {
      'process.env.NODE_ENV': '"production"',
      'import.meta.client': 'true',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  })
  const script = result.outputFiles.find(file => file.path.endsWith('.js'))
  const css = result.outputFiles.find(file => file.path.endsWith('.css'))
  if (!script || !css) throw new Error('The real rich-text component and its styles must both be bundled')
  bundle = script.text
  styles = css.text
  browser = await chromium.launch()
}, 120_000)

afterAll(async () => { await browser?.close() })

async function withEditor(
  html: string | null,
  action: (page: Page) => Promise<void>,
  expectedErrors: string[] = [],
) {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  try {
    await page.route('**/*', route => route.abort())
    await page.setContent('<!doctype html><html><head><meta charset="utf-8"></head><body><input id="outside" aria-label="Outside editor"><div id="app"></div></body></html>')
    await page.addStyleTag({ content: styles })
    await page.evaluate(value => Reflect.set(window, 'initialRichText', value), html)
    await page.addScriptTag({ content: bundle })
    await page.waitForFunction(() => Reflect.get(window, 'richTextReady') === true)
    await action(page)
    expect(errors).toEqual([])
    expect((await state(page)).errors).toEqual(expectedErrors)
  } finally {
    await page.close()
  }
}

const state = (page: Page) => page.evaluate(() => Reflect.get(window, 'richTextHarness').read())
const setValue = (page: Page, html: string | null) =>
  page.evaluate(value => Reflect.get(window, 'richTextHarness').setValue(value), html)

describe('controlled rich-text hydration in the real browser', () => {
  it('imports and reopens AI tables without creating an autosave echo', async () => {
    await withEditor('<p>Original body</p>', async page => {
      const rows = () => page.locator('.ql-editor tr').evaluateAll(elements => elements.map(row =>
        [...row.querySelectorAll('th, td')].map(cell => cell.textContent?.trim()),
      ))

      await setValue(page, aiRichText.html)
      expect(await rows()).toEqual(aiRichText.rows)
      expect((await state(page)).text).not.toContain('Original body')
      expect((await state(page)).updates).toEqual([])

      await page.evaluate(() => Reflect.get(window, 'richTextHarness').remount())
      expect(await rows()).toEqual(aiRichText.rows)
      expect((await state(page)).value).toBe(aiRichText.html)
      expect((await state(page)).updates).toEqual([])
    })
  })

  it('does not rewrite imported markup on mount or when reopening the field', async () => {
    const html = '<div><strong>Example quote</strong></div><p>Reference:&nbsp;Q-731</p><p><br /></p><p>Details</p>'
    await withEditor(html, async page => {
      expect((await state(page)).value).toBe(html)
      expect((await state(page)).updates).toEqual([])
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').undo())
      expect((await state(page)).value).toBe(html)
      expect((await state(page)).updates).toEqual([])
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').remount())
      expect((await state(page)).value).toBe(html)
      expect((await state(page)).updates).toEqual([])
      expect(await page.locator('.ql-toolbar').count()).toBe(1)
    })
  })

  it('replaces external content rather than inserting it into the existing document', async () => {
    await withEditor('<p>Original body</p>', async page => {
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').focus(3))
      for (const value of ['First replacement', 'Second replacement', 'Third replacement']) {
        const html = `<p>${value}</p>`
        await setValue(page, html)
        const current = await state(page)
        expect(current.text).toBe(`${value}\n`)
        expect(current.value).toBe(html)
        expect(current.updates).toEqual([])
        expect(current.focused).toBe(true)
      }
      await setValue(page, '<p>X</p>')
      expect((await state(page)).selection).toEqual({ index: 1, length: 0 })
    })
  })

  it('keeps equivalent canonical HTML from disturbing the caret or typed-text undo', async () => {
    await withEditor('<p>Alpha</p>', async page => {
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').focus(5))
      await page.keyboard.type('X')
      expect((await state(page)).text).toBe('AlphaX\n')
      expect((await state(page)).updates).toHaveLength(1)
      await setValue(page, '<div>AlphaX</div>')
      const current = await state(page)
      expect(current.text).toBe('AlphaX\n')
      expect(current.selection).toEqual({ index: 6, length: 0 })
      expect(current.updates).toHaveLength(1)
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').undo())
      expect((await state(page)).text).toBe('Alpha\n')
    })
  })

  it('publishes real edits, including clearing all content and editor API actions', async () => {
    await withEditor('<p>Alpha</p>', async page => {
      await page.locator('.ql-editor').fill('')
      await expect.poll(async () => (await state(page)).value).toBeNull()
      expect((await state(page)).updates).toEqual([null])
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').insert('Inserted'))
      await expect.poll(async () => (await state(page)).value).toBe('<p>Inserted</p>')
      expect((await state(page)).updates).toEqual([null, '<p>Inserted</p>'])
    })
  })

  it('does not focus or emit from a disabled editor when the parent changes its value', async () => {
    await withEditor('<p>Alpha</p>', async page => {
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').setDisabled(true))
      await page.locator('#outside').focus()
      await setValue(page, '<p>Canonical body</p>')
      expect((await state(page)).text).toBe('Canonical body\n')
      expect((await state(page)).enabled).toBe(false)
      expect((await state(page)).updates).toEqual([])
      expect(await page.locator('#outside').evaluate(element => element === document.activeElement)).toBe(true)
      await setValue(page, null)
      expect((await state(page)).text).toBe('\n')
      expect((await state(page)).value).toBeNull()
      expect((await state(page)).updates).toEqual([])
    })
  })

  it.each([null, '', '<p><br /></p>'])('does not publish or undo an initial empty value: %s', async html => {
    await withEditor(html, async page => {
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').undo())
      expect((await state(page)).value).toBe(html)
      expect((await state(page)).text).toBe('\n')
      expect((await state(page)).updates).toEqual([])
    })
  })

  it('clears obsolete empty-heading formats when the parent explicitly replaces the value', async () => {
    await withEditor('<h2><br /></h2>', async page => {
      await setValue(page, null)
      expect((await state(page)).html).not.toContain('<h2')
      expect((await state(page)).updates).toEqual([])
      await page.locator('.ql-editor').fill('New text')
      await expect.poll(async () => (await state(page)).value).toBe('<p>New text</p>')
    })
  })

  it('surfaces conversion failure without clearing valid content or emitting an edit', async () => {
    await withEditor('<p>Retained body</p>', async page => {
      await page.evaluate(() => Reflect.get(window, 'richTextHarness').failNextConversion())
      await setValue(page, '<p>New body</p>')
      expect((await state(page)).text).toBe('Retained body\n')
      expect((await state(page)).updates).toEqual([])
      await setValue(page, '<p>Recovered body</p>')
      expect((await state(page)).text).toBe('Recovered body\n')
      expect((await state(page)).updates).toEqual([])
    }, ['Injected clipboard conversion failure'])
  })
})
