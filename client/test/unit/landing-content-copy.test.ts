import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useLandingContent } from '../../composables/useLandingContent'

const content = useLandingContent()

describe('homepage Hebrew copy', () => {
  it('names the available calculators and distinguishes signature markers from validation', () => {
    const hubs = readFileSync(resolve(__dirname, '../../components/landing/LandingTopicHubs.vue'), 'utf8')
    expect(hubs).toContain('מחשבון נקודות זיכוי ומחשבון שעות עבודה')
    expect(hubs).not.toContain('מחשבוני מס וזכאות')
    expect(hubs).toContain("{ label: 'זיהוי סימני חתימה בקובץ', to: '/tools/signature-verification' }")
  })

  it('uses the correct spelling and gender for field validation', () => {
    expect(content.buildPhases.find(phase => phase.key === 'required')?.desc).toContain('הגבלת תווים')
    expect(content.buildPhases.find(phase => phase.key === 'logic')?.desc).toContain('בדיקות תקינות מותאמות')
  })

  it('uses the product glossary for plans', () => {
    const answer = content.faq.find(item => item.key === 'free')?.answer
    expect(answer).toContain('למסלול החינמי')
    expect(answer).not.toContain('התוכנית')
  })

  it('describes the current Free allowance without duplicating an obsolete paid-tier ladder', () => {
    const answer = content.faq.find(item => item.key === 'free')?.answer
    expect(answer).toContain('תגובות ללא חתימה ללא הגבלת כמות')
    expect(answer).toContain('בכפוף למגבלת השדות במסלול')
    expect(answer).toContain('חתימות עד למכסה החודשית')
    expect(answer).toContain('לייצא הגשות ל-PDF')
    expect(answer).toContain('המכסות, היכולות וזמינותן')
    expect(answer).toContain('עמוד המחירים')
    expect(answer).not.toMatch(/בייסיק מוסיף|פרו מוסיף|מוסיף דומיינים|אינטגרציות מתקדמות/)
  })

  it('distinguishes automation partners from native integrations', () => {
    const answer = content.faq.find(item => item.key === 'integrations')?.answer
    expect(answer).toContain('Notion')
    expect(answer).toContain('שותפי אוטומציה')
    // Slack, Discord and Telegram are `pro_integrations`: Basic and up.
    expect(answer).toContain('Slack (ממסלול בייסיק)')

    const hero = readFileSync(resolve(__dirname, '../../components/landing/LandingHero.vue'), 'utf8')
    expect(hero).not.toContain('מתחבר ישירות אל')
  })

  it('says who is behind Formy, with the facts /about gives', () => {
    const who = content.faq.find(item => item.key === 'who')
    expect(who?.answer).toContain('תומר גל ואדוה בר')
    expect(who?.answer).toContain('אפריל 2026')
    expect(who?.answer).toContain('CodePal, עוסק מורשה בישראל')
    expect(who?.link?.to).toBe('/about')
    const about = readFileSync(resolve(__dirname, '../../pages/about.vue'), 'utf8')
    expect(about).toContain("detail: 'תומר גל ואדוה בר, באפריל 2026.'")
    expect(about).toContain("detail: 'CodePal, עוסק מורשה בישראל.'")
  })

  it('answers where data is stored instead of deferring the question', () => {
    const answer = content.faq.find(item => item.key === 'security')?.answer
    expect(answer).toContain('Amazon Web Services, באזור us-east-1 בארצות הברית')
    expect(answer).toContain('TLS 1.2 ומעלה')
    const about = readFileSync(resolve(__dirname, '../../pages/about.vue'), 'utf8')
    expect(about).toContain('באזור us-east-1 בארצות הברית')
    expect(about).toContain('TLS 1.2 ומעלה')
  })

  it('describes the embed as an iframe that keeps the form design, not the host page design', () => {
    const answer = content.faq.find(item => item.key === 'embed')?.answer
    expect(answer).toContain('iframe')
    expect(answer).not.toContain('שומר על העיצוב והכותרות של האתר המארח')
  })

  it('links every FAQ link to a page path, and leaves out answers that say nothing', () => {
    expect(content.faq.find(item => item.key === 'mobile')).toBeUndefined()
    for (const item of content.faq.filter(entry => entry.link)) {
      expect(item.link.to, item.key).toMatch(/^\/[a-z]/)
      expect(item.link.label.length, item.key).toBeGreaterThan(3)
    }
  })
})
