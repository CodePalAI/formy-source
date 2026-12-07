import { memo, useLayoutEffect, useMemo, useRef } from 'react'
import type { KnownValue } from '../core/card'
import type { PreviewField, Template } from '../core/types'
import './preview.css'

/*
 * The customer's phone, drawn by Formy: the form as it opens from the link
 * on a phone (client/pages/r/[token].vue), with what the card already knows
 * filled in, hidden fields left out, locked ones shown read-only, and the
 * fields the customer will be asked outlined. At phone width the real form
 * stacks every field, so the depiction does too. It is a picture, not the
 * form: nothing in it can be focused or typed into, and assistive technology
 * reads the caption beside it instead. The device is cropped at the bottom
 * the way the panel crops it, never squashed to fit.
 */

interface Props {
  template: Template
  known: Record<string, KnownValue>
  recipientName: string | null
  senderName: string | null
  loading?: boolean
}

export const PhonePreview = memo(function PhonePreview({ template, known, recipientName, senderName, loading }: Props) {
  const fields = useMemo(() => template.form?.fields ?? [], [template.form])
  const hiddenKnown = Object.values(known).filter((value) => value.mode === 'hide').length
  const clock = useMemo(() => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit' }).format(new Date()), [])
  const shown = useMemo(() => fields.filter((field) => !field.hidden && !(known[field.id]?.mode === 'hide')), [fields, known])
  const scrollRef = useRef<HTMLDivElement>(null)

  // Open the depicted page where it matters: the first field the customer
  // will be asked sits in view, with the last known field just above it.
  useLayoutEffect(() => {
    const container = scrollRef.current
    const ask = container?.querySelector<HTMLElement>('.fp-field--ask')
    if (!container || !ask) {
      if (container) container.scrollTop = 0
      return
    }
    const offset = ask.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
    container.scrollTop = Math.max(0, offset - container.clientHeight * 0.4)
  }, [shown, known])

  return (
    <div className={`fp ${loading ? 'fp-skeleton' : 'fp-enter'}`} aria-hidden="true">
      <div className="fp-screen">
        <div className="fp-status">
          <span>{clock}</span>
          <span className="fp-notch" />
          <span className="fp-status-icons">
            <i style={{ blockSize: 4 }} /><i style={{ blockSize: 6 }} /><i style={{ blockSize: 8 }} />
            <svg width="14" height="8" viewBox="0 0 14 8"><rect x=".5" y=".5" width="11" height="7" rx="2" fill="none" stroke="#000" /><rect x="2" y="2" width="8" height="4" rx="1" /><rect x="12.3" y="2.6" width="1.2" height="2.8" rx=".6" /></svg>
          </span>
        </div>
        <div className="fp-url">
          <svg viewBox="0 0 16 16"><rect x="3.3" y="7" width="9.4" height="6.6" rx="1.4" fill="currentColor" /><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
          <span>formy.co.il</span>
        </div>
        <div className="fp-scroll" ref={scrollRef}>
          <div className="fp-page">
            <div className="fp-greeting">
              <b>{recipientName && recipientName.length <= 40 ? `שלום ${recipientName}` : 'שלום'}</b>
              {greetingBody(senderName, hiddenKnown)}
            </div>
            <div className="fp-card">
              {shown.map((field) => <Field key={field.id} field={field} known={known[field.id]} />)}
              <div className="fp-submit">{template.form?.submit_button_text || 'שליחה'}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
})

function greetingBody(sender: string | null, known: number): string {
  const parts: string[] = []
  if (sender) parts.push(`הבקשה נשלחה על ידי ${sender}.`)
  if (known === 1) parts.push('פרט אחד כבר ידוע לנו, אז לא נשאל עליו שוב.')
  else if (known > 1) parts.push(`${known} פרטים כבר ידועים לנו, אז לא נשאל עליהם שוב.`)
  return parts.join(' ')
}

function Label({ field }: { field: PreviewField }) {
  return <span className="fp-label">{field.name}{field.required && <span className="fp-required">*</span>}</span>
}

function Field({ field, known }: { field: PreviewField; known?: KnownValue }) {
  if (field.type === 'nf-text') {
    return (
      <div>
        {(field.blocks ?? []).map((block, index) => (block.kind === 'heading'
          ? (index === 0 ? <h3 key={index} className="fp-heading">{block.text}</h3> : <h4 key={index} className="fp-subheading">{block.text}</h4>)
          : <p key={index} className="fp-text">{block.text}</p>))}
      </div>
    )
  }

  if (field.type === 'checkbox') {
    return (
      <div className="fp-check">
        <span className={`fp-box ${known?.value === 'true' ? 'fp-box--on' : ''}`} />
        <span>{field.name}{field.required && <span className="fp-required">*</span>}</span>
      </div>
    )
  }

  const ask = !known
  const className = `fp-field ${ask ? 'fp-field--ask' : ''}`

  if (field.type === 'signature') {
    // Formy asks for consent to sign electronically before the pad opens
    // (client/i18n/lang/he.json, forms.signatureInput.consentLabel).
    return (
      <div className={className}>
        <Label field={field} />
        <div className="fp-check">
          <span className="fp-box" />
          <span>עיינתי במה שמוצג למעלה, ואני מסכים/ה לחתום עליו באופן אלקטרוני, בכוונה שחתימה זו תחייב אותי.</span>
        </div>
      </div>
    )
  }

  if (field.type === 'phone_number') {
    // The real field: a +972 country picker beside the national number without its leading 0.
    return (
      <div className={className}>
        <Label field={field} />
        <div className="fp-phone">
          <span className={`fp-input fp-phone-number ${known ? '' : 'fp-input--placeholder'}`} dir="ltr">
            {known ? nationalNumber(known.value) : ''}
          </span>
          <span className="fp-phone-country" dir="ltr">
            <span>+972</span>
            <svg width="16" height="11" viewBox="0 0 16 11" aria-hidden="true">
              <rect width="16" height="11" rx="1.5" fill="#fff" stroke="#d4dbe5" strokeWidth=".6" />
              <rect y="1.4" width="16" height="1.4" fill="#0038b8" />
              <rect y="8.2" width="16" height="1.4" fill="#0038b8" />
              <path d="M8 3.4l1.8 3.1H6.2zM8 7.6L6.2 4.5h3.6z" fill="none" stroke="#0038b8" strokeWidth=".6" />
            </svg>
            <svg width="8" height="10" viewBox="0 0 8 10" aria-hidden="true"><path d="M1.5 3.5L4 1l2.5 2.5M1.5 6.5L4 9l2.5-2.5" fill="none" stroke="#68687c" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        </div>
      </div>
    )
  }

  const locked = known?.mode === 'lock'
  const value = known ? displayValue(field, known.value) : null
  return (
    <div className={className}>
      <Label field={field} />
      <div className={[
        'fp-input',
        value ? '' : 'fp-input--placeholder',
        field.multi_lines ? 'fp-input--textarea' : '',
        locked ? 'fp-input--locked' : '',
        field.type === 'date' ? 'fp-input--date' : '',
      ].join(' ')}
      >
        {locked && <svg width="12" height="12" viewBox="0 0 16 16"><rect x="3.3" y="7" width="9.4" height="6.6" rx="1.4" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.4 7V5.2a2.6 2.6 0 0 1 5.2 0V7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>}
        <span dir={isLtrType(field.type) && value ? 'ltr' : undefined}>{value ?? field.placeholder ?? ''}</span>
        {field.type === 'date' && (
          <svg className="fp-date-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>
        )}
      </div>
    </div>
  )
}

/** "054-6518740" or "+972546518740" → "546518740", as the real phone field shows it. */
export function nationalNumber(value: string): string {
  let digits = String(value).replace(/\D/g, '')
  if (digits.startsWith('972')) digits = digits.slice(3)
  return digits.replace(/^0/, '')
}

function isLtrType(type: string): boolean {
  return type === 'email' || type === 'phone_number' || type === 'url' || type === 'number'
}

function displayValue(field: PreviewField, value: string): string {
  if (field.type === 'date') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
    return match ? `${match[3]}/${match[2]}/${match[1]}` : value
  }
  if (field.type === 'number') {
    const number = Number(String(value).replace(/,/g, ''))
    return Number.isFinite(number) ? new Intl.NumberFormat('he-IL').format(number) : value
  }
  return value
}
