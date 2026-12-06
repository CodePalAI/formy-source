import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { AI_QUOTA, FAQ_ITEMS, FINAL_CTA, PAGE } from '../../data/seo/paper-form-to-digital.js'

const aiLanding = readFileSync(
  resolve(__dirname, '../../pages/features/ai-form-builder.vue'),
  'utf8',
)
const paperLanding = readFileSync(
  resolve(__dirname, '../../pages/features/paper-form-to-digital.vue'),
  'utf8',
)
// The paper-form page states its quotas and its copy from its data module.
const paperData = readFileSync(
  resolve(__dirname, '../../data/seo/paper-form-to-digital.js'),
  'utf8',
)
const guestCreate = readFileSync(
  resolve(__dirname, '../../pages/forms/create/guest.vue'),
  'utf8',
)
const createStart = readFileSync(
  resolve(
    __dirname,
    '../../components/pages/forms/create/CreateFormStartWorkspace.vue',
  ),
  'utf8',
)

describe('guest AI containment', () => {
  it('routes unauthenticated AI marketing CTAs to registration', () => {
    expect(aiLanding).not.toContain("name: 'forms-create-guest'")
    expect(paperLanding).not.toContain("name: 'forms-create-guest'")
    expect(aiLanding).toContain("name: 'register'")
    expect(paperLanding).toContain("name: 'register'")
  })

  it('distinguishes blocked guest AI from the metered Free account allowance', () => {
    const freeAllowance = FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month

    expect(aiLanding).not.toContain('יצירת טופס עם AI בחינם')
    expect(paperLanding).not.toContain('העלאת טופס נייר בחינם')
    expect(paperData).not.toContain('העלאת טופס נייר בחינם')
    expect(aiLanding).toContain('freeAiAllowance')
    expect(aiLanding).toContain(
      'FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month',
    )
    expect(aiLanding).toContain(
      'FALLBACK_PLAN_MATRIX.tiers.lite.limits.ai_generations_per_month',
    )
    expect(aiLanding).toContain('price: String(freePlanMonthlyPrice)')
    expect(aiLanding).toContain('priceCurrency: planCurrency')
    expect(freeAllowance).toBeGreaterThan(0)
    expect(aiLanding).not.toContain('יצירה עם AI זמינה מלייט')
    // The paper-form page reads every plan's allowance from the plan matrix,
    // states the Free one, and never offers a conversion without an account.
    expect(paperData).toContain("import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'")
    for (const tier of FALLBACK_PLAN_MATRIX.tier_order) {
      expect(AI_QUOTA[tier], tier).toBe(FALLBACK_PLAN_MATRIX.tiers[tier].limits.ai_generations_per_month)
    }
    expect(FINAL_CTA.text).toContain(`חשבון Free כולל ${freeAllowance} בקשות AI בחודש`)
    expect(PAGE.statement).toContain('אחרי פתיחת חשבון')
    expect(FAQ_ITEMS.find((item: { question: string }) => item.question === 'אפשר להמיר בלי להירשם?')?.answer)
      .toMatch(/^לא\. אין ב-Formy ממיר פתוח לגולשים/)
    expect(paperData).not.toContain('זמינות במסלול לייט ומעלה')
  })

  it('does not autoplay media on the AI landing page', () => {
    expect(aiLanding).not.toMatch(/\sautoplay(?:[\s=>])/)
    expect(aiLanding).not.toMatch(/\.play\(\)/)
  })

  it('keeps the sticky navigation and comparison usable at phone widths', () => {
    expect(aiLanding).toContain('overflow-x-auto overscroll-x-contain')
    expect(aiLanding).toContain('scroll-mt-32')
    expect(aiLanding).toContain('md:hidden')
    expect(aiLanding).toContain('md:block')
  })

  it('keeps the guest create surface incapable of opening the AI path', () => {
    expect(guestCreate).toContain('aiAvailable: false')
    expect(createStart).toContain(
      'Boolean(aiAvailable.value) && !props.isGuest',
    )
  })
})
