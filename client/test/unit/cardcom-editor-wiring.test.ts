import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

const fieldOptions = read('components/open/forms/fields/components/FieldOptions.vue')
const blockRenderer = read('components/open/forms/BlockRenderer.vue')
const summary = read('components/open/forms/payments/CardcomPaymentSummary.vue')
const panel = read('components/open/forms/fields/components/CardcomPaymentOptions.vue')

describe('the Cardcom block in the editor', () => {
  it('gets its own settings panel, and the Stripe panel stays Stripe\'s', () => {
    expect(fieldOptions).toMatch(
      /<CardcomPaymentOptions\s+v-if="isProviderPayment"[\s\S]{0,120}<PaymentFieldOptions\s+v-else-if="field\.type === 'payment' && paymentsEnabled"/,
    )
    expect(fieldOptions).toMatch(/isProviderPayment\(\)\s*\{\s*return isProviderPaymentBlock\(this\.field\)/)
  })

  it('offers no required or disabled switch: a payment is owed whenever it is shown', () => {
    expect(fieldOptions).toMatch(/:can-be-required="!isComputed && !isProviderPayment"/)
    expect(fieldOptions).toMatch(/:can-be-disabled="!isComputed && !isProviderPayment"/)
  })

  it('never asks for or shows a credential in the block panel', () => {
    expect(panel).not.toMatch(/api_?name|api_?password|ApiName|ApiPassword/i)
  })
})

describe('the Cardcom block on the form', () => {
  it('renders a summary, never a card input', () => {
    expect(blockRenderer).toMatch(/if \(isProviderPaymentBlock\(field\)\) return null/)
    expect(blockRenderer).toMatch(
      /<CardcomPaymentSummary\s+v-else-if="block\.type === 'payment' && isProviderPaymentBlock\(block\)"/,
    )
    expect(blockRenderer).toMatch(/defineAsyncComponent\(\(\) => import\('\.\/payments\/CardcomPaymentSummary\.vue'\)\)/)
  })

  it('only informs: the amount is never sent from the browser', () => {
    expect(summary).not.toMatch(/fetch|paymentsApi|\$emit|emit\(/)
    expect(summary).toMatch(/resolvePaymentAmount\(/)
  })

  it('announces the amount with its label, isolated from the Hebrew around it', () => {
    expect(summary).toMatch(/role="status"\s+aria-live="polite"\s+aria-atomic="true"/)
    expect(summary).toMatch(/<bdi\s+v-if="view === 'amount'"\s+dir="ltr"/)
  })
})
