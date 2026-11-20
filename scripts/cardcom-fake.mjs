#!/usr/bin/env node
// A pretend Cardcom for worktree stacks and Playwright: LowProfile/Create,
// LowProfile/GetLpResult and a hosted payment page with pay, decline and
// cancel buttons. It never sees card data either: the page has no card field.
//
//   node scripts/cardcom-fake.mjs --port 38123
//
// codex-worktree-up.sh starts it when CODEX_CARDCOM_FAKE=1 and points the API
// at it through CARDCOM_BASE_URL, which CardcomClient ignores in production.
// Answers are the captured fixtures in api/tests/Fixtures/Cardcom with the
// request's values filled in, so the real CardcomClient and verifier run.
//
// The API name "wrong-api-name" answers like a wrong key (HTTP 401, 603), and
// "unlinked-api-name" like a key from another terminal (HTTP 401, 614).
// GET /__fake/pages lists what Formy sent, without the API names, and
// GET /__fake/embed?src=<form address> is a business's page with the form embedded.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixture = name => JSON.parse(readFileSync(resolve(root, 'api/tests/Fixtures/Cardcom', `${name}.json`), 'utf8'))

const portArg = process.argv.indexOf('--port')
const port = Number(portArg > -1 ? process.argv[portArg + 1] : process.env.CARDCOM_FAKE_PORT || 38000)
const host = process.env.CARDCOM_FAKE_HOST || '127.0.0.1'

const REJECTED_KEYS = {
  'wrong-api-name': 'wrong-key',
  'unlinked-api-name': 'terminal-not-linked',
}

// LowProfileId -> { create, state, installments, transactionId, documentNumber }
const pages = new Map()
let nextTransactionId = 180000100
let nextDocumentNumber = 10500

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string'
  res.writeHead(status, {
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  })
  res.end(isJson ? JSON.stringify(body) : body)
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    const chunks = []
    req.on('data', chunk => chunks.push(chunk))
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function parseJson(text) {
  try {
    return JSON.parse(text || '{}')
  } catch {
    return null
  }
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
}

function rejectedKey(apiName) {
  const name = REJECTED_KEYS[apiName]
  return name ? fixture(name) : null
}

function money(value) {
  return Math.round(Number(value) * 100) / 100
}

function lpResult(id, page) {
  const create = page.create
  const terminal = Number(create.TerminalNumber)
  if (page.state === 'created') {
    return Object.assign(fixture('get-lp-result-pending'), {
      TerminalNumber: terminal,
      LowProfileId: id,
      ReturnValue: create.ReturnValue ?? null,
    })
  }

  const wantsDocument = Boolean(create.Document)
  const result = fixture(page.state === 'declined' ? 'get-lp-result-declined' : (wantsDocument ? 'get-lp-result-paid-document' : 'get-lp-result-paid'))
  const amount = money(create.Amount)
  const installments = page.state === 'paid' ? page.installments : 1
  const first = money(amount - money(amount / installments) * (installments - 1))

  Object.assign(result, {
    TerminalNumber: terminal,
    LowProfileId: id,
    ReturnValue: create.ReturnValue ?? null,
    TranzactionId: page.transactionId,
  })
  result.UIValues.NumOfPayments = installments
  Object.assign(result.TranzactionInfo, {
    TranzactionId: page.transactionId,
    TerminalNumber: terminal,
    Amount: amount,
    CoinId: Number(create.ISOCoinId || 1),
    CreateDate: new Date().toISOString().slice(0, 19),
    NumberOfPayments: installments,
    FirstPaymentAmount: installments > 1 ? first : amount,
    ConstPaymentAmount: installments > 1 ? money(amount / installments) : amount,
    PaymentType: installments > 1 ? 'Payments' : 'Regular',
  })
  if (result.DocumentInfo) {
    result.DocumentInfo.DocumentNumber = page.documentNumber
  }

  return result
}

async function createPage(req, res) {
  const body = parseJson(await readBody(req))
  if (!body) {
    return send(res, 400, { ResponseCode: 1, Description: 'Invalid JSON' })
  }
  const rejected = rejectedKey(body.ApiName)
  if (rejected) {
    return send(res, 401, rejected)
  }
  const missing = ['TerminalNumber', 'ApiName', 'Amount', 'SuccessRedirectUrl', 'FailedRedirectUrl', 'WebHookUrl']
    .filter(key => body[key] === undefined || body[key] === null || body[key] === '')
  if (missing.length) {
    return send(res, 200, { ResponseCode: 5000, Description: `Missing ${missing.join(', ')}` })
  }

  const id = randomUUID()
  pages.set(id, { create: body, state: 'created', installments: 1, transactionId: 0, documentNumber: 0 })

  const origin = `http://${req.headers.host}`
  const terminal = encodeURIComponent(body.TerminalNumber)
  return send(res, 200, Object.assign(fixture('create-success'), {
    LowProfileId: id,
    Url: `${origin}/External/lowProfileClearing/${terminal}.aspx?LowProfileCode=${id}`,
    UrlToPayPal: `${origin}/External/LowProfileRedirectToPayPal.aspx?TerminalNumber=${terminal}&LowProfileCode=${id}`,
    UrlToBit: `${origin}/api/LPC5/Bit?TerminalNumber=${terminal}&LowProfileCode=${id}&e=0`,
  }))
}

