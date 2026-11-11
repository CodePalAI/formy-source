import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { useLandingContent } from '../../composables/useLandingContent'

const content = useLandingContent()

describe('homepage Hebrew copy', () => {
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
    expect(answer).toContain('Slack (ממסלול Basic)')

    const hero = readFileSync(resolve(__dirname, '../../components/landing/LandingHero.vue'), 'utf8')
    expect(hero).not.toContain('מתחבר ישירות אל')
  })
})
