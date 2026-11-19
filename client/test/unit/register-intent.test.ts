import { describe, expect, it } from 'vitest'
import { aiAssistantFrom, AI_FIRST_TOUCH_MAX_AGE_DAYS, resolveRegisterIntent } from '~/lib/auth/register-intent'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import { parseAuthIntention } from '~/lib/auth/template-intent'

const NOW = new Date('2026-10-10T10:00:00Z')
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString()

describe('register intent', () => {
  it('names the template a visitor picked', () => {
    expect(resolveRegisterIntent({
      fullPath: '/register?redirect=/templates/health-declaration&template=health-declaration',
      now: NOW,
    })).toEqual({ kind: 'template', template: 'health-declaration' })
  })

  it('keeps the plan and billing cycle chosen on the pricing page', () => {
    expect(resolveRegisterIntent({ fullPath: '/register?plan=basic&yearly=true&ref=pricing_hero', now: NOW }))
      .toEqual({ kind: 'plan', plan: 'basic', yearly: true })
    expect(resolveRegisterIntent({ fullPath: '/register?plan=lite', now: NOW }))
      .toEqual({ kind: 'plan', plan: 'lite', yearly: false })
  })

  // The page must never promise a different destination than the redirect
  // delivers, and the redirect sends a new account with a plan to checkout
  // even when a template rode along.
  it('puts the plan first, exactly as the post-auth redirect does', () => {
    const fullPath = '/register?template=health-declaration&plan=pro&yearly=false'

    expect(resolveRegisterIntent({ fullPath, now: NOW })?.kind).toBe('plan')
    expect(resolvePostAuthDestination({ isNewUser: true, ...parseAuthIntention(fullPath) }))
      .toMatchObject({ name: 'redirect-checkout', query: { plan: 'pro' } })
  })

  it.each([
    '/register?template=../../etc',
    '/register?template=a&template=b',
    '/register?plan=enterprise',
    '/register?plan=free',
    '/register',
    '/pricing?plan=basic',
  ])('promises nothing for an intent the redirect would ignore: %s', (fullPath) => {
    expect(resolveRegisterIntent({ fullPath, now: NOW })).toBeNull()
  })

  it('leaves invitations and AppSumo redemptions to their own copy', () => {
    expect(resolveRegisterIntent({ fullPath: '/register?invite_token=x&email=a&template=t', now: NOW })).toBeNull()
    expect(resolveRegisterIntent({ fullPath: '/register?appsumo_license=x&plan=basic', now: NOW })).toBeNull()
  })

  it('recognises an assistant from the link it appended', () => {
    expect(resolveRegisterIntent({ fullPath: '/register?utm_source=chatgpt.com', now: NOW }))
      .toEqual({ kind: 'ai', assistant: 'ChatGPT' })
  })

  it('recognises an assistant from a recent first touch', () => {
    expect(resolveRegisterIntent({
      fullPath: '/register?ref=home_hero',
      attribution: { referrer: 'https://www.perplexity.ai/', captured_at: daysAgo(2) },
      now: NOW,
    })).toEqual({ kind: 'ai', assistant: 'Perplexity' })
  })

  it('does not credit an assistant for a first touch from long ago', () => {
    expect(resolveRegisterIntent({
      fullPath: '/register',
      attribution: { utm_source: 'chatgpt.com', captured_at: daysAgo(AI_FIRST_TOUCH_MAX_AGE_DAYS + 1) },
      now: NOW,
    })).toBeNull()
    expect(resolveRegisterIntent({
      fullPath: '/register',
      attribution: { utm_source: 'chatgpt.com' },
      now: NOW,
    })).toBeNull()
  })

  it('prefers what the visitor chose over where they came from', () => {
    expect(resolveRegisterIntent({
      fullPath: '/register?template=health-declaration',
      attribution: { utm_source: 'chatgpt.com', captured_at: daysAgo(1) },
      now: NOW,
    })?.kind).toBe('template')
  })

  it.each([
    ['chatgpt.com', 'ChatGPT'],
    ['https://chatgpt.com/', 'ChatGPT'],
    ['https://chat.openai.com/c/1', 'ChatGPT'],
    ['gemini.google.com', 'Gemini'],
    ['https://claude.ai/', 'Claude'],
    ['https://copilot.microsoft.com/', 'Copilot'],
    ['https://www.google.com/', null],
    ['notchatgpt.com', null],
    ['https://chatgpt.com.evil.example/', null],
    ['', null],
    [null, null],
  ])('maps %s to %s', (value, expected) => {
    expect(aiAssistantFrom(value)).toBe(expected)
  })
})
