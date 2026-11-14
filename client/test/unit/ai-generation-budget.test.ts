import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { queueRetryAfter } from '../utils/queue-config'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import {
  AI_GENERATION_MAX_ATTEMPTS,
  AI_GENERATION_POLL_INTERVAL_MS,
} from '../../composables/forms/useAiGenerationJob.js'

/**
 * "Build with AI" spans the client poller, the queue worker and the retry
 * window, and each half is edited on its own. When the client gives up first
 * the user is told the run timed out while the worker is still going and will
 * happily finish and bill an OpenAI call nobody reads; when `retry_after`
 * fires first a second worker double-runs the same generation. Neither shows
 * up in a unit test of either side alone, so pin the three to each other here.
 */

const apiPath = (relative: string) => resolve(__dirname, '../../../api', relative)

const jobSource = readFileSync(apiPath('app/Jobs/Form/GenerateAiForm.php'), 'utf8')

const clientBudgetSeconds = (AI_GENERATION_MAX_ATTEMPTS * AI_GENERATION_POLL_INTERVAL_MS) / 1000

describe('AI generation time budget', () => {
  it('polls for exactly as long as the job is allowed to run', () => {
    const timeout = jobSource.match(/public\s+\$timeout\s*=\s*(\d+)\s*;/)

    expect(timeout, 'GenerateAiForm must declare an explicit $timeout').not.toBeNull()
    expect(clientBudgetSeconds).toBe(Number(timeout![1]))
  })

  it('never retries a generation, so a slow run cannot be billed twice', () => {
    expect(jobSource).toMatch(/public\s+\$tries\s*=\s*1\s*;/)
  })

  it('leaves the retry window wider than the job timeout', () => {
    expect(queueRetryAfter()).toBeGreaterThan(clientBudgetSeconds)
  })
})

describe('AI generation progress copy', () => {
  const locales = { en, he } as Record<string, any>
  const aiCopy = (locale: string) => locales[locale].forms.create.ai as Record<string, string>

  it.each(['en', 'he'])('%s carries every stage the poller can reach', (locale) => {
    const copy = aiCopy(locale)

    for (const key of ['generating', 'generating_logic', 'generating_slow']) {
      expect(copy[key], `${locale}.${key} is missing`).toBeTruthy()
      expect(copy[key], `${locale}.${key} must interpolate the counter`).toContain('{seconds}')
    }

    expect(copy.stop, `${locale}.stop is missing`).toBeTruthy()
    expect(copy.timeout_error, `${locale}.timeout_error is missing`).toBeTruthy()
  })

  it.each(['en', 'he'])('%s does not promise a duration the pipeline cannot hold', (locale) => {
    // Two model calls replaced one, so the old "~30 sec" became a promise the
    // generator breaks on most non-trivial prompts.
    const hint = aiCopy(locale).duration_hint
    const largest = Math.max(...(hint.match(/\d+/g) ?? ['0']).map(Number))

    expect(largest).toBeGreaterThanOrEqual(60)
  })
})
