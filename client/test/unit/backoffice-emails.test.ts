import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  emailNeedsAttention,
  emailRate,
  emailRateTone,
  emailStatusColor,
  emailStatusIcon,
  emailTemplateLabel,
} from '../../lib/backoffice/emails.js'

describe('emailRate', () => {
  it('renders a percentage from the API\'s 0-100 scale', () => {
    expect(emailRate(98.5, 'en')).toBe('98.5%')
    expect(emailRate(0, 'en')).toBe('0%')
  })

  // "No mail was sent" and "all the mail failed" must not look identical.
  it('keeps "no denominator" distinct from a real zero', () => {
    expect(emailRate(null, 'en')).toBe('—')
    expect(emailRate(undefined, 'en')).toBe('—')
    expect(emailRate(0, 'en')).not.toBe('—')
  })
})

describe('emailRateTone', () => {
  it('reads delivery the right way round, where higher is better', () => {
    expect(emailRateTone('delivered', 99)).toBe('success')
    expect(emailRateTone('delivered', 92)).toBe('warning')
    expect(emailRateTone('delivered', 80)).toBe('error')
  })

  it('holds complaints to a far tighter bar than bounces', () => {
    // 1% of recipients reporting spam is an SES suspension risk; 1% bouncing
    // is unremarkable. The same number has to tone differently per metric.
    expect(emailRateTone('bounced', 1)).toBe('success')
    expect(emailRateTone('complained', 1)).toBe('error')
  })

  it('is neutral when there is no rate or no threshold for the metric', () => {
    expect(emailRateTone('bounced', null)).toBe('neutral')
    expect(emailRateTone('opened', 12)).toBe('neutral')
  })
})

describe('emailStatusColor', () => {
  it('tints only the states an operator must act on', () => {
    expect(emailStatusColor('bounced')).toBe('error')
    expect(emailStatusColor('complained')).toBe('error')
    expect(emailStatusColor('delivered')).toBe('success')
  })

  // Declining to email someone who unsubscribed is the system working.
  it('leaves a correct suppression neutral rather than warning about it', () => {
    expect(emailStatusColor('suppressed')).toBe('neutral')
  })

  it('falls back to neutral for a status the server added first', () => {
    expect(emailStatusColor('some_future_status')).toBe('neutral')
    expect(emailStatusIcon('some_future_status')).toBe('i-heroicons-envelope')
  })
})

describe('emailTemplateLabel', () => {
  it('drops the namespace already shown by the category badge', () => {
    expect(emailTemplateLabel('lifecycle.activation-1h')).toBe('activation 1h')
    expect(emailTemplateLabel('transactional.password_reset')).toBe('password reset')
  })

  it('keeps an un-namespaced key whole instead of blanking it', () => {
    expect(emailTemplateLabel('welcome')).toBe('welcome')
  })

  it('is a dash when there is no key', () => {
    expect(emailTemplateLabel(null)).toBe('—')
    expect(emailTemplateLabel('')).toBe('—')
  })
})

/**
 * The row highlighting and the server's `attention` filter have to name the
 * same set. If they drifted, selecting the filter would return rows the page
 * does not highlight, and an operator would conclude the filter was broken.
 */
describe('attention set', () => {
  const controller = readFileSync(
    resolve(__dirname, '../../../api/app/Http/Controllers/Admin/Backoffice/EmailMessageController.php'),
    'utf8',
  )

  it('matches the statuses the API treats as needing attention', () => {
    const block = controller.slice(controller.indexOf("if ($status === 'attention')"))
    const serverStatuses = [...block.slice(0, block.indexOf(']')).matchAll(/STATUS_([A-Z_]+)/g)]
      .map((match) => match[1].toLowerCase())

    expect(serverStatuses).toEqual(['bounced', 'complained', 'failed'])

    for (const status of serverStatuses) {
      expect(emailNeedsAttention(status)).toBe(true)
    }

    expect(emailNeedsAttention('delivered')).toBe(false)
    expect(emailNeedsAttention('suppressed')).toBe(false)
  })
})
