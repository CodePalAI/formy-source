import { missingFields, type CardSnapshot } from './card'
import type { RequestItem, Template } from './types'

/*
 * Which form this card needs, decided by plain rules and explained in one
 * line — no AI on the card:
 *  - a deal: the agreement;
 *  - a new customer with nothing sent yet: onboarding;
 *  - a customer missing details: details and consent;
 *  - otherwise: the form used last on this card.
 */

export interface Recommendation {
  template: Template
  reason: string
}

export function recommend(templates: Template[], snapshot: CardSnapshot, requests: RequestItem[], status?: string): Recommendation | null {
  const enabled = templates.filter((t) => t.enabled && t.object_type === snapshot.objectType && t.form)
  if (enabled.length === 0) return null

  if (snapshot.objectType === 4) {
    const agreement = enabled.find((t) => t.recommend?.rule === 'always') ?? enabled[0]
    return agreement ? { template: agreement, reason: 'עסקה פתוחה: הסכם עם הפרטים והסכום' } : null
  }

  const sentRealOnes = requests.filter((r) => !r.is_test && r.status !== 'cancelled')
  const onboarding = enabled.find((t) => t.recommend?.rule === 'new_customer')
  if (onboarding && sentRealOnes.length === 0 && status && (onboarding.recommend?.status_labels ?? []).includes(status)) {
    return { template: onboarding, reason: 'לקוח חדש: קליטה עם כל הפרטים' }
  }

  const details = enabled.find((t) => t.recommend?.rule === 'missing_any')
  if (details) {
    const missing = missingFields(details, snapshot)
    if (missing.length > 0) {
      return { template: details, reason: missing.length === 1 ? 'חסר פרט אחד בכרטיס' : `חסרים ${missing.length} פרטים בכרטיס` }
    }
  }

  const lastUsed = sentRealOnes.map((r) => enabled.find((t) => t.id === r.template_id)).find(Boolean)
  if (lastUsed) return { template: lastUsed, reason: 'הטופס האחרון שנשלח מהכרטיס הזה' }

  const first = [...enabled].sort((a, b) => a.position - b.position)[0]
  return first ? { template: first, reason: 'הכרטיס מלא. אפשר לשלוח לאישור ולחתימה' } : null
}
