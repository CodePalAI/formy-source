#!/usr/bin/env node
/*
 * Review captures of the components in the local host, at Fireberry's real
 * side-panel size (450×844). Signs in through the real emailed-code flow
 * against the local Formy stack (the code is read from the API's mail log).
 *
 *   node dev/capture.mjs [--out <dir>] [--states a,b,c]
 */
import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const out = resolve(outIndex >= 0 ? args[outIndex + 1] : resolve(root, '../../.impeccable/review/fireberry'))
const mailLog = resolve(root, '../../api/storage/logs/laravel.log')
await mkdir(out, { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', deviceScaleFactor: 2 })
const page = await context.newPage()

async function panel() {
  const handle = await page.waitForSelector('#panel.open')
  return handle.contentFrame()
}

async function shot(name) {
  await page.waitForTimeout(700)
  const element = await page.$('#panel')
  await element.screenshot({ path: `${out}/${name}.png`, animations: 'disabled' })
  console.log(`captured ${name}`)
}

function latestCode() {
  // The mail log holds the raw message; the code ends the (encoded) subject.
  const text = readFileSync(mailLog, 'utf8').slice(-400_000)
  const codes = [...text.matchAll(/\?=\s+(\d{6})\s*$/gm)].map((m) => m[1])
  return codes[codes.length - 1]
}

const run = crypto.randomUUID()
const org = crypto.randomUUID()
const hostUrl = (record, surface = 'side') => `http://localhost:5180/?record=${record}&surface=${surface}&org=${org}&user=${run}&email=owner.${run.slice(0, 8)}@example.test`
await page.goto(hostUrl('account:shimrit'))
let frame = await panel()
await frame.waitForSelector('.panel-header-name, .quiet', { timeout: 20000 })
await frame.waitForSelector('.fp:not(.fp-skeleton)', { timeout: 20000 })
await shot('01-first-open-signed-out')

// Connect by code.
await frame.getByRole('button', { name: 'התחלה עם Formy' }).click()
await frame.waitForSelector('.code', { timeout: 20000 })
await shot('02-code')
await page.waitForTimeout(800)
const code = latestCode()
if (!code) throw new Error('no code in the mail log')
await frame.locator('.code-input').fill(code)
await frame.waitForSelector('.segmented', { timeout: 30000 })
await frame.waitForSelector('.fp:not(.fp-skeleton)', { timeout: 20000 })
await shot('03-ready-to-send')

// Another form.
await frame.getByRole('button', { name: /טופס אחר/ }).click()
await shot('04-form-menu')
await page.keyboard.press('Escape')

// More channels.
await frame.getByRole('button', { name: 'דרכים נוספות לשלוח' }).click()
await shot('05-more-channels')
await page.keyboard.press('Escape')

// Send to myself (a free test).
await frame.getByRole('button', { name: 'דרכים נוספות לשלוח' }).click()
await frame.getByRole('menuitemradio', { name: /שליחה אליי לבדיקה/ }).click()
await frame.getByRole('button', { name: 'שליחה אליי לבדיקה' }).click()
await frame.waitForSelector('.trip-head', { timeout: 20000 })
await shot('06-sent-test')

// A real send by link, answered on the customer's phone, and the return.
await frame.getByRole('button', { name: 'שליחת טופס נוסף מהכרטיס' }).click()
await frame.waitForSelector('.fp:not(.fp-skeleton)', { timeout: 20000 })
await frame.getByRole('button', { name: 'דרכים נוספות לשלוח' }).click()
await frame.getByRole('menuitemradio', { name: /העתקת קישור/ }).click()
await frame.getByRole('button', { name: 'יצירת קישור אישי והעתקה' }).click()
await frame.waitForSelector('.link-box input', { timeout: 20000 })
await shot('10-link-sent')
const url = await frame.locator('.link-box input').inputValue()

const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', deviceScaleFactor: 2, isMobile: true, hasTouch: true })
const customer = await phone.newPage()
await customer.goto(url)
await customer.getByLabel('אימייל').fill('shimrit@example.com')
await customer.getByLabel('רחוב ומספר').fill('הרצל 12')
await customer.getByLabel('מיקוד').fill('3303111')
const city = customer.getByLabel('עיר')
await city.fill('תל אביב')
await customer.getByText('קראתי ואני מאשר/ת').click()
await customer.getByText(/עיינתי במה שמוצג למעלה/).click()
const pad = customer.locator('canvas').first()
await pad.scrollIntoViewIfNeeded()
const box = await pad.boundingBox()
if (box) {
  await customer.mouse.move(box.x + 30, box.y + box.height / 2)
  await customer.mouse.down()
  for (let i = 1; i <= 12; i++) await customer.mouse.move(box.x + 30 + i * 18, box.y + box.height / 2 + (i % 2 ? -14 : 14))
  await customer.mouse.up()
}
await customer.screenshot({ path: `${out}/11-customer-form.png`, fullPage: true })
await customer.getByRole('button', { name: /שליחה וחתימה/ }).click()
await customer.waitForTimeout(2500)
await customer.screenshot({ path: `${out}/12-customer-done.png` })
await phone.close()

await frame.waitForSelector('.return-list', { timeout: 45000 })
await page.waitForTimeout(1500)
await shot('13-return')

// Deal card.
await page.selectOption('#record', 'opportunity:deal')
await frame.waitForSelector('.panel-header-name', { timeout: 20000 })
await frame.waitForSelector('.fp:not(.fp-skeleton)', { timeout: 20000 })
await shot('07-deal')

// Not on a card.
await page.selectOption('#record', 'view:accounts')
await frame.waitForSelector('.quiet', { timeout: 20000 })
await shot('08-not-on-card')

// A company with no mobile and no email.
await page.selectOption('#record', 'account:empty')
await frame.waitForSelector('.panel-header-name', { timeout: 20000 })
await shot('09-no-contact')

// The record component on the same card, and the Formy page.
await page.goto(hostUrl('account:shimrit', 'record'))
const recordFrame = await (await page.waitForSelector('#record-frame')).contentFrame()
await recordFrame.waitForSelector('.trip-head, .fp:not(.fp-skeleton), .dock', { timeout: 30000 })
await page.waitForTimeout(1500)
await (await page.$('#record-frame')).screenshot({ path: `${out}/14-record-component.png` })
console.log('captured 14-record-component')

await page.goto(hostUrl('account:shimrit', 'global'))
const globalFrame = await (await page.waitForSelector('#global-frame')).contentFrame()
await globalFrame.waitForSelector('.gp-nav, .connect-card', { timeout: 30000 })
await page.waitForTimeout(1000)
await page.screenshot({ path: `${out}/15-global-start.png` })
console.log('captured 15-global-start')
for (const [label, name] of [['טפסים ומיפוי', '16-global-forms'], ['פעילות', '17-global-activity'], ['סנכרון ברקע', '18-global-sync'], ['משתמשים', '19-global-people'], ['מסלול', '20-global-plan']]) {
  await globalFrame.getByRole('button', { name: label, exact: false }).first().click()
  await page.waitForTimeout(900)
  if (name === '16-global-forms') {
    await globalFrame.getByRole('button', { name: 'מיפוי שדות' }).first().click()
    await globalFrame.waitForSelector('table.mapping select', { timeout: 30000 })
    await page.waitForTimeout(800)
  }
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log(`captured ${name}`)
}

await browser.close()
