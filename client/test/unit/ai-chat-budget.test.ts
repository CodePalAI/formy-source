import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { queueRetryAfter } from '../utils/queue-config'
import {
  AI_CHAT_MAX_ATTEMPTS,
  AI_CHAT_POLL_INTERVAL_MS,
} from '../../composables/forms/useAiFormChat.js'
import { AI_DOCUMENT_BUDGET_MS } from '../../composables/forms/useAiDocumentReader.js'

/**
 * The same three-way pin as `ai-generation-budget.test.ts`, for the chat and
 * for reading a document on its own.
 *
 * A chat turn that copies a long attached form runs for minutes. The chat used
 * to stop polling at 140 seconds, well before the worker finished, so the
 * owner saw "taking too long" while the questions were still being read. They
 * were charged for the turn and never got its result.
 */

const apiPath = (relative: string) => resolve(__dirname, '../../../api', relative)

const timeoutOf = (job: string) => {
  const source = readFileSync(apiPath(`app/Jobs/Form/${job}.php`), 'utf8')
  const timeout = source.match(/public\s+\$timeout\s*=\s*(\d+)\s*;/)

  expect(timeout, `${job} must declare an explicit $timeout`).not.toBeNull()
  return { seconds: Number(timeout![1]), source }
}

describe('AI chat time budget', () => {
  const chatBudgetSeconds = (AI_CHAT_MAX_ATTEMPTS * AI_CHAT_POLL_INTERVAL_MS) / 1000

  it('keeps polling until the job has either finished or been stopped', () => {
    const { seconds } = timeoutOf('GenerateAiFormChat')

    expect(chatBudgetSeconds).toBeGreaterThanOrEqual(seconds)
  })

  it('never retries a turn, so a slow one cannot be applied or billed twice', () => {
    expect(timeoutOf('GenerateAiFormChat').source).toMatch(/public\s+\$tries\s*=\s*1\s*;/)
  })

  it('leaves the retry window wider than the turn may run', () => {
    expect(queueRetryAfter()).toBeGreaterThan(timeoutOf('GenerateAiFormChat').seconds)
  })
})

describe('reading a document on its own', () => {
  it('waits for as long as the job may run', () => {
    const { seconds, source } = timeoutOf('ReadAiFormDocument')

    expect(AI_DOCUMENT_BUDGET_MS / 1000).toBeGreaterThanOrEqual(seconds)
    expect(source).toMatch(/public\s+\$tries\s*=\s*1\s*;/)
    expect(queueRetryAfter()).toBeGreaterThan(seconds)
  })
})