async function getLpResult(req, res) {
  const body = parseJson(await readBody(req))
  if (!body) {
    return send(res, 400, { ResponseCode: 1, Description: 'Invalid JSON' })
  }
  const rejected = rejectedKey(body.ApiName)
  if (rejected) {
    return send(res, 401, rejected)
  }
  const page = pages.get(String(body.LowProfileId || ''))
  if (!page || String(page.create.TerminalNumber) !== String(body.TerminalNumber)) {
    return send(res, 200, fixture('get-lp-result-not-found'))
  }

  return send(res, 200, lpResult(body.LowProfileId, page))
}

function withCardcomParams(url, id, page, responseCode) {
  // Cardcom appends these to every redirect (sic: ResponeCode). Formy must
  // ignore them, so the pretend page sends them too.
  const target = new URL(url)
  target.searchParams.set('terminalnumber', String(page.create.TerminalNumber))
  target.searchParams.set('lowprofilecode', id)
  target.searchParams.set('ResponeCode', String(responseCode))
  target.searchParams.set('Operation', '1')
  target.searchParams.set('ResponseCode', String(responseCode))
  target.searchParams.set('Status', String(responseCode))

  return target.toString()
}

async function notify(id, page) {
  try {
    await fetch(page.create.WebHookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lpResult(id, page)),
      signal: AbortSignal.timeout(20000),
    })
  } catch (error) {
    console.error(`[cardcom-fake] webhook for ${id} failed: ${error.message}`)
  }
}

async function finishPage(req, res, id, action) {
  const page = pages.get(id)
  if (!page) {
    return send(res, 404, renderMessage('הדף לא נמצא'))
  }
  if (page.state !== 'created') {
    return send(res, 409, renderMessage('העסקה כבר הסתיימה'))
  }
  const form = new URLSearchParams(await readBody(req))

  if (action === 'cancel') {
    const cancelUrl = page.create.CancelRedirectUrl || page.create.FailedRedirectUrl
    return send(res, 303, '', { Location: withCardcomParams(cancelUrl, id, page, 5119) })
  }

  if (action === 'pay') {
    const max = Math.max(1, Number(page.create.AdvancedDefinition?.MaxNumOfPayments || 1))
    page.installments = Math.min(max, Math.max(1, Number(form.get('installments') || 1)))
    page.state = 'paid'
    page.transactionId = nextTransactionId++
    page.documentNumber = page.create.Document ? nextDocumentNumber++ : 0
  } else {
    page.state = 'declined'
    page.transactionId = nextTransactionId++
  }

  // Real Cardcom sends the webhook on its own schedule; awaiting it here keeps
  // test runs deterministic, and Formy verifies either way.
  await notify(id, page)
  const target = page.state === 'paid' ? page.create.SuccessRedirectUrl : page.create.FailedRedirectUrl

  return send(res, 303, '', { Location: withCardcomParams(target, id, page, page.state === 'paid' ? 0 : 33) })
}

const PAGE_STYLE = `
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif; background: #eef1f5; color: #1c2430; }
  main { max-width: 420px; margin: 0 auto; padding: 24px 16px 40px; }
  .ribbon { background: #fff4d6; color: #6b4e00; border-radius: 10px; padding: 10px 12px; font-size: 14px; line-height: 1.45; }
  .card { margin-top: 16px; background: #fff; border-radius: 14px; padding: 20px; box-shadow: 0 1px 2px rgba(16, 24, 40, .08); }
  h1 { margin: 0 0 4px; font-size: 18px; }
  .product { margin: 0; color: #4b5565; font-size: 15px; }
  .amount { margin: 16px 0; font-size: 32px; font-weight: 700; font-variant-numeric: tabular-nums; }
  label { display: block; font-size: 14px; margin-bottom: 6px; }
  select { width: 100%; min-height: 44px; font: inherit; padding: 8px 10px; border: 1px solid #c7ced9; border-radius: 10px; background: #fff; }
  .actions { display: grid; gap: 10px; margin-top: 20px; }
  button { min-height: 48px; font: inherit; font-weight: 600; border-radius: 10px; border: 1px solid transparent; cursor: pointer; }
  .pay { background: #0b6bcb; color: #fff; }
  .decline { background: #fff; color: #b42318; border-color: #f0b8b3; }
  .cancel { background: transparent; color: #4b5565; }
`

