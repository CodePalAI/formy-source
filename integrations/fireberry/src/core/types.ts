/** Shapes of the Formy API (api/routes/fireberry.php) the components read. */

export interface Identity {
  id: number
  name: string
  email: string
  role: 'owner' | 'editor' | 'sender'
  status: 'active' | 'pending_approval' | 'revoked'
  can_manage: boolean
  is_owner: boolean
}

export interface Session {
  token: string
  expires_at: number
}

export interface Bootstrap {
  available: boolean
  reason: 'unavailable' | 'org_not_allowed' | null
  message: string | null
  plan: { name: string; currency: string; monthly: number | null; yearly_monthly: number | null; signed_documents: number | null }
  trial: { days: number; sms: number; test_completions: number }
  /** The starter forms, for the preview before anyone connects (id 0). */
  starters: Template[]
}

export type EntitlementState = 'pre_trial' | 'trial' | 'active' | 'locked'

export interface Entitlement {
  state: EntitlementState
  reason: 'trial_ended' | 'upgrade_required' | null
  trial: null | {
    started_at: string | null
    ends_at: string | null
    days_left: number
    day: number | null
    sms_allowance: number
    sms_used: number
  }
  /** Whether Formy can text customers from here at all; off, SMS is neither offered nor mentioned. */
  sms_available: boolean
  tests: { used: number; cap: number }
  plan: {
    tier: string
    name: string
    signed_used: number
    signed_limit: number | null
    /** When the count starts again (a calendar month on Free, the billing period on paid plans). */
    signed_resets_at?: string | null
  }
  price: { plan: string; currency: string; monthly: number | null; yearly_monthly: number | null }
}

export interface TemplateSummary {
  id: number
  object_type: number
  starter_key: string
  title: string
  enabled: boolean
  mapping_health: MappingHealth
  last_used_at: string | null
}

export type MappingHealth = 'unknown' | 'ok' | 'warning' | 'broken'

export interface State {
  identity: Identity
  connection: {
    id: number
    status: string
    org_id: string
    workspace: { id: number; name: string } | null
    owner_name: string | null
    verified_at: string | null
  }
  entitlement: Entitlement
  usage: { since: string; sent: number; completed: number; written: number }
  background_sync: BackgroundSync
  templates: TemplateSummary[]
  counts: { open_returns: number; pending_members: number }
  checklist: { account: boolean; templates: number; first_send: boolean; first_write_back: boolean; background_sync: boolean }
}

export interface BackgroundSync {
  connected: boolean
  status: 'none' | 'pending' | 'valid' | 'invalid' | 'revoked'
  owner_name: string | null
  verified_at: string | null
  last_used_at: string | null
  last_error_code: string | null
  last_error_at?: string | null
}

export interface MappingEntry {
  field: string
  target: 'self' | 'account'
  fb_field: string
  fb_type?: string
  fb_label?: string
  fb_options?: { value: number | string; label: string }[]
  candidates?: { name: string }[]
  role?: string | null
  when_known: 'hide' | 'confirm' | 'lock'
  write_back: 'fill_empty' | 'never'
  transform?: { kind: 'checkbox_to_option'; when_true: string } | null
  required?: boolean
  status?: 'ok' | 'fireberry_field_missing' | 'form_field_missing'
}

export interface PreviewField {
  id: string
  type: string
  name: string
  required: boolean
  hidden: boolean
  placeholder: string | null
  width: string
  multi_lines: boolean
  blocks?: { kind: 'heading' | 'text'; text: string }[]
  options?: string[]
}

export interface Template {
  id: number
  object_type: number
  starter_key: string
  enabled: boolean
  position: number
  title: string
  form: null | {
    id: number
    slug: string
    visibility: string
    submit_button_text: string
    color: string
    fields: PreviewField[]
  }
  mapping: { version: number; entries: MappingEntry[] }
  mapping_health: MappingHealth
  mapping_issues: { field: string; fb_field: string | null; code: string; severity: 'blocking' | 'warning' | 'info' }[]
  recommend: { rule: 'missing_any' | 'new_customer' | 'always'; priority?: number; status_labels?: string[]; created_within_days?: number } | null
  checked_at: string | null
  last_used_at: string | null
}

export type RequestStatus = 'created' | 'sent' | 'opened' | 'completed' | 'expired' | 'cancelled'

export interface ReturnField {
  target: 'self' | 'account'
  object_type: number
  record_id: string | null
  fb_field: string
  fb_type: string
  label: string | null
  value: string | number | null
  display: string | null
  old: string | null
  action: 'pending' | 'filled' | 'same' | 'conflict' | 'failed'
  decision: 'update' | 'keep' | null
}

export interface ReturnSummary {
  id: number
  status: 'pending' | 'claimed' | 'applied' | 'needs_approval' | 'partially_applied' | 'failed' | 'preview'
  mode: 'in_app' | 'background' | null
  file_status: 'pending' | 'attached' | 'skipped' | 'failed'
  note_status: 'pending' | 'created' | 'skipped' | 'failed'
  filled: number
  open_conflicts: number
  fields: ReturnField[]
  applied_at: string | null
  last_error: string | null
}

export interface RequestItem {
  id: string
  template_id: number | null
  title: string
  channel: 'sms' | 'email' | 'whatsapp_me' | 'copy' | 'qr' | 'self' | 'api'
  status: RequestStatus
  is_test: boolean
  recipient_name: string | null
  sent_by: string | null
  created_at: string | null
  sent_at: string | null
  opened_at: string | null
  completed_at: string | null
  expires_at: string | null
  reminder_count: number
  record: { object_type: number | null; record_id: string | null; label: string | null }
  return: ReturnSummary | null
}

export interface SendResult {
  fill_link: RequestItem
  url: string
  whatsapp_url: string | null
  delivery: { channel: string; delivered: boolean; error_code?: string; message?: string }
  refused_values: string[]
  trial_started: boolean
  entitlement: Entitlement
}

export interface ClaimResult {
  claimed: boolean
  claim: string
  return: ReturnSummary
  file_name: string | null
}

export interface Member {
  id: number
  name: string
  email: string
  role: Identity['role']
  status: Identity['status']
  last_seen_at: string | null
}
