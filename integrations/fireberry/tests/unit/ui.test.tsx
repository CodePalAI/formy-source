import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { describe, expect, it, vi } from 'vitest'
import { toSnapshot } from '../../src/core/card'
import type { Entitlement, Identity, RequestItem, ReturnSummary, Template } from '../../src/core/types'
import { ComposeStation } from '../../src/features/Compose'
import { SendDock } from '../../src/features/SendDock'
import { Trip, type ReturnUi } from '../../src/features/Trip'

async function expectAccessible(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } })
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([])
}

const template: Template = {
  id: 7, object_type: 1, starter_key: 'details_consent', enabled: true, position: 0, title: 'השלמת פרטים והסכמה',
  form: {
    id: 1, slug: 'x', visibility: 'public', submit_button_text: 'שליחה וחתימה', color: '#3B82F6',
    fields: [
      { id: 'fb-intro', type: 'nf-text', name: 'פתיח', required: false, hidden: false, placeholder: null, width: 'full', multi_lines: false, blocks: [{ kind: 'heading', text: 'השלמת פרטים' }] },
      { id: 'fb-full-name', type: 'text', name: 'שם מלא', required: true, hidden: false, placeholder: null, width: 'full', multi_lines: false },
      { id: 'fb-mobile', type: 'phone_number', name: 'טלפון נייד', required: false, hidden: false, placeholder: null, width: '1/2', multi_lines: false },
      { id: 'fb-email', type: 'email', name: 'אימייל', required: false, hidden: false, placeholder: 'name@example.com', width: 'full', multi_lines: false },
      { id: 'fb-signature', type: 'signature', name: 'חתימה', required: true, hidden: false, placeholder: null, width: 'full', multi_lines: false },
    ],
  },
  mapping: {
    version: 1,
    entries: [
      { field: 'fb-full-name', target: 'self', fb_field: 'accountname', fb_type: 'text', fb_label: 'שם לקוח', when_known: 'confirm', write_back: 'fill_empty', role: 'full_name' },
      { field: 'fb-mobile', target: 'self', fb_field: 'telephone1', fb_type: 'telephone', fb_label: 'טלפון ראשי', when_known: 'hide', write_back: 'fill_empty', role: 'phone' },
      { field: 'fb-email', target: 'self', fb_field: 'emailaddress1', fb_type: 'emailAddress', fb_label: 'דואר אלקטרוני', when_known: 'hide', write_back: 'fill_empty', role: 'email' },
    ],
  },
  mapping_health: 'ok', mapping_issues: [], recommend: { rule: 'missing_any' }, checked_at: null, last_used_at: null,
}

const snapshot = toSnapshot(1, '9b48a43f-1597-430e-a61d-f5a5921b376e', 'accountname', ['accountname', 'telephone1', 'emailaddress1'], {
  accountname: 'שמרית נרקיס (דוגמה)', telephone1: '0546518740', emailaddress1: null,
})

const identity: Identity = { id: 1, name: 'תומר גל', email: 'tomer@example.test', role: 'owner', status: 'active', can_manage: true, is_owner: true }
const entitlement: Entitlement = {
  state: 'pre_trial', reason: null, trial: null, sms_available: false, tests: { used: 0, cap: 5 },
  plan: { tier: 'free', name: 'Free', signed_used: 0, signed_limit: 150 },
  price: { plan: 'Basic', currency: 'ILS', monthly: 89, yearly_monthly: 74 },
}

describe('the compose station', () => {
  it('says what is missing and depicts the customer\'s phone with her details', async () => {
    const { container } = render(
      <ComposeStation template={template} reason="חסר פרט אחד בכרטיס" templates={[template]} onSelect={() => undefined}
        snapshot={snapshot} recipientName="שמרית נרקיס" senderName="תומר גל" canManage />,
    )
    expect(screen.getByText('חסר פרט אחד בכרטיס')).toBeTruthy()
    expect(screen.getByText('חסר בכרטיס: אימייל')).toBeTruthy()
    expect(screen.getByText(/כך הטופס ייראה בטלפון של שמרית נרקיס\./)).toBeTruthy()
    expect(screen.getByText(/פרט אחד שכבר בכרטיס לא יישאל שוב/)).toBeTruthy()
    await expectAccessible(container)
  })
})

