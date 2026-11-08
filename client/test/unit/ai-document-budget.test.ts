import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { queueRetryAfter } from '../utils/queue-config'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import {
  AI_DOCUMENT_BUDGET_MS,
  AI_DOCUMENT_POLL_SCHEDULE_MS,
  AI_DOCUMENT_POLL_INTERVAL_MS,
  AI_DOCUMENT_MAX_BYTES,
  AI_DOCUMENT_ACCEPT,
  pollAttemptsWithin,
  pollDelayAt,
} from '../../composables/forms/useAiDocumentReader.js'

/**
 * "Upload a paper form" spans four files that are edited separately: the client
 * poller, the queue worker, the upload validation rules, and the mime list the
 * prompt knows how to send.
 *
 * Each mismatch fails in a way no single-sided unit test would catch. A client
 * that gives up first tells the author the read failed while a vision call they
 * have already been charged for is still running and about to succeed. A client
 * size or mime limit looser than the server's turns a cheap local rejection into
 * a slow upload that 422s. One tighter refuses documents the product accepts.
 *
 * Mirrors `ai-generation-budget.test.ts`, which pins the same seam for the text
 * generator.
 */

const apiPath = (relative: string) => resolve(__dirname, '../../../api', relative)

const jobSource = readFileSync(apiPath('app/Jobs/Form/ReadAiFormDocument.php'), 'utf8')
const requestSource = readFileSync(apiPath('app/Http/Requests/AiReadDocumentRequest.php'), 'utf8')
/**
 * Which formats an upload accepts now lives in a trait, shared by the single
 * document upload and the archive importer. Read here so the two doors into the
 * reader cannot drift apart from each other or from what the UI offers.
 */
const rulesSource = readFileSync(apiPath('app/Http/Requests/Concerns/ValidatesFormDocuments.php'), 'utf8')
const promptSource = readFileSync(apiPath('app/Service/AI/Prompts/Form/ReadFormDocumentPrompt.php'), 'utf8')
// Where the decision about how a file reaches the model now lives, shared by
// the document reader, form generation and the editor's assistant, so the
// three cannot drift into accepting different things.
const attachmentSource = readFileSync(apiPath('app/Service/AI/AiAttachmentMessage.php'), 'utf8')
const extractorSource = readFileSync(apiPath('app/Service/AI/DocxTextExtractor.php'), 'utf8')
const docExtractorSource = readFileSync(apiPath('app/Service/AI/DocTextExtractor.php'), 'utf8')
const documentTextSource = readFileSync(apiPath('app/Service/AI/DocumentText/DocumentTextExtractors.php'), 'utf8')
const acceptEntries = AI_DOCUMENT_ACCEPT.split(',')
const acceptMimes = acceptEntries.filter(value => !value.startsWith('.'))
const acceptExtensions = acceptEntries.filter(value => value.startsWith('.')).map(value => value.slice(1))

/** The legacy Word mime as its extractor declares it. */
function docMimeFromSource(): string {
  const match = docExtractorSource.match(/const MIME\s*=\s*'([^']+)'/)
  expect(match, 'DocTextExtractor must declare its MIME').not.toBeNull()

  return match![1]
}

/** The Word mime as the extractor declares it, so moving that constant fails here. */
function docxMimeFromSource(): string {
  const match = extractorSource.match(/const MIME\s*=\s*'([^']+)'/)
  expect(match, 'DocxTextExtractor must declare its MIME').not.toBeNull()

  return match![1]
}
const clientBudgetSeconds = AI_DOCUMENT_BUDGET_MS / 1000

describe('AI document read time budget', () => {
  it('polls for exactly as long as the job is allowed to run', () => {
    const timeout = jobSource.match(/public\s+\$timeout\s*=\s*(\d+)\s*;/)

    expect(timeout, 'ReadAiFormDocument must declare an explicit $timeout').not.toBeNull()
    expect(clientBudgetSeconds).toBe(Number(timeout![1]))
  })

  it('spends the whole budget it claims', () => {
    // The budget is a constant now rather than attempts x interval, because the
    // delays vary: the early checks are fast so a document read in three
    // seconds is reported in three. The number of attempts is derived from the
    // budget, and this is what keeps the derivation honest — the schedule must
    // actually fill the window, not stop short of it and give up early on a
    // slow read that was still going to succeed.
    const attempts = pollAttemptsWithin()
    const spent = Array.from({ length: attempts }, (_, index) => pollDelayAt(index))
      .reduce((total, delay) => total + delay, 0)

    expect(spent).toBeLessThanOrEqual(AI_DOCUMENT_BUDGET_MS)
    // Within one steady interval of the ceiling: any more unspent than that and
    // the client is giving up while the worker is still allowed to answer.
    expect(AI_DOCUMENT_BUDGET_MS - spent).toBeLessThan(AI_DOCUMENT_POLL_INTERVAL_MS)
  })

  it('checks quickly before it settles into a rhythm', () => {
    // A flat five-second interval meant the first sign of life for any upload,
    // however small, arrived five seconds after it was chosen. That is most of
    // the perceived wait for a single-page scan, and all of it is ours.
    expect(AI_DOCUMENT_POLL_SCHEDULE_MS[0]).toBeLessThanOrEqual(1_500)

    // Monotonic and converging on the steady interval, so a long read is not
    // hammering the API for two minutes.
    const schedule = [...AI_DOCUMENT_POLL_SCHEDULE_MS]
    expect([...schedule].sort((a, b) => a - b)).toEqual(schedule)
    expect(schedule[schedule.length - 1]).toBeLessThanOrEqual(AI_DOCUMENT_POLL_INTERVAL_MS)
    expect(pollDelayAt(schedule.length)).toBe(AI_DOCUMENT_POLL_INTERVAL_MS)
  })

  it('never retries a read, so a slow vision call cannot be billed twice', () => {
    expect(jobSource).toMatch(/public\s+\$tries\s*=\s*1\s*;/)
  })

  it('leaves the retry window wider than the job timeout', () => {
    expect(queueRetryAfter()).toBeGreaterThan(clientBudgetSeconds)
  })
})

