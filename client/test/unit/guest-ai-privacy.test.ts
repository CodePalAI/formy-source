import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { GUEST_CONVERTER, GUEST_LIMITS } from '../../data/seo/paper-form-to-digital.js'

/**
 * The no-signup converter sends a visitor's file to OpenAI. The policy must
 * say so, in the section the widget's consent line links to
 * (`/privacy-policy#guest-ai`), before the converter collects a file. Until
 * that section is on main this fails, and the go-live cannot ship ahead of
 * the policy.
 */
const policy = readFileSync(new URL('../../pages/privacy-policy.vue', import.meta.url), 'utf8')
const repo = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
const flat = (text: string) => text.replace(/\s+/g, ' ')
const guestSection = () => {
  const match = policy.match(/<h3 id="guest-ai"[\s\S]*?<\/ul>/)
  if (!match) throw new Error('Missing the #guest-ai subsection of the privacy policy')
  return flat(match[0])
}

describe('guest converter privacy disclosure', () => {
  it('links the consent line to a #guest-ai section inside the AI section', () => {
    expect(GUEST_CONVERTER.privacyLink.to).toBe('/privacy-policy#guest-ai')
    const ai = policy.match(/<section id="ai"[\s\S]*?<\/section>/)
    expect(ai?.[0]).toContain('<h3 id="guest-ai"')
  })

  it('states the limits the converter enforces', () => {
    const text = guestSection()
    expect(text).toContain(`${GUEST_LIMITS.fileMb}MB`)
    expect(text).toContain(`${GUEST_LIMITS.pages} עמודים`)
    expect(text).toContain(`${GUEST_LIMITS.previewMinutes} דקות`)
    expect(text).toContain(`${GUEST_LIMITS.claimMinutes} דקות`)
    expect(text).toContain('OpenAI')
  })

  it('states the retention production applies to the conversion record and its cost records', () => {
    const usageDefault = repo('api/config/ai_usage.php').match(/env\('AI_USAGE_RETENTION_DAYS', (\d+)\)/)?.[1]
    const recordDefault = repo('api/config/formy.php')
      .match(/env\('FORMY_GUEST_AI_RECORD_RETENTION_DAYS', env\('AI_USAGE_RETENTION_DAYS', (\d+)\)\)/)?.[1]
    const terraform = repo('infra/terraform/service_common.tf')
    const deployed = (name: string) => terraform.match(new RegExp(`name = "${name}", value = "(\\d+)"`))?.[1]
    const usageDays = deployed('AI_USAGE_RETENTION_DAYS') ?? usageDefault
    const recordDays = deployed('FORMY_GUEST_AI_RECORD_RETENTION_DAYS') ?? deployed('AI_USAGE_RETENTION_DAYS') ?? recordDefault
    expect(usageDays).toMatch(/^\d+$/)
    expect(recordDays).toBe(usageDays)

    // Every period the subsection gives in days is the one the code keeps.
    const stated = [...guestSection().matchAll(/(\d+) ימים/g)].map(match => match[1])
    expect(stated.length).toBeGreaterThan(0)
    expect(new Set(stated)).toEqual(new Set([usageDays]))
  })
})
