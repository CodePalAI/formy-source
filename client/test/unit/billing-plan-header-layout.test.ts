import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const billingSource = readFileSync(
  resolve(__dirname, '../../components/users/settings/Billing.vue'),
  'utf8',
)

describe('Billing current plan header', () => {
  it('lets the status badge wrap instead of squeezing the plan name', () => {
    // With flex-1 (zero basis) the plan block never claimed its content width,
    // so on a 390px phone the badge stayed on the line and "ללא הגבלה" broke
    // mid-word. flex-auto makes the wrap row move the badge down instead.
    const header = billingSource.slice(billingSource.indexOf('aria-labelledby="billing-current-plan"'))
    const planBlock = header.match(/<div class="flex min-w-0 [^"]*items-center gap-3">/)?.[0]

    expect(planBlock).toBeDefined()
    expect(planBlock).toContain('flex-auto')
    expect(planBlock).not.toMatch(/\bflex-1\b/)
  })
})
