import { describe, expect, it, vi } from 'vitest'
import { createGa4Controller } from '../../lib/analytics/ga4-controller.js'
import { ga4ProductEvent, GA4_MEASUREMENT_ID } from '../../lib/analytics/ga4.js'
import { JOURNEY_CONTRACT, journeyPayload, journeyToolOnPath, publishBlockedReason, visibleJourneyTarget } from '../../lib/analytics/journey.js'

const base = { journey_version: JOURNEY_CONTRACT, tool_id: 'price_quote', placement: 'tool', output_format: 'print' }

describe('bounded, honest journey observations', () => {
  it('rebuilds payloads from public enums, never entered content or private identifiers', () => {
    expect(journeyPayload('tool_print_requested', {
      ...base, email: 'private', form_id: 123, quote: { total: 5000 }, url: 'data:text/html,private',
    })).toEqual(base)
    expect(journeyPayload('tool_download_requested', { ...base, tool_id: 'private-template' })).toBeNull()
    expect(journeyPayload('tool_print_requested', { ...base, output_format: 'private-filename.pdf' })).toBeNull()
    expect(journeyPayload('tool_print_requested', { ...base, journey_version: 'old' })).toBeNull()
    expect(journeyPayload('file_saved', base)).toBeNull()
    expect(journeyPayload('workflow_cta_clicked', { ...base, workflow_id: 'private' })).toBeNull()
    expect(journeyPayload('tool_action_failed', { ...base, blocked_reason: 'raw browser exception' })).toBeNull()
  })

  it('accepts the quote generator post-print bridge CTA as an existing placement', () => {
    const cta = { journey_version: JOURNEY_CONTRACT, tool_id: 'price_quote', workflow_id: 'prepare_quote', placement: 'post_export' }
    expect(journeyPayload('workflow_cta_viewed', cta)).toEqual(cta)
    expect(journeyPayload('workflow_cta_clicked', { ...cta, quote_total: 1200 })).toEqual(cta)
  })

  it('keeps selection coarse without treating a normalized slug as proof of a public template', () => {
    expect(ga4ProductEvent('template.selected', {
      template_contract: 'public-template-selection-v1',
      source_family: 'template_detail_visibility_unknown', template_slug: 'private-customer-agreement',
    })).toEqual({
      name: 'template_selected', journey_version: JOURNEY_CONTRACT, source_family: 'template_detail_visibility_unknown',
    })
    expect(ga4ProductEvent('template.selected', { source_family: 'template_library', template_slug: 'looks-valid' })).toBeNull()
  })

  it('reuses the original signature action names without collecting two download/click observations', () => {
    expect(ga4ProductEvent('signature_maker_export_requested', { contract: 'signature-maker-handoff-v1' })).toEqual({
      name: 'tool_download_requested', journey_version: JOURNEY_CONTRACT,
      tool_id: 'signature_maker', placement: 'tool', output_format: 'png',
    })
    expect(ga4ProductEvent('signature_maker_business_handoff_selected', {
      contract: 'signature-maker-handoff-v1', placement: 'post_export', signature: 'private',
    })).toEqual({
      name: 'workflow_cta_clicked', journey_version: JOURNEY_CONTRACT,
      tool_id: 'signature_maker', placement: 'post_export', workflow_id: 'work_confirmation',
    })
  })

  it('recognizes bounded structured publish warnings, not translated text', () => {
    expect(publishBlockedReason({ email_verification_warning: { type: 'email_verification_required', code: 'publish_forms' } })).toBe('email_verification')
    expect(publishBlockedReason({ plan_limit_warning: { code: 'active_forms_soft' } })).toBe('active_form_limit')
    expect(publishBlockedReason({ message: 'email verification required' })).toBe('other')
    expect(ga4ProductEvent('form_publish_blocked', { blocked_reason: 'email_verification', form_id: 999 })).toEqual({
      name: 'form_publish_blocked', blocked_reason: 'email_verification', journey_version: JOURNEY_CONTRACT,
    })
  })

  it('restricts observed utility context to the actual selected public surfaces', () => {
    expect(journeyToolOnPath('price_quote', '/tools/price-quote-generator')).toBe(true)
    expect(journeyToolOnPath('signature_maker', '/tools/signature-maker')).toBe(true)
    // Merged into the tool page on 2026-11-05; the old URL answers 301.
    expect(journeyToolOnPath('signature_maker', '/blog/signature-maker-guide')).toBe(false)
    expect(journeyToolOnPath('rental_extension', '/blog/rental-agreement-guide')).toBe(true)
    expect(journeyToolOnPath('price_quote', '/forms/private/edit')).toBe(false)
    expect(journeyToolOnPath('private', '/tools/price-quote-generator')).toBe(false)
  })

  it('admits consented anonymous utility use without weakening authenticated outcome or epoch gates', () => {
    const context = { allowed: false, actorId: null as string | null, epoch: 1 }
    const push = vi.fn()
    const controller = createGa4Controller({
      env: 'production', hostname: 'formy.co.il', measurementId: GA4_MEASUREMENT_ID,
      getContext: () => context, push, setBoundary: vi.fn(),
    })
    controller.mount({ name: 'tools-price-quote-generator', path: '/tools/price-quote-generator' })
    expect(controller.capture('tool_print_requested', base)).toBe(false)
    context.allowed = true
    context.epoch++
    controller.refresh()
    expect(controller.capture('tool_print_requested', base)).toBe(true)
    expect(controller.capture('form_published', { fields_count: 5 })).toBe(false)
    expect(controller.capture('form_publish_blocked', {})).toBe(false)
    expect(push.mock.calls.map(([event]) => event.formy_analytics_event_name)).toEqual(['page_view', 'tool_print_requested'])
    expect(push.mock.calls[1][0]).toMatchObject({
      formy_analytics_epoch: 2, formy_analytics_tool_id: 'price_quote', formy_analytics_output_format: 'print',
    })
    controller.settle({ name: 'pricing', path: '/pricing' })
    expect(push.mock.calls[2][0].formy_analytics_tool_id).toBeUndefined()
    expect(push.mock.calls[2][0].formy_analytics_output_format).toBeUndefined()
    expect(controller.capture('tool_print_requested', base)).toBe(false)
    context.allowed = false
    context.epoch++
    controller.revokeConsent()
    expect(controller.capture('tool_print_requested', base)).toBe(false)
  })

  it('requires a visible foreground CTA, not hidden markup or a cookie-covered link', () => {
    const element = {
      isConnected: true, closest: () => null, contains: () => false,
      getBoundingClientRect: () => ({ width: 100, height: 40, left: 10, right: 110, top: 20, bottom: 60 }),
    }
    const document = {
      visibilityState: 'visible', elementFromPoint: () => element,
      defaultView: { innerWidth: 390, innerHeight: 844, getComputedStyle: () => ({ opacity: '1', visibility: 'visible', display: 'block' }) },
    }
    expect(visibleJourneyTarget(element, document)).toBe(true)
    expect(visibleJourneyTarget(element, { ...document, visibilityState: 'hidden' })).toBe(false)
    expect(visibleJourneyTarget(element, { ...document, elementFromPoint: () => null })).toBe(false)
    expect(visibleJourneyTarget({ ...element, isConnected: false }, document)).toBe(false)
    expect(visibleJourneyTarget({ ...element, closest: () => ({}) }, document)).toBe(false)
  })
})
