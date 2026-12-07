import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  formatPublicLimitMessage,
  handleEditorSavePlanLimit,
  handlePlanLimitWarning,
  handlePlanStripWarnings,
  openPlanLimitUpgrade,
} from '../../composables/usePlanLimitUpgrade'

const warning = vi.fn()
const openSubscriptionModal = vi.fn()
const useI18n = vi.fn(() => {
  throw new SyntaxError('26')
})

const t = vi.fn((key: string) => `translated:${key}`)

describe('usePlanLimitUpgrade', () => {
  beforeEach(() => {
    warning.mockReset()
    openSubscriptionModal.mockReset()
    useI18n.mockClear()
    t.mockClear()

    vi.stubGlobal('useI18n', useI18n)
    vi.stubGlobal('useNuxtApp', () => ({
      $i18n: { t },
    }))
    vi.stubGlobal('useAlert', () => ({ warning }))
    vi.stubGlobal('useAppModals', () => ({
      openSubscriptionModal: (props: unknown, options: unknown) => {
        expect(options).toEqual({ preserveSettings: true })
        return openSubscriptionModal(props)
      },
    }))
  })

  it('surfaces plan-limit warnings from async mutation callbacks without useI18n setup errors', () => {
    const handled = handlePlanLimitWarning({
      plan_limit_warning: {
        code: 'active_forms_soft',
        message: 'Saved as draft by the API',
      },
    })

    expect(handled).toBe(true)
    expect(useI18n).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(
      'translated:plan_limits.scenarios.active_forms_soft.description',
      10000,
      expect.objectContaining({
        title: 'translated:plan_limits.scenarios.active_forms_soft.title',
        actions: [
          expect.objectContaining({
            label: 'translated:plan_limits.toast_action',
          }),
        ],
      }),
    )

    const options = warning.mock.calls[0][2]
    options.actions[0].onClick()

    expect(openSubscriptionModal).toHaveBeenCalledWith({
      plan: 'lite',
      modal_title: 'translated:plan_limits.scenarios.active_forms_soft.title',
      modal_description: 'translated:plan_limits.scenarios.active_forms_soft.description',
      scenario: 'active_forms_soft',
      sourceSurface: 'plan_limit',
      gate: 'plan_limit',
    })
  })

  it('uses translated scenario copy when opening the upgrade modal directly', () => {
    openPlanLimitUpgrade({ code: 'custom_smtp' })

    expect(useI18n).not.toHaveBeenCalled()
    expect(openSubscriptionModal).toHaveBeenCalledWith({
      plan: 'pro',
      modal_title: 'translated:plan_limits.scenarios.custom_smtp.title',
      modal_description: 'translated:plan_limits.scenarios.custom_smtp.description',
      scenario: 'custom_smtp',
      sourceSurface: 'plan_limit',
      gate: 'plan_limit',
    })
  })

  it('offers Basic for team invitations instead of defaulting to Pro', () => {
    openPlanLimitUpgrade({ code: 'team_seats', feature: 'team_invites' })

    expect(openSubscriptionModal).toHaveBeenCalledWith({
      plan: 'basic',
      modal_title: 'translated:plan_limits.scenarios.team_seats.title',
      modal_description: 'translated:plan_limits.scenarios.team_seats.description',
      scenario: 'team_seats',
      sourceSurface: 'plan_limit',
      gate: 'plan_limit',
    })
  })

  it('carries a field-limit workspace into pricing instead of the active selection', () => {
    openPlanLimitUpgrade({
      code: 'fields_per_form', target_plan: 'lite', context: { workspace_id: 8 },
    })
    expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({
      workspaceId: 8, plan: 'lite', scenario: 'fields_per_form',
    }))
  })

  it('carries an explicit feature-gate workspace into pricing', () => {
    openPlanLimitUpgrade({ code: 'custom_code' }, { workspaceId: '8' })
    expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({
      workspaceId: '8', plan: 'pro', scenario: 'custom_code',
    }))
  })

  it.each([
    { code: 'custom_domain', plan: 'basic' },
    { code: 'bulk_send', plan: 'lite' },
    { code: 'repeatable_groups', plan: 'basic' },
  ])('offers $plan for $code when the server omits the target', ({ code, plan }) => {
    openPlanLimitUpgrade({ code })

    expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({
      plan,
      scenario: code,
      modal_title: `translated:plan_limits.scenarios.${code}.title`,
      modal_description: `translated:plan_limits.scenarios.${code}.description`,
    }))
  })

  it.each([
    ['repeatable_groups', 'repeatable_groups', 'basic'],
    ['phone_delivery', 'phone_delivery', 'lite'],
    ['pro_integrations', 'pro_integration', 'basic'],
    ['email_advanced_recipients', 'email_recipients', 'lite'],
    ['team_invites', 'team_seats', 'basic'],
  ])('resolves %s to its existing pricing scenario and minimum plan', (code, scenario, plan) => {
    openPlanLimitUpgrade({ code })
    expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({
      plan,
      scenario,
      modal_title: `translated:plan_limits.scenarios.${scenario}.title`,
    }))
  })

  it.each(['ai_generation', 'ai_prompt_chars', 'sso'])('does not invent a default paid upgrade for %s', (code) => {
    openPlanLimitUpgrade({ code })

    expect(openSubscriptionModal).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(
      `translated:plan_limits.scenarios.${code}.description`,
      10000,
      { title: `translated:plan_limits.scenarios.${code}.title` },
    )
  })

  it('does not attach an upgrade action to a plan-independent warning', () => {
    handlePlanLimitWarning({ plan_limit_warning: { code: 'ai_prompt_chars', target_plan: null } })

    expect(warning).toHaveBeenCalledWith(
      'translated:plan_limits.scenarios.ai_prompt_chars.description',
      10000,
      expect.objectContaining({ actions: [] }),
    )
    expect(openSubscriptionModal).not.toHaveBeenCalled()
  })

  it.each(['ai_generation', 'ai_prompt_chars', 'sso'])(
    'honors an explicit qualifying %s upgrade on a custom deployment',
    (code) => {
      openPlanLimitUpgrade({ code, target_plan: 'basic', message: 'Basic includes this configured capability.' })

      expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({
        plan: 'basic',
        scenario: code,
        modal_description: 'Basic includes this configured capability.',
      }))
      expect(warning).not.toHaveBeenCalled()
    },
  )

  it('preserves the server explanation of a deployment-specific ceiling with no upgrade', () => {
    openPlanLimitUpgrade({
      code: 'ai_prompt_chars',
      target_plan: null,
      message: 'Shorten the prompt to 10000 characters.',
    })

    expect(warning).toHaveBeenCalledWith(
      'Shorten the prompt to 10000 characters.',
      10000,
      expect.objectContaining({ title: 'translated:plan_limits.scenarios.ai_prompt_chars.title' }),
    )
    expect(openSubscriptionModal).not.toHaveBeenCalled()
  })

  it.each(['file_upload_size', 'custom_domain', 'repeatable_groups'])(
    'respects an explicit null upgrade target for %s',
    (code) => {
      openPlanLimitUpgrade({ code, target_plan: null, message: 'No plan can satisfy this request.' })

      expect(openSubscriptionModal).not.toHaveBeenCalled()
      expect(warning).toHaveBeenCalledWith(
        'No plan can satisfy this request.',
        10000,
        { title: 'translated:plan_limits.unavailable.title' },
      )
    },
  )

  it('does not offer an upgrade for a deployment-disabled feature', () => {
    openPlanLimitUpgrade({
      code: 'repeatable_groups',
      target_plan: 'basic',
      context: { reason: 'feature_unavailable' },
    })

    expect(openSubscriptionModal).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(
      'translated:plan_limits.unavailable.description',
      10000,
      { title: 'translated:plan_limits.unavailable.title' },
    )
  })

  it('does not add a checkout action to a warning with no satisfying plan', () => {
    handlePlanLimitWarning({
      plan_limit_warning: { code: 'file_upload_size', target_plan: null, message: 'Reduce the file size.' },
    })

    expect(warning).toHaveBeenCalledWith(
      'Reduce the file size.',
      10000,
      expect.objectContaining({ actions: [] }),
    )
    expect(openSubscriptionModal).not.toHaveBeenCalled()
  })

  it.each(['lite', 'basic', 'pro', 'enterprise'])('preserves the server-recommended %s plan for AI quota exhaustion', (plan) => {
    openPlanLimitUpgrade({ code: 'ai_generations', target_plan: plan })

    expect(openSubscriptionModal).toHaveBeenCalledWith(
      expect.objectContaining({ plan, scenario: 'ai_generations' }),
    )
    expect(warning).not.toHaveBeenCalled()
  })

  it('tells a member the organisation\'s pooled AI requests ran out, with no plan to buy', () => {
    openPlanLimitUpgrade({
      code: 'enterprise_ai_quota',
      feature: 'ai_units',
      current: 5000,
      limit: 5000,
      target_plan: null,
      message: 'The organisation used all 5,000 requests.',
      context: { scope: 'contract', reason: 'exhausted' },
    })

    expect(openSubscriptionModal).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(
      'The organisation used all 5,000 requests.',
      10000,
      { title: 'translated:plan_limits.scenarios.enterprise_ai_quota.title' },
    )
  })

  it('names a pause Formy made, and never offers checkout even with a plan named', () => {
    openPlanLimitUpgrade({
      code: 'enterprise_ai_quota',
      target_plan: 'enterprise',
      context: { scope: 'contract', reason: 'paused' },
    })

    expect(openSubscriptionModal).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledWith(
      'translated:plan_limits.scenarios.enterprise_ai_quota.description',
      10000,
      { title: 'translated:plan_limits.scenarios.enterprise_ai_quota.paused_title' },
    )
  })

  it('explains the active-form quota with current usage and ignores generic server copy', () => {
    openPlanLimitUpgrade({
      code: 'active_forms',
      current: 3,
      limit: 3,
      message: 'Generic API upgrade message',
    })

    expect(t).toHaveBeenCalledWith(
      'plan_limits.scenarios.active_forms.quota_title',
      { current: 3, limit: 3 },
    )
    expect(t).toHaveBeenCalledWith(
      'plan_limits.scenarios.active_forms.quota_description',
      { current: 3, limit: 3 },
    )
    expect(openSubscriptionModal).toHaveBeenCalledWith({
      plan: 'lite',
      modal_title: 'translated:plan_limits.scenarios.active_forms.quota_title',
      modal_description: 'translated:plan_limits.scenarios.active_forms.quota_description',
      scenario: 'active_forms',
      sourceSurface: 'plan_limit',
      gate: 'plan_limit',
      limit_current: 3,
      limit_max: 3,
    })
  })

  it('does not invent quota usage when the backend omits current or limit', () => {
    openPlanLimitUpgrade({
      code: 'active_forms',
      current: null,
      limit: 3,
      message: 'Server limit explanation',
    })

    expect(openSubscriptionModal).toHaveBeenCalledWith({
      plan: 'lite',
      modal_title: 'translated:plan_limits.scenarios.active_forms.title',
      modal_description: 'translated:plan_limits.scenarios.active_forms.description',
      scenario: 'active_forms',
      sourceSurface: 'plan_limit',
      gate: 'plan_limit',
    })
  })

  // Three first-session authors in two weeks had the AI build 33-37 questions,
  // saw "upgrade for unlimited fields" on a form that never saved, and left.
  it('tells an editor save refused by the field cap the count and the free way out', () => {
    const refusal = { data: { type: 'plan_limit', code: 'fields_per_form', limit: 30, current: 33, target_plan: 'lite' } }
    t.mockImplementation((key: string, params?: Record<string, unknown>) => `translated:${key}${params ? JSON.stringify(params) : ''}`)

    expect(handleEditorSavePlanLimit(refusal)).toBe(true)
    expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({
      plan: 'lite',
      scenario: 'fields_per_form',
      modal_title: 'translated:plan_limits.scenarios.fields_per_form.over_title{"current":33,"limit":30}',
      modal_description: 'translated:plan_limits.scenarios.fields_per_form.over_description{"limit":30}',
    }))
    t.mockImplementation((key: string) => `translated:${key}`)
  })

  it('keeps the scenario copy for other editor refusals, and ignores what is not a plan limit', () => {
    expect(handleEditorSavePlanLimit({ data: { type: 'plan_limit', code: 'custom_smtp' } })).toBe(true)
    expect(openSubscriptionModal).toHaveBeenLastCalledWith(expect.objectContaining({
      modal_title: 'translated:plan_limits.scenarios.custom_smtp.title',
    }))

    expect(handleEditorSavePlanLimit({ data: { type: 'plan_limit', code: 'fields_per_form', target_plan: 'lite' } })).toBe(true)
    expect(openSubscriptionModal).toHaveBeenLastCalledWith(expect.objectContaining({
      modal_title: 'translated:plan_limits.scenarios.fields_per_form.title',
    }))

    openSubscriptionModal.mockClear()
    expect(handleEditorSavePlanLimit(new Error('network'))).toBe(false)
    expect(openSubscriptionModal).not.toHaveBeenCalled()
  })

  it('formats the public limit message outside component setup', () => {
    expect(formatPublicLimitMessage()).toBe('translated:plan_limits.public_form_unavailable')
    expect(useI18n).not.toHaveBeenCalled()
  })

  it('tells a refused signer that signing is unavailable, and nothing about the plan', () => {
    expect(formatPublicLimitMessage({ type: 'plan_limit', code: 'signed_submissions' }))
      .toBe('translated:plan_limits.public_signing_unavailable')
  })

  it('tells a respondent whose files the owner\'s storage cannot hold that the form was not sent, and nothing about the plan', () => {
    expect(formatPublicLimitMessage({ type: 'plan_limit', code: 'workspace_storage' }))
      .toBe('translated:plan_limits.public_storage_unavailable')
    expect(formatPublicLimitMessage({ type: 'plan_limit', code: 'active_forms' }))
      .toBe('translated:plan_limits.public_form_unavailable')
  })

  it('carries an email\'s attribution and close handler into the plan dialog', () => {
    const onClose = vi.fn()
    openPlanLimitUpgrade({ type: 'plan_limit', code: 'signed_submissions', target_plan: 'basic' }, {
      workspaceId: 4, sourceSurface: 'email', gate: 'quota_warning_email', onClose,
    })

    expect(openSubscriptionModal).toHaveBeenLastCalledWith(expect.objectContaining({
      plan: 'basic', workspaceId: 4, sourceSurface: 'email', gate: 'quota_warning_email', onClose,
    }))
  })

  it('marks an account\'s own limit, so anyone who hit it may buy, but not a workspace\'s', () => {
    openPlanLimitUpgrade({ type: 'plan_limit', code: 'ai_attachments_per_request', target_plan: 'lite' }, { workspaceId: 4 })
    expect(openSubscriptionModal).toHaveBeenLastCalledWith(expect.objectContaining({ accountLimit: true }))

    openPlanLimitUpgrade({ type: 'plan_limit', code: 'workspace_storage', target_plan: 'pro' }, { workspaceId: 4 })
    expect(openSubscriptionModal.mock.lastCall[0]).not.toHaveProperty('accountLimit')
  })
})
/**
 * The server has always reported which paid values a save removed, in
 * `plan_strip_warnings`. Nothing read it, so a workspace whose plan lapsed lost
 * its custom CSS, hidden fields and select-option pictures on the next autosave
 * and was told nowhere — not on the autosave, and not on a later manual save
 * either, because by then there was nothing left to strip.
 */