describe('AI document upload limits', () => {
  it('refuses the same file size the server refuses', () => {
    const maxKilobytes = requestSource.match(/MAX_KILOBYTES\s*=\s*(\d+)\s*;/)

    expect(maxKilobytes, 'AiReadDocumentRequest must declare MAX_KILOBYTES').not.toBeNull()
    expect(AI_DOCUMENT_MAX_BYTES).toBe(Number(maxKilobytes![1]) * 1024)
  })

  it('offers only mime types the prompt knows how to send', () => {
    // The prompt lists image and PDF mimes literally, and reaches the two Word
    // ones through their extractor constants — resolved here rather than
    // hardcoded, so moving either constant still fails this test rather than
    // passing it by accident.
    const supported = [...promptSource.matchAll(/'(image\/[a-z]+|application\/[a-z0-9.+-]+|text\/[a-z0-9.+-]+)'/g)].map(m => m[1])

    if (/DocxTextExtractor::MIME/.test(promptSource)) {
      supported.push(docxMimeFromSource())
    }

    if (/DocTextExtractor::MIME/.test(promptSource)) {
      supported.push(docMimeFromSource())
    }

    for (const mime of acceptMimes) {
      expect(supported, `${mime} is offered to the user but the prompt cannot send it`).toContain(mime)
    }
  })

  it('offers only formats the upload validation accepts', () => {
    const rule = rulesSource.match(/'mimes:([^']+)'/)

    expect(rule, 'ValidatesFormDocuments must declare its accepted extensions').not.toBeNull()
    const extensions = rule![1].split(',')

    // Word is deliberately absent from the `mimes:` list. A .docx *is* a ZIP
    // and a .doc is an Office container shared with Excel, so a host whose
    // magic database is out of date reports something generic for both — the
    // request proves each one by opening it and looking for the document
    // inside, which is also the only check that matters.
    expect(rulesSource).toContain('DocumentTextExtractors::isStructurallyValid')
    expect(documentTextSource).toContain('DocxTextExtractor::isWordDocument')
    expect(documentTextSource).toContain('DocTextExtractor::isWordDocument')
    expect(extensions).not.toContain('docx')
    expect(extensions).not.toContain('doc')

    // `image/jpeg` covers both `jpeg` and `jpg`, and the browser reports the
    // mime while Laravel checks the extension — so compare on the subtype.
    for (const mime of acceptMimes) {
      if (
        mime === docxMimeFromSource()
        || mime === 'application/msword'
        || documentTextSource.includes(`'mime' => '${mime}'`)
      ) continue

      const expected = mime.split('/')[1]
      expect(extensions, `${mime} is offered but ${expected} is not an accepted extension`).toContain(expected)
    }

    for (const extension of acceptExtensions) {
      if (['jpeg', 'jpg', 'png', 'webp', 'gif', 'heic', 'heif', 'pdf'].includes(extension)) continue
      expect(documentTextSource, `.${extension} is offered but not registered server-side`).toContain(`'${extension}' =>`)
    }
  })

  it('accepts legacy binary Word rather than refusing it', () => {
    // A form library being migrated is full of these, and telling somebody to
    // open several hundred files and press "Save As" is the work the product
    // was brought in to remove. Both sides must offer it.
    expect(AI_DOCUMENT_ACCEPT.split(',')).toContain('application/msword')
    expect(rulesSource).not.toContain('ai_document_legacy_doc')

    // Something must actually read it, not just let it past validation - and
    // the prompt must still route through that shared decision rather than
    // quietly growing its own.
    expect(documentTextSource).toContain('DocTextExtractor')
    expect(promptSource).toContain('AiAttachmentMessage::partFor')

    // And when one genuinely cannot be read, the message says what to do next.
    expect(en.forms.create.ai.document.error_doc_unreadable).toContain('DOCX')
    expect(he.forms.create.ai.document.error_doc_unreadable).toContain('DOCX')
  })
})

describe('AI document copy', () => {
  const keys = [
    'title', 'subtitle', 'choose', 'capture', 'formats', 'or',
    'reading_title', 'reading_hint', 'reading_hint_long', 'cancel',
    'done_title', 'discard', 'more_fields', 'review_hint',
    'prompt_label', 'prompt_hint',
    'error_title', 'error_generic', 'error_too_large', 'error_unsupported', 'error_doc_unreadable',
    'error_timeout', 'error_unreadable', 'retry',
  ]

  it.each(['he', 'en'])('is fully translated in %s', (locale) => {
    const messages = (locale === 'he' ? he : en) as Record<string, any>
    const block = messages.forms.create.ai.document

    expect(block, `${locale} is missing forms.create.ai.document`).toBeTruthy()
    for (const key of keys) {
      expect(String(block[key] ?? ''), `${locale}.forms.create.ai.document.${key}`).not.toBe('')
    }
  })

  // Both are rendered with a count, and vue-i18n silently falls back to the
  // singular when the plural branch is missing — which reads as broken Hebrew
  // rather than as a missing string.
  it.each(['he', 'en'])('pluralises the count strings in %s', (locale) => {
    const messages = (locale === 'he' ? he : en) as Record<string, any>
    const block = messages.forms.create.ai.document

    expect(block.done_title).toContain('|')
    expect(block.more_fields).toContain('|')
  })
})
