import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { WHATSAPP_WELCOME_TEMPLATE, whatsappWelcomeMessage } from '~/lib/messaging/whatsapp-welcome'

describe('whatsappWelcomeMessage', () => {
  it('fills the Meta template with the name and topic the server chose', () => {
    const message = whatsappWelcomeMessage({
      first_name: 'נועה',
      topic: 'יוצרים טופס עם AI ומשנים אותו בשיחה',
      poster_url: 'https://formy.co.il/video/how-to/create-form-with-ai-portrait.42da57f3.jpg',
    })

    expect(message?.lines).toEqual([
      'שלום נועה, ברוכים הבאים ל-Formy 👋',
      'החשבון שלכם מוכן. צירפנו סרטון הדרכה קצר שמראה איך יוצרים טופס עם AI ומשנים אותו בשיחה.',
      'כשתרצו להמשיך, הכפתור למטה פותח את Formy בדיוק במקום הנכון.',
    ])
    expect(message?.footer).toBe('להפסקת ההודעות השיבו "הסר"')
    expect(message?.buttons).toEqual(['להמשיך ב-Formy', 'כל סרטוני ההדרכה'])
    expect(message?.posterUrl).toBe('https://formy.co.il/video/how-to/create-form-with-ai-portrait.42da57f3.jpg')
  })

  it('greets with the server fallback when no first name came back', () => {
    expect(whatsappWelcomeMessage({ first_name: '', topic: 'שולחים טופס לחתימה' })?.lines[0])
      .toBe('שלום לכם, ברוכים הבאים ל-Formy 👋')
  })

  it('shows nothing without a preview or a topic, so no video is promised', () => {
    expect(whatsappWelcomeMessage(null)).toBeNull()
    expect(whatsappWelcomeMessage({ first_name: 'נועה', topic: '  ' })).toBeNull()
  })

  it('accepts only https or same-site poster addresses', () => {
    const base = { first_name: 'נועה', topic: 'שולחים טופס לחתימה' }
    expect(whatsappWelcomeMessage({ ...base, poster_url: '/video/how-to/a.jpg' })?.posterUrl).toBe('/video/how-to/a.jpg')
    expect(whatsappWelcomeMessage({ ...base, poster_url: 'http://example.com/a.jpg' })?.posterUrl).toBeNull()
    expect(whatsappWelcomeMessage({ ...base, poster_url: 'javascript:alert(1)' })?.posterUrl).toBeNull()
    expect(whatsappWelcomeMessage({ ...base, poster_url: null })?.posterUrl).toBeNull()
  })

  it('matches the template documented for Meta, word for word', () => {
    const doc = readFileSync(resolve(__dirname, '../../../docs/configuration/direct-meta-whatsapp-onboarding.mdx'), 'utf8')
    const body = doc.match(/```text\n(שלום \{\{1\}\}, ברוכים[\s\S]*?)\n```/)?.[1]

    expect(body?.split('\n')).toEqual([
      WHATSAPP_WELCOME_TEMPLATE.greeting('{{1}}'),
      WHATSAPP_WELCOME_TEMPLATE.body('{{2}}'),
      WHATSAPP_WELCOME_TEMPLATE.closing,
    ])
    expect(doc).toContain(`| Footer | \`${WHATSAPP_WELCOME_TEMPLATE.footer}\` |`)
    for (const button of WHATSAPP_WELCOME_TEMPLATE.buttons) {
      expect(doc).toContain(`"${button}"`)
    }
  })
})
