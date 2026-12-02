import { api } from '../core/api'
import { openAfter } from '../core/open'
import { dayMonth } from '../core/time'
import type { Bootstrap, Entitlement, Identity } from '../core/types'
import { Button } from '../ui/primitives'
import { IconExternal, IconLock } from '../ui/icons'

/*
 * The plan, in one quiet line where the person sends — never a wall, never a
 * broken panel. Prices come from Formy's plan matrix (bootstrap/entitlement),
 * never from this code.
 */

export function price(amount: number | null | undefined): string | null {
  if (amount === null || amount === undefined) return null
  return new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 }).format(amount)
}

export function planLine(entitlement: Entitlement | null, boot: Bootstrap | null): { text: string; tone: 'quiet' | 'warn' } | null {
  const monthly = price(entitlement?.price.monthly ?? boot?.plan.monthly)
  const planName = entitlement?.price.plan ?? boot?.plan.name ?? 'Basic'
  if (!entitlement) {
    if (!boot) return null
    return {
      text: `${boot.trial.days} ימי ניסיון של ${planName} מתחילים בשליחה הראשונה ללקוח. בלי כרטיס אשראי${monthly ? `, ואחר\u00a0כך ${monthly}\u00a0לחודש` : ''}.`,
      tone: 'quiet',
    }
  }

  switch (entitlement.state) {
    case 'pre_trial':
      return {
        text: `${boot?.trial.days ?? 14} ימי ניסיון של ${planName} מתחילים בשליחה הראשונה ללקוח. בלי כרטיס אשראי${monthly ? `, ואחר\u00a0כך ${monthly}\u00a0לחודש` : ''}.`,
        tone: 'quiet',
      }
    case 'trial': {
      const trial = entitlement.trial
      if (!trial) return null
      const days = trial.days_left === 1 ? 'יום אחד' : `${trial.days_left} ימים`
      const sms = entitlement.sms_available && trial.sms_allowance > 0 ? ` · SMS: ${trial.sms_used} מתוך ${trial.sms_allowance}` : ''
      return { text: `ניסיון ${planName}: עוד ${days}${sms}`, tone: trial.days_left <= 3 ? 'warn' : 'quiet' }
    }
    case 'active': {
      const { signed_used: used, signed_limit: limit, signed_resets_at: resets } = entitlement.plan
      if (!limit || used < limit * 0.8) return null
      return { text: `${used} מתוך ${limit} מסמכים חתומים${resets ? ` · מתחדש ב-${dayMonth(resets)}` : ''}`, tone: used >= limit ? 'warn' : 'quiet' }
    }
    case 'locked':
      return { text: 'שליחת טפסים חדשים מחכה לשדרוג. כל מה שכבר נשלח ממשיך לחזור לכרטיס.', tone: 'warn' }
    default:
      return null
  }
}

export function upgrade(): Promise<boolean> {
  return openAfter(() => api.handoff('/pricing').then((result) => result.url))
}

/** The soft lock: sending pauses; history, statuses and returns keep working. */
export function LockedNote({ entitlement, identity, boot }: { entitlement: Entitlement; identity: Identity | null; boot: Bootstrap | null }) {
  const monthly = price(entitlement.price.monthly ?? boot?.plan.monthly)
  const reason = entitlement.reason === 'trial_ended'
    ? 'תקופת הניסיון של Formy הסתיימה.'
    : 'כדי לשלוח טפסים חדשים צריך את מסלול Basic.'
  return (
    <div className="note note--warn" role="status">
      <IconLock />
      <div>
        <strong>{reason}</strong>{' '}
        טפסים שכבר נשלחו ממשיכים לעבוד, והתשובות ממשיכות להיכנס לכרטיס.
        {identity?.can_manage ? (
          <div className="note-actions">
            <Button variant="link" icon={<IconExternal />} onClick={() => { void upgrade() }}>
              {monthly ? `שדרוג ל-${entitlement.price.plan} · ${monthly} לחודש` : `שדרוג ל-${entitlement.price.plan}`}
            </Button>
          </div>
        ) : (
          <div className="note-actions">מי שמנהל את Formy בארגון יכול לשדרג מעמוד Formy.</div>
        )}
      </div>
    </div>
  )
}

/** Days 10 and 13 of the trial: what Formy already did, once, in the panel. */
export function TrialRecap({ entitlement, sent, completed, identity, onDismiss }: {
  entitlement: Entitlement
  sent: number
  completed: number
  identity: Identity | null
  onDismiss: () => void
}) {
  const trial = entitlement.trial
  if (!trial) return null
  const monthly = price(entitlement.price.monthly)
  const left = trial.days_left === 1 ? 'נשאר יום אחד' : `נשארו ${trial.days_left} ימים`
  return (
    <section className="recap enter" aria-label="סיכום תקופת הניסיון">
      <b>{left} לניסיון</b>
      <p>
        עד עכשיו: {sent === 1 ? 'טופס אחד נשלח' : `${sent} טפסים נשלחו`}
        {completed > 0 ? `, ${completed === 1 ? 'אחד חזר מלא וחתום' : `${completed} חזרו מלאים וחתומים`}` : ''}.
        {' '}אחרי הניסיון, מה שכבר נשלח ממשיך לעבוד{monthly ? `, ושליחה חדשה ב-${entitlement.price.plan} עולה ${monthly} לחודש` : ''}.
      </p>
      <div className="dock-row" style={{ justifyContent: 'flex-start', gap: 8 }}>
        {identity?.can_manage && (
          <Button variant="default" icon={<IconExternal />} onClick={() => { void upgrade() }} style={{ flex: 'none' }}>
            שדרוג עכשיו
          </Button>
        )}
        <Button variant="ghost" onClick={onDismiss} style={{ flex: 'none' }}>
          אחר כך
        </Button>
      </div>
    </section>
  )
}