describe('the send dock', () => {
  it('preselects WhatsApp for a mobile on the card and names the person and the channel', async () => {
    const { container } = render(
      <SendDock template={template} snapshot={snapshot} objectType={1} recordId={snapshot.recordId} entitlement={entitlement}
        boot={null} identity={identity} onSent={vi.fn()} onEntitlement={vi.fn()} />,
    )
    expect(screen.getByRole('button', { name: /שליחה לשמרית בוואטסאפ/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /וואטסאפ/ }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: /מייל/ }).getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText(/14 ימי ניסיון של Basic מתחילים בשליחה הראשונה ללקוח/)).toBeTruthy()
    await expectAccessible(container)
  })

  it('is a named region whose menu button points only at a menu that is there', async () => {
    const user = userEvent.setup()
    render(
      <SendDock template={template} snapshot={snapshot} objectType={1} recordId={snapshot.recordId} entitlement={entitlement}
        boot={null} identity={identity} onSent={vi.fn()} onEntitlement={vi.fn()} />,
    )
    expect(screen.getByRole('region', { name: 'שליחה' })).toBeTruthy()
    const more = screen.getByRole('button', { name: 'דרכים נוספות לשלוח' })
    expect(more.hasAttribute('aria-controls')).toBe(false)
    await user.click(more)
    expect(more.getAttribute('aria-controls')).toBe(screen.getByRole('menu').id)
  })

  it('offers SMS only where Formy can deliver one', () => {
    const dock = (smsAvailable: boolean) => render(
      <SendDock template={template} snapshot={snapshot} objectType={1} recordId={snapshot.recordId}
        entitlement={{ ...entitlement, sms_available: smsAvailable }}
        boot={null} identity={identity} onSent={vi.fn()} onEntitlement={vi.fn()} />,
    )

    const without = dock(false)
    expect(screen.queryByRole('radio', { name: /SMS/ })).toBeNull()
    expect(screen.getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['וואטסאפ', 'מייל'])
    without.unmount()

    dock(true)
    expect(screen.getByRole('radio', { name: /SMS/ })).toBeTruthy()
  })

  it('pauses sending after the trial without hiding anything already sent', () => {
    render(
      <SendDock template={template} snapshot={snapshot} objectType={1} recordId={snapshot.recordId}
        entitlement={{ ...entitlement, state: 'locked', reason: 'trial_ended' }}
        boot={null} identity={identity} onSent={vi.fn()} onEntitlement={vi.fn()} />,
    )
    expect(screen.getByText('תקופת הניסיון של Formy הסתיימה.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /שליחה ל/ })).toBeNull()
  })
})

describe('the return', () => {
  const summary: ReturnSummary = {
    id: 3, status: 'needs_approval', mode: 'in_app', file_status: 'pending', note_status: 'created', filled: 1, open_conflicts: 1,
    applied_at: '2026-10-18T10:00:00Z', last_error: null,
    fields: [
      { target: 'self', object_type: 1, record_id: snapshot.recordId, fb_field: 'emailaddress1', fb_type: 'emailAddress', label: 'דואר אלקטרוני', value: 'shimrit@example.com', display: 'shimrit@example.com', old: null, action: 'filled', decision: null },
      { target: 'self', object_type: 1, record_id: snapshot.recordId, fb_field: 'billingcity', fb_type: 'text', label: 'עיר', value: 'תל אביב', display: 'תל אביב', old: 'חיפה', action: 'conflict', decision: null },
    ],
  }
  const item: RequestItem = {
    id: '01JTEST', template_id: 7, title: 'השלמת פרטים והסכמה', channel: 'whatsapp_me', status: 'completed', is_test: false,
    recipient_name: 'שמרית נרקיס', sent_by: 'תומר גל', created_at: '2026-10-18T09:00:00Z', sent_at: '2026-10-18T09:00:00Z',
    opened_at: '2026-10-18T09:05:00Z', completed_at: '2026-10-18T09:10:00Z', expires_at: null, reminder_count: 0,
    record: { object_type: 1, record_id: snapshot.recordId, label: 'שמרית נרקיס (דוגמה)' }, return: summary,
  }
  const ui: ReturnUi = {
    preview: null,
    applying: false, noPermission: false, error: null, animate: true, canUpdate: true, objectLabel: 'לקוחות',
    retry: vi.fn(), decide: vi.fn(async () => undefined),
  }

  it('lands the answers under the card\'s own field names, and never overwrites without a person', async () => {
    const { container } = render(<Trip item={item} followUp={null} onCancel={vi.fn()} onRemind={vi.fn()} returnUi={ui} isRecordComponent={false} />)
    // Each stop is a heading, announced with its state.
    expect(screen.getByRole('heading', { name: 'דורש החלטה: פרט אחד שונה ממה שבכרטיס' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'הושלם: מולא ונחתם' })).toBeTruthy()
    expect(screen.getByText('דואר אלקטרוני')).toBeTruthy()
    expect(screen.getByText('shimrit@example.com')).toBeTruthy()
    expect(screen.getByRole('group', { name: /עיר/ })).toBeTruthy()
    // Both values stand and both choices weigh the same until a person decides.
    expect(screen.getByRole('button', { name: 'לעדכן לתשובה' }).className).toBe(screen.getByRole('button', { name: 'להשאיר כמו בכרטיס' }).className)
    expect(screen.getByText('חיפה').closest('s')).toBeNull()
    expect(screen.getByText('נוספה הערה לכרטיס')).toBeTruthy()
    await expectAccessible(container)
  })
})