function renderShell(title, inner) {
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${PAGE_STYLE}</style>
</head>
<body><main>
<p class="ribbon">Cardcom מדומה לבדיקות. אין כאן כרטיס אמיתי ואין חיוב.</p>
${inner}
</main></body>
</html>`
}

function renderMessage(message) {
  return renderShell(message, `<section class="card"><h1>${escapeHtml(message)}</h1></section>`)
}

function renderPage(id, page) {
  const create = page.create
  if (page.state !== 'created') {
    return renderMessage('העסקה כבר הסתיימה')
  }
  const max = Math.max(1, Number(create.AdvancedDefinition?.MaxNumOfPayments || 1))
  const options = Array.from({ length: max }, (_, i) => `<option value="${i + 1}">${i + 1}</option>`).join('')
  const amount = Number(create.Amount).toLocaleString('he-IL', { style: 'currency', currency: 'ILS' })
  const installments = max > 1
    ? `<label for="installments">מספר תשלומים</label>
       <select id="installments" name="installments" data-testid="fake-cardcom-installments">${options}</select>`
    : ''

  return renderShell('תשלום מאובטח', `
<section class="card" aria-labelledby="title">
  <h1 id="title">תשלום מאובטח</h1>
  <p class="product" data-testid="fake-cardcom-product">${escapeHtml(create.ProductName || '')}</p>
  <p class="amount" data-testid="fake-cardcom-amount">${escapeHtml(amount)}</p>
  <form method="post" action="/External/fake/${id}/pay">
    ${installments}
    <div class="actions">
      <button class="pay" type="submit" data-testid="fake-cardcom-pay">שלם</button>
      <button class="decline" type="submit" formaction="/External/fake/${id}/decline" data-testid="fake-cardcom-decline">סירוב (כרטיס נדחה)</button>
      <button class="cancel" type="submit" formaction="/External/fake/${id}/cancel" data-testid="fake-cardcom-cancel">ביטול וחזרה</button>
    </div>
  </form>
</section>`)
}

function listPages() {
  return [...pages.entries()].map(([id, page]) => {
    const { ApiName, ApiPassword, ...create } = page.create
    return { id, state: page.state, installments: page.installments, transactionId: page.transactionId, create }
  })
}

// A business's own site with the form embedded, on an origin of its own.
// Chrome lets a page on this machine frame another one only when both really
// are on this machine, which a page Playwright makes up is not.
function embedHost(res, src) {
  let frame
  try {
    frame = new URL(src)
  } catch {
    return send(res, 400, renderMessage('חסרה כתובת טופס'))
  }
  if (!['http:', 'https:'].includes(frame.protocol)) {
    return send(res, 400, renderMessage('חסרה כתובת טופס'))
  }

  return send(res, 200, `<!doctype html>
<html lang="he" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>האתר של העסק</title></head>
<body style="margin:0">
<iframe title="טופס" src="${escapeHtml(frame.toString())}" style="width:100%;height:900px;border:0"></iframe>
</body>
</html>`)
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const path = url.pathname
  const handle = async () => {
    if (req.method === 'GET' && path === '/health') {
      return send(res, 200, { ok: true })
    }
    if (req.method === 'POST' && path === '/api/v11/LowProfile/Create') {
      return createPage(req, res)
    }
    if (req.method === 'POST' && path === '/api/v11/LowProfile/GetLpResult') {
      return getLpResult(req, res)
    }
    if (req.method === 'GET' && /^\/External\/lowProfileClearing\/[^/]+\.aspx$/.test(path)) {
      const id = url.searchParams.get('LowProfileCode') || ''
      const page = pages.get(id)
      return page ? send(res, 200, renderPage(id, page)) : send(res, 404, renderMessage('הדף לא נמצא'))
    }
    const finish = path.match(/^\/External\/fake\/([0-9a-f-]{36})\/(pay|decline|cancel)$/)
    if (req.method === 'POST' && finish) {
      return finishPage(req, res, finish[1], finish[2])
    }
    if (req.method === 'GET' && path === '/__fake/pages') {
      return send(res, 200, listPages())
    }
    if (req.method === 'GET' && path === '/__fake/embed') {
      return embedHost(res, url.searchParams.get('src') || '')
    }

    return send(res, 404, { ResponseCode: 404, Description: 'Not found' })
  }

  handle().catch((error) => {
    console.error(`[cardcom-fake] ${req.method} ${path}: ${error.stack || error.message}`)
    if (!res.headersSent) {
      send(res, 500, { ResponseCode: 500, Description: 'Fake error' })
    }
  })
})

server.listen(port, host, () => {
  console.log(`[cardcom-fake] listening on http://${host}:${port}`)
})
