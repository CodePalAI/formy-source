import { useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from '../core/api'
import { addressName, cardPayload, contactOf, type CardSnapshot } from '../core/card'
import { copyText } from '../core/copy'
import { displayPhone, isIsraeliMobile, phoneProblem } from '../core/phone'
import { toast } from '../core/sdk'
import type { Bootstrap, Entitlement, Identity, SendResult, Template } from '../core/types'
import { IconChat, IconLink, IconMail, IconMore, IconQr, IconSend, IconSms, IconUser } from '../ui/icons'
import { Button, Dock, Ltr, MenuButton, Segmented, TextField, announce } from '../ui/primitives'
import { LockedNote, planLine } from './Plan'

/*
 * The send dock: how it goes (WhatsApp from my phone, SMS, email, or a link
 * or QR), to whom, and one button that says exactly that. The channel is
 * preselected from what the card holds; nothing goes out without a click.
 * The parent keys it by the card's contact details, so a card that changes
 * (a phone added, another customer) starts it fresh.
 */

export type Channel = 'whatsapp_me' | 'sms' | 'email' | 'copy' | 'qr' | 'self'

export interface FollowUp {
  kind: 'copy' | 'qr' | 'whatsapp_blocked'
  url: string
  copied?: boolean
  whatsappUrl?: string | null
}

interface Props {
  template: Template
  snapshot: CardSnapshot
  objectType: number
  recordId: string
  entitlement: Entitlement | null
  boot: Bootstrap | null
  identity: Identity
  onSent: (result: SendResult, followUp: FollowUp | null) => void
  onEntitlement: (entitlement: Entitlement) => void
  /** Asked once on mount: right after connecting, the send button is where the person continues. */
  takeFocus?: () => boolean
}

const CHANNEL_WORD: Record<Channel, string> = {
  whatsapp_me: 'בוואטסאפ', sms: 'ב-SMS', email: 'במייל', copy: '', qr: '', self: '',
}

export function toName(name: string): string {
  return /^[A-Za-z0-9]/.test(name) ? `ל-${name}` : `ל${name}`
}

export function SendDock({ template, snapshot, objectType, recordId, entitlement, boot, identity, onSent, onEntitlement, takeFocus }: Props) {
  const contact = useMemo(() => contactOf(template, snapshot), [template, snapshot])
  const [name, setName] = useState(contact.name)
  const [phone, setPhone] = useState(contact.phone ?? '')
  const [email, setEmail] = useState(contact.email ?? '')
  const [editing, setEditing] = useState(false)
  const [channel, setChannel] = useState<Channel>(() => defaultChannel(contact.phone, contact.email))
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<{ text: string; code?: string } | null>(null)
  const sendRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (takeFocus?.()) sendRef.current?.focus()
  }, [takeFocus])

  const mobileOk = isIsraeliMobile(phone)
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const smsAvailable = Boolean(entitlement?.sms_available)
  const smsLeft = entitlement?.state === 'trial' && entitlement.trial ? entitlement.trial.sms_allowance - entitlement.trial.sms_used : null
  const locked = entitlement?.state === 'locked'
  const testsLeft = entitlement ? entitlement.tests.cap - entitlement.tests.used : null
  const firstName = addressName(name || snapshot.label)

  const ready = channel === 'whatsapp_me' || channel === 'sms' ? mobileOk : channel === 'email' ? emailOk : true
  const plan = planLine(entitlement, boot)

  if (locked && entitlement) {
    return (
      <Dock label="שליחה">
        <LockedNote entitlement={entitlement} identity={identity} boot={boot} />
      </Dock>
    )
  }

  const label = buttonLabel(channel, firstName)

  const send = async () => {
    if (!ready || busy) return
    setProblem(null)
    // A click may open a window only right now; WhatsApp's address arrives a moment later.
    let win: Window | null = null
    if (channel === 'whatsapp_me') {
      try {
        win = window.open('', '_blank')
      } catch {
        win = null
      }
    }
    setBusy(true)
    try {
      const result = await api.send({
        template_id: template.id,
        object_type: objectType,
        record_id: recordId,
        record_label: snapshot.label || null,
        card: cardPayload(template, snapshot),
        channel,
        recipient: channel === 'self'
          ? { name: identity.name, email: identity.email }
          : { name: name.trim() || null, phone: phone.trim() || null, email: email.trim() || null },
      })
      onEntitlement(result.entitlement)

      let followUp: FollowUp | null = null
      if (channel === 'whatsapp_me' && result.whatsapp_url) {
        if (win && !win.closed) {
          try { win.opener = null } catch { /* read-only in some browsers */ }
          win.location.href = result.whatsapp_url
        } else {
          followUp = { kind: 'whatsapp_blocked', url: result.url, whatsappUrl: result.whatsapp_url }
        }
      } else if (channel === 'copy') {
        followUp = { kind: 'copy', url: result.url, copied: copyText(result.url) }
      } else if (channel === 'qr') {
        followUp = { kind: 'qr', url: result.url }
      }

      if (!result.delivery.delivered && channel === 'sms') {
        followUp = { kind: 'copy', url: result.url, copied: false }
        setProblem({ text: result.delivery.message ?? 'ההודעה לא נשלחה. אפשר להעתיק את הקישור ולשלוח אותו בעצמכם.' })
      }

      const done = sentMessage(channel, firstName, followUp)
      announce(done)
      if (channel !== 'qr' && result.delivery.delivered) void toast(done, 'success')
      onSent(result, followUp)
    } catch (error) {
      win?.close()
      if (error instanceof ApiError) {
        if (error.data.entitlement) onEntitlement(error.data.entitlement as Entitlement)
        if (error.code === 'fireberry.send.phone_required' || error.code === 'fireberry.send.email_required') setEditing(true)
        setProblem({ text: error.message, code: error.code })
      } else {
        setProblem({ text: 'משהו השתבש בשליחה. נסו שוב.' })
      }
    } finally {
      setBusy(false)
    }
  }

  const options = [
    { value: 'whatsapp_me' as const, label: 'וואטסאפ', icon: <IconChat />, disabled: !mobileOk, hint: mobileOk ? 'נפתח וואטסאפ מהמחשב או מהטלפון שלכם, עם הודעה מוכנה' : 'צריך מספר נייד' },
    // Offered only where Formy can actually deliver an SMS (FireberrySms).
    ...(smsAvailable ? [{ value: 'sms' as const, label: 'SMS', icon: <IconSms />, disabled: !mobileOk || smsLeft === 0, hint: smsLeft === 0 ? 'נגמרו הודעות ה-SMS של הניסיון' : mobileOk ? 'Formy שולחת הודעה עם הקישור' : 'צריך מספר נייד' }] : []),
    { value: 'email' as const, label: 'מייל', icon: <IconMail />, disabled: !emailOk, hint: emailOk ? 'Formy שולחת מייל עם הקישור' : 'צריך כתובת מייל' },
  ]
  const segmentValue = channel === 'whatsapp_me' || channel === 'sms' || channel === 'email' ? channel : null

  return (
    <Dock label="שליחה">
      <div className="dock-row" style={{ gap: 6 }}>
        <Segmented label="איך לשלוח" options={options} value={segmentValue} onChange={(value) => { setChannel(value); setProblem(null) }} />
        <MenuButton
          label="דרכים נוספות"
          align="end"
          placement="above"
          className="dock-more"
          items={[
            { id: 'copy', label: 'העתקת קישור', description: 'להדבקה בכל מקום', icon: <IconLink />, checked: channel === 'copy', onSelect: () => setChannel('copy') },
            { id: 'qr', label: 'קוד QR', description: 'לסריקה מהטלפון, למשל בפגישה', icon: <IconQr />, checked: channel === 'qr', onSelect: () => setChannel('qr') },
            {
              id: 'self',
              label: 'שליחה אליי לבדיקה',
              description: testsLeft !== null && entitlement?.state === 'pre_trial' ? `בחינם · נשארו ${Math.max(0, testsLeft)} בדיקות` : 'למייל שלכם, בלי לשלוח ללקוח',
              icon: <IconUser />,
              checked: channel === 'self',
              separatorBefore: true,
              onSelect: () => setChannel('self'),
            },
          ]}
          trigger={({ toggle, ref, open, ...aria }) => (
            <button
              ref={ref}
              type="button"
              className="btn btn--icon"
              style={{ flex: 'none', minBlockSize: 36, inlineSize: 36, ...(segmentValue === null ? { borderColor: 'var(--fb-navy)', boxShadow: '0 0 0 1px var(--fb-navy)' } : {}) }}
              onClick={toggle}
              aria-label="דרכים נוספות לשלוח"
              data-open={open || undefined}
              {...aria}
            >
              <IconMore />
            </button>
          )}
        />
      </div>

      {!mobileOk && !emailOk && !editing && channel !== 'self' && (
        <p className="t-meta" role="note">
          {phone ? <>בכרטיס יש רק <Ltr>{phone}</Ltr>, שאינו נייד. </> : 'אין בכרטיס נייד או מייל. '}
          אפשר לשלוח קישור, להציג QR, או להוסיף נייד ב"שינוי".
        </p>
      )}

      {channel !== 'self' && (
        editing ? (
          <div className="dock-sheet recipient-grid">
            <TextField label="שם" value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
            <div className="dock-row" style={{ alignItems: 'start' }}>
              <TextField
                label="טלפון נייד"
                ltr
                inputMode="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                error={phone ? phoneProblem(phone) : null}
                autoComplete="off"
              />
              <TextField
                label="מייל"
                ltr
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                error={email && !emailOk ? 'זו לא נראית כתובת מייל' : null}
                autoComplete="off"
              />
            </div>
            <p className="field-hint">השינוי חל רק על השליחה הזו. הכרטיס בפיירברי לא משתנה.</p>
            <Button variant="link" onClick={() => setEditing(false)} style={{ justifySelf: 'start' }}>סיום</Button>
          </div>
        ) : (
          <div className="dock-to">
            <span className="dock-to-who">
              {recipientLine(channel, name, phone, email, mobileOk, emailOk)}
            </span>
            <Button variant="link" onClick={() => setEditing(true)}>שינוי</Button>
          </div>
        )
      )}

      {problem && (
        <div className={`note ${problem.code?.includes('locked') || problem.code?.includes('limit') ? 'note--warn' : 'note--danger'}`} role="alert">
          <IconSend />
          <div>{problem.text}</div>
        </div>
      )}

      <Button
        ref={sendRef}
        variant="primary"
        size="lg"
        block
        busy={busy}
        disabled={!ready}
        icon={channelIcon(channel)}
        onClick={() => { void send() }}
      >
        {busy ? 'שולחים…' : label}
      </Button>

      {plan && <p className={`dock-plan ${plan.tone === 'warn' ? 'dock-plan--warn' : ''}`}>{plan.text}</p>}
    </Dock>
  )
}

