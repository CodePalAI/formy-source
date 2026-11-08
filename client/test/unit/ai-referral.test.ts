import { describe, expect, it } from 'vitest'
import {
  aiReferralPlanFacts,
  aiReferralSignupRoute,
  assistantName,
  detectAiAssistant,
  isAiReferralPath,
  normalizeAssistantKey,
  templateSlugFromPath,
} from '../../lib/marketing/ai-referral'
import { normalizeSignupRef } from '../../lib/auth/signup-ref'
import { buildAuthIntention, normalizeTemplateRef } from '../../lib/auth/template-intent'

describe('AI-referral detection', () => {
  it.each([
    ['?utm_source=chatgpt.com', '', 'chatgpt'],
    ['?utm_source=ChatGPT.com&utm_medium=referral', '', 'chatgpt'],
    ['?utm_source=perplexity', '', 'perplexity'],
    ['', 'https://chatgpt.com/', 'chatgpt'],
    ['', 'https://www.perplexity.ai/search/abc', 'perplexity'],
    ['', 'https://gemini.google.com/', 'gemini'],
    ['', 'https://claude.ai/chat/x', 'claude'],
    ['', 'https://copilot.microsoft.com/', 'copilot'],
    ['', 'https://chat.deepseek.com/', 'assistant'],
  ])('recognises %s %s as %s', (search, referrer, expected) => {
    expect(detectAiAssistant({ search, referrer })).toBe(expected)
  })

  it.each([
    ['', ''],
    ['?utm_source=google', 'https://www.google.com/'],
    ['', 'https://www.bing.com/search?q=formy'],
    ['', 'https://notperplexity.ai/'],
    ['', 'https://chatgpt.com.evil.example/'],
    ['', 'https://docs.google.com/'],
    ['', 'not a url'],
    ['?ref=chatgpt', ''],
  ])('ignores search %s referrer %s', (search, referrer) => {
    expect(detectAiAssistant({ search, referrer })).toBeNull()
  })

  it('names the assistant only when it is known', () => {
    expect(assistantName('chatgpt')).toBe('ChatGPT')
    expect(assistantName('assistant')).toBeNull()
    expect(normalizeAssistantKey('gemini')).toBe('gemini')
    expect(normalizeAssistantKey('assistant')).toBe('assistant')
    expect(normalizeAssistantKey('<script>')).toBeNull()
    expect(normalizeAssistantKey(null)).toBeNull()
  })
})

describe('AI-referral pages', () => {
  it.each(['/', '/pricing', '/pricing/', '/features/digital-signature', '/solutions/real-estate-forms',
    '/templates/rental-agreement-form-template', '/tools/price-quote-generator', '/templates'])('shows on %s', (path) => {
    expect(isAiReferralPath(path)).toBe(true)
  })

  it.each(['/register', '/login', '/blog/rental-agreement-guide', '/home', '/forms/abc', '/featuresx', '/compare/jotform'])('stays off %s', (path) => {
    expect(isAiReferralPath(path)).toBe(false)
  })

  it('keeps a template page\'s template in the signup target', () => {
    expect(templateSlugFromPath('/templates/form-101')).toBe('form-101')
    expect(templateSlugFromPath('/templates')).toBeNull()
    expect(aiReferralSignupRoute('/templates/form-101')).toEqual({ name: 'register', query: { template: 'form-101', ref: 'ai_confirmation' } })
    expect(aiReferralSignupRoute('/pricing')).toEqual({ name: 'register', query: { ref: 'ai_confirmation' } })
  })

  it('uses a ref the signup allowlists keep, including through a template intention', () => {
    expect(normalizeSignupRef('ai_confirmation')).toBe('ai_confirmation')
    expect(normalizeTemplateRef('ai_confirmation')).toBe('ai_confirmation')
    expect(buildAuthIntention('/register?template=form-101&ref=ai_confirmation')).toBe('/register?template=form-101&ref=ai_confirmation')
  })
})

describe('AI-referral plan facts', () => {
  const free = { key: 'free', signedLimit: 5 }
  const lite = { key: 'lite', monthly: 35, yearly: 29 }
  const basic = { key: 'basic', monthly: 89, yearly: 74 }

  it('quotes the cheapest purchasable paid tier from the matrix', () => {
    expect(aiReferralPlanFacts({ free, paid: [basic, lite] })).toEqual({ freeSigned: 5, monthly: 35, yearly: 29 })
    expect(aiReferralPlanFacts({ free, paid: [lite, basic], isPurchasable: key => key !== 'lite' }))
      .toEqual({ freeSigned: 5, monthly: 89, yearly: 74 })
  })

  it('drops numbers it does not have rather than guessing', () => {
    expect(aiReferralPlanFacts({ free: { signedLimit: null }, paid: [{ key: 'lite', monthly: null }] }))
      .toEqual({ freeSigned: null, monthly: null, yearly: null })
    expect(aiReferralPlanFacts({ free, paid: [{ key: 'lite', monthly: 35, yearly: 35 }] }).yearly).toBeNull()
  })
})
