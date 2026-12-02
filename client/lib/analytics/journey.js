export const JOURNEY_CONTRACT = 'formy-journey-v1'
export const JOURNEY_EVENT_NAMES = [
  'tool_result_ready', 'tool_download_requested', 'tool_print_requested',
  'tool_action_failed', 'workflow_cta_viewed', 'workflow_cta_clicked', 'template_selected',
]

const TOOLS = new Set(['signature_maker', 'price_quote', 'rental_extension', 'rental_guarantor'])
const WORKFLOWS = new Set(['collect_signatures', 'work_confirmation', 'prepare_quote', 'rental_paperwork'])
const PLACEMENTS = new Set(['hero', 'tool', 'post_export', 'collect_section', 'commercial_callout', 'tool_next_step'])
const FORMATS = new Set(['png', 'word', 'pdf_blank', 'print'])
const FAILURES = new Set(['result_unavailable', 'download_unavailable', 'print_unavailable', 'clipboard_unavailable'])
const TEMPLATE_FAMILIES = new Set(['template_library', 'welcome', 'comparison', 'template_detail_visibility_unknown'])
const TOOL_PATHS = {
  signature_maker: ['/tools/signature-maker'],
  price_quote: ['/tools/price-quote-generator'],
  rental_extension: ['/blog/rental-agreement-guide'],
  rental_guarantor: ['/blog/rental-guarantor-guide'],
}

export function journeyPayload(eventName, data) {
  if (!JOURNEY_EVENT_NAMES.includes(eventName) || data?.journey_version !== JOURNEY_CONTRACT) return null
  if (eventName === 'template_selected') {
    return TEMPLATE_FAMILIES.has(data.source_family)
      ? { journey_version: JOURNEY_CONTRACT, source_family: data.source_family }
      : null
  }
  if (!TOOLS.has(data.tool_id) || !PLACEMENTS.has(data.placement)) return null
  const payload = { journey_version: JOURNEY_CONTRACT, tool_id: data.tool_id, placement: data.placement }
  if (eventName.startsWith('workflow_cta_')) {
    if (!WORKFLOWS.has(data.workflow_id)) return null
    payload.workflow_id = data.workflow_id
  } else if (eventName === 'tool_action_failed') {
    if (!FAILURES.has(data.blocked_reason)) return null
    payload.blocked_reason = data.blocked_reason
  } else {
    if (!FORMATS.has(data.output_format)) return null
    payload.output_format = data.output_format
  }
  return payload
}

export function journeyToolOnPath(tool, path) {
  return TOOL_PATHS[tool]?.includes(path) === true
}

export function legacySignatureJourney(eventName, data) {
  if (data?.contract !== 'signature-maker-handoff-v1') return null
  const base = { journey_version: JOURNEY_CONTRACT, tool_id: 'signature_maker' }
  if (eventName === 'signature_maker_export_requested') {
    return { name: 'tool_download_requested', ...base, placement: 'tool', output_format: 'png' }
  }
  if (eventName === 'signature_maker_business_handoff_selected'
    && ['post_export', 'collect_section'].includes(data.placement)) {
    return { name: 'workflow_cta_clicked', ...base, placement: data.placement, workflow_id: 'work_confirmation' }
  }
  return null
}

export function publishBlockedReason(response) {
  const verification = response?.email_verification_warning
  if (verification?.type === 'email_verification_required' && verification.code === 'publish_forms') return 'email_verification'
  const plan = response?.plan_limit_warning
  if (['active_forms', 'active_forms_soft'].includes(plan?.code)) return 'active_form_limit'
  return 'other'
}

export function visibleJourneyTarget(element, document) {
  if (!element?.isConnected || document.visibilityState !== 'visible'
    || element.closest('[inert], [hidden], [aria-hidden="true"]')) return false
  const rect = element.getBoundingClientRect()
  const view = document.defaultView
  if (!view || rect.width <= 0 || rect.height <= 0) return false
  for (let node = element; node; node = node.parentElement) {
    const style = view.getComputedStyle(node)
    if (style.visibility !== 'visible' || style.display === 'none' || Number(style.opacity) === 0) return false
  }
  const left = Math.max(rect.left, 0)
  const right = Math.min(rect.right, view.innerWidth)
  const top = Math.max(rect.top, 0)
  const bottom = Math.min(rect.bottom, view.innerHeight)
  if (right <= left || bottom <= top
    || (right - left) * (bottom - top) < rect.width * rect.height / 2) return false
  const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
  return Boolean(hit && (hit === element || element.contains(hit)))
}