function defaultChannel(phone: string | null, email: string | null): Channel {
  if (isIsraeliMobile(phone)) return 'whatsapp_me'
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'email'
  return 'copy'
}

function channelIcon(channel: Channel) {
  switch (channel) {
    case 'whatsapp_me': return <IconChat />
    case 'sms': return <IconSms />
    case 'email': return <IconMail />
    case 'copy': return <IconLink />
    case 'qr': return <IconQr />
    default: return <IconSend />
  }
}

function buttonLabel(channel: Channel, firstName: string): string {
  switch (channel) {
    case 'copy': return 'יצירת קישור אישי והעתקה'
    case 'qr': return 'הצגת קוד QR לסריקה'
    case 'self': return 'שליחה אליי לבדיקה'
    default: return `שליחה ${toName(firstName)} ${CHANNEL_WORD[channel]}`
  }
}

function recipientLine(channel: Channel, name: string, phone: string, email: string, mobileOk: boolean, emailOk: boolean) {
  const who = <b>{name || 'הלקוח'}</b>
  if (channel === 'whatsapp_me' || channel === 'sms') {
    return mobileOk ? <>אל {who} · <Ltr>{displayPhone(phone)}</Ltr></> : <>אין בכרטיס מספר נייד תקין</>
  }
  if (channel === 'email') {
    return emailOk ? <>אל {who} · <Ltr>{email.trim()}</Ltr></> : <>אין בכרטיס כתובת מייל</>
  }
  if (channel === 'qr') return <>קישור אישי {name ? <>עבור {who}</> : null} · לסריקה במקום</>
  return <>קישור אישי {name ? <>עבור {who}</> : null}</>
}

function sentMessage(channel: Channel, firstName: string, followUp: FollowUp | null): string {
  switch (channel) {
    case 'whatsapp_me': return followUp?.kind === 'whatsapp_blocked' ? 'הקישור מוכן. פתחו את וואטסאפ מהכפתור בפאנל.' : `וואטסאפ נפתח עם הודעה ${toName(firstName)}. נשאר רק ללחוץ "שליחה" שם.`
    case 'sms': return `ה-SMS נשלח ${toName(firstName)}`
    case 'email': return `המייל נשלח ${toName(firstName)}`
    case 'copy': return followUp?.copied ? 'הקישור האישי הועתק' : 'הקישור האישי מוכן להעתקה'
    case 'qr': return 'קוד ה-QR מוכן לסריקה'
    default: return 'שלחנו לכם את הטופס לבדיקה'
  }
}
