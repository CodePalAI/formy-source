import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'
import { ACQUISITION_CHANNELS, attributionRoute, channelLabel } from '../../lib/backoffice/attribution.js'
import {
  AI_ASSISTANT_APP_PACKAGES,
  AI_ASSISTANT_HOSTS,
  AI_ASSISTANT_SOURCE_ALIASES,
  AI_ASSISTANT_SOURCES,
} from '../../lib/ai-assistant-sources.js'
import { ACTIVATION_DIMENSIONS, ACTIVATION_SOURCES, creatorAcquisitionDimensions } from '../../lib/backoffice/creator-activation.js'
import { SIGNUP_SOURCE_KEYS } from '../../lib/signup-sources.js'

/**
 * The AI-assistant channel lives in two languages. The API classifies and
 * reports it (`AiAssistantSources`, `AcquisitionChannel`); the client labels
 * it, filters by it and decides which assistant sources a report may show.
 * A host added on one side only would be classified but withheld, or shown
 * but never classified — both silent, both a wrong number on a dashboard.
 */

function read(relative: string): string {
  return readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')
}

function phpList(file: string, constant: string): string[] {
  const block = read(file).match(new RegExp(`const ${constant} = \\[([\\s\\S]*?)\\];`))
  expect(block, `${constant} not found in ${file}`).not.toBeNull()

  return Array.from(block![1].matchAll(/'([^']+)'/g), (match) => match[1])
}

const SOURCES_PHP = '../../../api/app/Service/Acquisition/AiAssistantSources.php'
const CHANNEL_PHP = '../../../api/app/Service/Acquisition/AcquisitionChannel.php'

function lookup(bundle: unknown) {
  return (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], bundle) ?? key
}

describe('AI-assistant channel wiring', () => {
  it('mirrors the API assistant list exactly', () => {
    expect(AI_ASSISTANT_HOSTS).toEqual(phpList(SOURCES_PHP, 'HOSTS'))
    expect(AI_ASSISTANT_SOURCE_ALIASES).toEqual(phpList(SOURCES_PHP, 'SOURCE_ALIASES'))
    expect(AI_ASSISTANT_APP_PACKAGES).toEqual(phpList(SOURCES_PHP, 'APP_PACKAGES'))
    expect(AI_ASSISTANT_SOURCES).toEqual([...AI_ASSISTANT_SOURCE_ALIASES, ...AI_ASSISTANT_HOSTS, ...AI_ASSISTANT_APP_PACKAGES])
  })

  it('lists channels in the same order as every API report', () => {
    expect(ACQUISITION_CHANNELS).toEqual(phpList(CHANNEL_PHP, 'ALL'))
    expect(ACTIVATION_DIMENSIONS.channel).toEqual([...ACQUISITION_CHANNELS, 'unknown'])
  })

  it.each([
    ['he', he, 'עוזרי AI'],
    ['en', en, 'AI assistants'],
  ])('labels every channel in %s, the assistant channel included', (_locale, bundle, assistant) => {
    const t = lookup(bundle)
    for (const channel of ACQUISITION_CHANNELS) {
      expect(t(`admin.backoffice.channels.${channel}`), `missing ${channel}`).not.toBe(`admin.backoffice.channels.${channel}`)
    }
    expect(channelLabel(t, 'ai_assistant')).toBe(assistant)
  })

  it('lets reports show assistant sources instead of withholding them', () => {
    for (const source of AI_ASSISTANT_SOURCES) {
      expect(ACTIVATION_SOURCES).toContain(source)
    }
    expect(creatorAcquisitionDimensions({ channel: 'ai_assistant', source: 'perplexity.ai' }))
      .toMatchObject({ channel: 'ai_assistant', source: 'perplexity.ai' })
    expect(creatorAcquisitionDimensions({ channel: 'ai_assistant', source: 'notchatgpt.com' }).source)
      .toBe('other_recorded')
  })

  it('filters the users list by the assistant channel', () => {
    expect(attributionRoute('channel', 'ai_assistant'))
      .toEqual({ path: '/admin/users', query: { channel: 'ai_assistant' } })
  })

  // The analytics panel counts the self-reported answer under the same token.
  it('shares the token with the "how did you hear about us" answer', () => {
    expect(SIGNUP_SOURCE_KEYS).toContain('ai_assistant')
  })

  // The owner pastes these into a GA4 custom channel group; they must keep
  // matching the list the product classifies with.
  it('keeps the documented GA4 channel regexes equal to the list', () => {
    const doc = read('../../../docs/first-touch-attribution.md')
    const block = doc.split('### Google Analytics parity')[1]?.match(/```text\n([\s\S]*?)```/)
    expect(block, 'GA4 regex block not found').not.toBeNull()
    const patterns = block![1].trim().split('\n').map((line) => new RegExp(line.trim()))
    const matches = (value: string) => patterns.some((pattern) => pattern.test(value))

    expect(patterns).toHaveLength(3)
    for (const host of AI_ASSISTANT_HOSTS) {
      expect(matches(host), host).toBe(true)
      expect(matches(`www.${host}`), `www.${host}`).toBe(true)
    }
    for (const label of [...AI_ASSISTANT_SOURCE_ALIASES, ...AI_ASSISTANT_APP_PACKAGES]) {
      expect(matches(label), label).toBe(true)
    }
    for (const outsider of ['google.com', 'bing.com', 'openai.com', 'notchatgpt.com', 'chatgpt.com.example', 'x.com', 'facebook.com']) {
      expect(matches(outsider), outsider).toBe(false)
    }
  })
})