describe('handlePlanStripWarnings', () => {
  const interpolatingT = (key: string, named?: Record<string, unknown>) =>
    named ? `translated:${key}:${JSON.stringify(named)}` : `translated:${key}`

  beforeEach(() => {
    warning.mockReset()
    openSubscriptionModal.mockReset()
    t.mockReset()
    t.mockImplementation(interpolatingT as never)

    vi.stubGlobal('useNuxtApp', () => ({ $i18n: { t } }))
    vi.stubGlobal('useAlert', () => ({ warning }))
    vi.stubGlobal('useAppModals', () => ({
      openSubscriptionModal: (props: unknown, options: unknown) => {
        expect(options).toEqual({ preserveSettings: true })
        return openSubscriptionModal(props)
      },
    }))
  })

  it('says nothing when the save stripped nothing', () => {
    expect(handlePlanStripWarnings({ form: { id: 1 } })).toBe(false)
    expect(warning).not.toHaveBeenCalled()
  })

  it('names every removed capability in a single alert', () => {
    const handled = handlePlanStripWarnings({
      form: { id: 101 },
      plan_strip_warnings: [
        { type: 'plan_limit', code: 'custom_css', feature: 'custom_css' },
        { type: 'plan_limit', code: 'file_upload', feature: 'file_upload' },
      ],
    })

    expect(handled).toBe(true)
    expect(warning).toHaveBeenCalledTimes(1)

    const [description, duration, options] = warning.mock.calls[0]
    // Both names in one sentence, rather than one toast stacked per feature.
    expect(description).toContain('plan_limits.strip_features.custom_css')
    expect(description).toContain('plan_limits.strip_features.file_upload')
    expect(options.title).toContain('"count":2')
    // Longer than the soft-coerce nudge: this is the only report of a deletion.
    expect(duration).toBeGreaterThan(10000)
  })

  it('does not repeat itself while the editor autosaves', () => {
    const response = {
      form: { id: 202 },
      plan_strip_warnings: [{ type: 'plan_limit', code: 'custom_css', feature: 'custom_css' }],
    }

    // The editor never reconciles its working copy from the response, so it
    // keeps sending the value it still holds and the server keeps stripping it
    // — once every two seconds while the author types.
    expect(handlePlanStripWarnings(response)).toBe(true)
    expect(handlePlanStripWarnings(response)).toBe(false)
    expect(handlePlanStripWarnings(response)).toBe(false)
    expect(warning).toHaveBeenCalledTimes(1)
  })

  it('reports again for a different form, because different work was lost', () => {
    const stripped = [{ type: 'plan_limit', code: 'secret_input', feature: 'secret_input' }]

    handlePlanStripWarnings({ form: { id: 303 }, plan_strip_warnings: stripped })
    handlePlanStripWarnings({ form: { id: 404 }, plan_strip_warnings: stripped })

    expect(warning).toHaveBeenCalledTimes(2)
  })

  it('still names a code that has no label yet, using the server sentence', () => {
    t.mockImplementation(((key: string, named?: Record<string, unknown>) =>
      key === 'plan_limits.strip_features.something_new'
        ? key
        : interpolatingT(key, named)) as never)

    handlePlanStripWarnings({
      form: { id: 505 },
      plan_strip_warnings: [
        { type: 'plan_limit', code: 'something_new', feature: 'x', message: 'Server sentence' },
      ],
    })

    expect(warning.mock.calls[0][0]).toContain('Server sentence')
  })

  it('offers the upgrade for what was actually taken away', () => {
    handlePlanStripWarnings({
      form: { id: 606 },
      plan_strip_warnings: [
        { type: 'plan_limit', code: 'seo_meta', feature: 'seo_meta', target_plan: 'lite' },
      ],
    })

    warning.mock.calls[0][2].actions[0].onClick()

    expect(openSubscriptionModal).toHaveBeenCalledWith(
      expect.objectContaining({ scenario: 'seo_meta', plan: 'lite' }),
    )
  })

  it('reads the duplicate response, which answers with new_form', () => {
    handlePlanStripWarnings({
      new_form: { id: 707 },
      plan_strip_warnings: [{ type: 'plan_limit', code: 'custom_code', feature: 'custom_code' }],
    })

    expect(warning).toHaveBeenCalledTimes(1)
  })

  /**
   * Moving a form into a workspace on a smaller plan strips it too, and that
   * response carries no form at all. There is no autosave loop behind a move,
   * so every one of them is worth reporting.
   */
  it('reports every move, which has no form to remember it by', () => {
    const moved = {
      message: 'moved',
      plan_strip_warnings: [{ type: 'plan_limit', code: 'custom_css', feature: 'custom_css' }],
    }

    expect(handlePlanStripWarnings(moved)).toBe(true)
    expect(handlePlanStripWarnings(moved)).toBe(true)
    expect(warning).toHaveBeenCalledTimes(2)
  })

  /**
   * Warnings arrive in the order the coercion tables declare them, which runs
   * cheapest-first. Opening on the first one sells a plan that does not bring
   * back the dearest thing the same save deleted.
   */
  it('offers the plan that restores the dearest thing it took', () => {
    handlePlanStripWarnings({
      form: { id: 808 },
      plan_strip_warnings: [
        { type: 'plan_limit', code: 'remove_branding', feature: 'remove_branding', target_plan: 'lite' },
        { type: 'plan_limit', code: 'custom_code', feature: 'custom_code', target_plan: 'pro' },
      ],
    })

    warning.mock.calls[0][2].actions[0].onClick()

    expect(openSubscriptionModal).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'pro', scenario: 'custom_code' }),
    )
  })

  it('does not promise an upgrade can restore an unavailable capability', () => {
    handlePlanStripWarnings({
      form: { id: 1001 },
      plan_strip_warnings: [
        { code: 'custom_code', target_plan: null },
      ],
    })

    const [description, , options] = warning.mock.calls[0]
    expect(description).toContain('strip_warnings_banner.unavailable_description')
    expect(options.actions).toEqual([])
  })

  it('only recommends upgrades for the restorable capabilities in a mixed warning', () => {
    handlePlanStripWarnings({
      form: { id: 1002 },
      plan_strip_warnings: [
        { code: 'sso', target_plan: null },
        { code: 'remove_branding', target_plan: 'lite' },
      ],
    })

    const [description, , options] = warning.mock.calls[0]
    expect(description).toContain('strip_warnings_banner.unavailable_description')
    options.actions[0].onClick()
    expect(openSubscriptionModal).toHaveBeenCalledWith(expect.objectContaining({ plan: 'lite' }))
  })

  it('carries the deletion wording into the modal instead of a one-feature advert', () => {
    handlePlanStripWarnings({
      form: { id: 909 },
      plan_strip_warnings: [
        { type: 'plan_limit', code: 'custom_css', feature: 'custom_css', target_plan: 'pro' },
      ],
    })

    const [description, , options] = warning.mock.calls[0]
    options.actions[0].onClick()

    expect(openSubscriptionModal).toHaveBeenCalledWith(
      expect.objectContaining({
        modal_title: options.title,
        modal_description: description,
      }),
    )
    // The scenario upsell copy is what this surface was twice removed for.
    expect(openSubscriptionModal.mock.calls[0][0].modal_title)
      .not.toContain('scenarios.custom_css.title')
  })
})
