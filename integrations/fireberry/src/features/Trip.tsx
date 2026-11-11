import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { api } from '../core/api'
import { copyText } from '../core/copy'
import { openAfter, openNow } from '../core/open'
import { qrSvg } from '../core/qr'
import { dateTime, relativeTime } from '../core/time'
import type { RequestItem, ReturnField, ReturnSummary } from '../core/types'
import { IconAlert, IconCheck, IconClose, IconCopy, IconExternal, IconNote, IconPdf, IconRefresh } from '../ui/icons'
import { Button, Ltr } from '../ui/primitives'
import type { FollowUp } from './SendDock'
import { Stop, Track, type StopState } from './Track'

/*
 * One request's round trip, live: sent → opened → filled and signed → in
 * the card. The last stop is the signature moment: when the answers land,
 * each one appears under the card's own field name, then the signed PDF and
 * the note.
 */

const CHANNEL: Record<RequestItem['channel'], string> = {
  whatsapp_me: 'בוואטסאפ', sms: 'ב-SMS', email: 'במייל', copy: 'בקישור', qr: 'בקוד QR', self: 'אליכם לבדיקה', api: 'דרך ה-API',
}

export interface ReturnUi {
  /** A test's answers checked against the card, nothing written. */
  preview: ReturnField[] | null
  applying: boolean
  noPermission: boolean
  error: string | null
  animate: boolean
  retry: () => void
  decide: (field: ReturnField, decision: 'update' | 'keep') => Promise<void>
  canUpdate: boolean
  objectLabel: string
}

export function Trip({ item, followUp, onCancel, onRemind, returnUi, isRecordComponent }: {
  item: RequestItem
  followUp: FollowUp | null
  onCancel: () => Promise<void>
  onRemind: () => Promise<string | null>
  returnUi: ReturnUi
  isRecordComponent: boolean
}) {
  const sentAt = item.sent_at ?? item.created_at
  const ended = item.status === 'cancelled' || item.status === 'expired'
  const opened = Boolean(item.opened_at) || item.status === 'completed'
  const completed = item.status === 'completed'
  const ret = item.return
  const cardState = cardStopState(item, returnUi)
  const inFlight = item.status === 'sent' || item.status === 'opened' || item.status === 'created'
  const [reminder, setReminder] = useState<FollowUp | null>(null)
  const [acting, setActing] = useState<'cancel' | 'remind' | null>(null)

  return (
    <section aria-label={`${item.title}: ${statusWord(item)}`}>
      <Track label="המסלול של הבקשה">
        <Stop
          index={0}
          state={item.status === 'created' && !followUp ? 'current' : 'done'}
          segmentDone={opened}
          title={item.status === 'created' ? 'הקישור מוכן' : 'נשלח'}
          time={relativeTime(sentAt)}
          meta={<>{item.is_test && <span className="chip chip--test" style={{ marginInlineEnd: 6 }}>בדיקה</span>}{CHANNEL[item.channel]}{item.sent_by ? ` · נשלח על ידי ${item.sent_by}` : ''}{item.reminder_count > 0 ? ` · ${item.reminder_count === 1 ? 'תזכורת אחת' : `${item.reminder_count} תזכורות`}` : ''}{item.channel === 'self' && inFlight ? '. פתחו את המייל ומלאו את הטופס כמו לקוח.' : ''}</>}
          actions={inFlight ? (
            <>
              {item.channel !== 'self' && <Button variant="link" busy={acting === 'remind'} onClick={() => {
                setActing('remind')
                onRemind()
                  .then((url) => {
                    if (url && item.channel !== 'email') setReminder({ kind: 'copy', url, copied: copyText(url) })
                  })
                  .finally(() => setActing(null))
              }}
              >
                {item.channel === 'email' ? 'שליחת תזכורת' : 'קישור חדש לתזכורת'}
              </Button>}
              <Button variant="danger-link" busy={acting === 'cancel'} onClick={() => {
                setActing('cancel')
                onCancel().finally(() => setActing(null))
              }}
              >
                ביטול הבקשה
              </Button>
            </>
          ) : undefined}
        >
          {inFlight && (reminder ?? followUp) && <FollowUpView key={(reminder ?? followUp)!.url} followUp={(reminder ?? followUp)!} />}
        </Stop>

        {ended ? (
          <Stop index={1} state="error" title={item.status === 'cancelled' ? 'הבקשה בוטלה' : 'פג תוקף הקישור'} meta="הקישור כבר לא נפתח. אפשר לשלוח טופס חדש מהכרטיס." />
        ) : (
          <>
            <Stop
              index={1}
              state={opened ? 'done' : item.status === 'created' ? 'ahead' : 'waiting'}
              segmentDone={completed}
              title="נפתח"
              time={item.opened_at ? relativeTime(item.opened_at) : undefined}
              meta={opened ? 'הקישור נפתח' : 'נראה כאן ברגע שהקישור ייפתח'}
            />
            <Stop
              index={2}
              state={completed ? 'done' : opened ? 'waiting' : 'ahead'}
              segmentDone={completed && cardState === 'done'}
              title="מולא ונחתם"
              time={item.completed_at ? relativeTime(item.completed_at) : undefined}
              meta={completed ? `התקבל ${dateTime(item.completed_at)}` : 'החתימה נשמרת ב-Formy עם תיעוד מלא'}
              actions={completed && !item.is_test ? (
                <Button variant="link" icon={<IconExternal />} onClick={() => { void openAfter(() => api.document(item.id).then((r) => r.url)) }}>
                  המסמך החתום
                </Button>
              ) : undefined}
            />
            <Stop
              index={3}
              state={cardState}
              title={cardTitle(item, returnUi)}
              meta={cardMeta(item, returnUi)}
            >
              {completed && ret && <ReturnView summary={ret} ui={returnUi} isRecordComponent={isRecordComponent} />}
            </Stop>
          </>
        )}
      </Track>
    </section>
  )
}

export function statusWord(item: RequestItem): string {
  if (item.status === 'completed') {
    const ret = item.return
    if (ret?.status === 'needs_approval') return 'מחכה להחלטה'
    if (ret && ['applied', 'partially_applied'].includes(ret.status)) return 'בכרטיס'
    return 'מולא ונחתם'
  }
  return { created: 'הקישור מוכן', sent: 'נשלח', opened: 'נפתח', expired: 'פג תוקף', cancelled: 'בוטל', completed: 'מולא' }[item.status]
}

export function statusChip(item: RequestItem): string {
  if (item.status === 'completed') {
    const ret = item.return
    if (ret?.status === 'needs_approval') return 'chip--warn'
    return 'chip--done'
  }
  if (item.status === 'opened') return 'chip--opened'
  if (item.status === 'sent' || item.status === 'created') return 'chip--sent'
  return 'chip--muted'
}

function cardStopState(item: RequestItem, ui: ReturnUi): StopState {
  if (item.status !== 'completed') return 'ahead'
  if (item.is_test) return ui.preview ? 'done' : 'current'
  const ret = item.return
  if (!ret) return 'done'
  if (ui.applying) return 'current'
  if (ret.status === 'needs_approval') return 'attention'
  if (ret.status === 'failed') return 'error'
  if (ret.status === 'partially_applied') return 'attention'
  if (ret.status === 'applied') return 'done'
  if (ui.noPermission) return 'attention'
  return 'current'
}

function cardTitle(item: RequestItem, ui: ReturnUi): string {
  if (item.status !== 'completed') return 'בכרטיס'
  if (item.is_test) return 'כך זה היה נכנס לכרטיס'
  const ret = item.return
  if (!ret) return 'בכרטיס'
  if (ui.applying) return 'מעדכנים את הכרטיס…'
  if (ret.status === 'needs_approval') return ret.open_conflicts === 1 ? 'פרט אחד שונה ממה שבכרטיס' : `${ret.open_conflicts} פרטים שונים ממה שבכרטיס`
  if (ret.status === 'applied' || ret.status === 'partially_applied') {
    return ret.filled === 0 ? 'הכרטיס כבר היה מעודכן' : ret.filled === 1 ? 'פרט אחד נוסף לכרטיס' : `${ret.filled} פרטים נוספו לכרטיס`
  }
  if (ret.status === 'failed') return 'העדכון לא הצליח'
  return 'התשובות מחכות לכרטיס'
}

function cardMeta(item: RequestItem, ui: ReturnUi): string | undefined {
  if (item.status !== 'completed') {
    return item.is_test
      ? 'בבדיקה הכרטיס לא משתנה. תראו כאן איך התשובות היו נכנסות אליו.'
      : 'פרטים ריקים יתמלאו, ו-PDF חתום והערה יתווספו לכרטיס'
  }
  if (item.is_test) return 'זו בדיקה, ולכן הכרטיס לא השתנה. בשליחה ללקוח, כך התשובות ייכנסו אליו:'
  const ret = item.return
  if (!ret) return undefined
  if (ui.noPermission && ret.status === 'pending') return `אין לכם הרשאה לעדכן ${ui.objectLabel}. התשובות שמורות ב-Formy ויחכו למי שיש לו הרשאה.`
  if (ret.status === 'needs_approval') {
    const filled = ret.filled === 0 ? '' : ret.filled === 1 ? 'פרט אחד נוסף לכרטיס. ' : `${ret.filled} פרטים נוספו לכרטיס. `
    return `${filled}ערך שכבר בכרטיס לא נדרס בלי אישור. בחרו\u00a0מה\u00a0להשאיר:`
  }
  if (ret.status === 'applied' && ret.applied_at) return `עודכן ${relativeTime(ret.applied_at)}`
  if (ui.error) return ui.error
  return undefined
}

function PreviewView({ fields, animate }: { fields: ReturnField[]; animate: boolean }) {
  if (fields.length === 0) return <p className="t-meta">התשובות לא כוללות שדות שממופים לכרטיס.</p>
  return (
    <ul className="return-list" aria-label="מה היה נכנס לכרטיס">
      {fields.map((field, index) => (
        <li
          key={`${field.target}:${field.fb_field}`}
          className={`return-row ${field.action === 'filled' ? 'return-row--filled' : 'return-row--same'} ${animate ? 'flow' : ''}`}
          style={{ '--i': Math.min(index, 8) } as CSSProperties}
        >
          <span className="return-row-mark" role="img" aria-label={previewWord(field.action)} title={previewWord(field.action)}>
            {field.action === 'conflict' ? <IconAlert size={14} style={{ color: 'var(--fb-amber-mark)' }} /> : <IconCheck size={14} />}
          </span>
          <span className="return-row-label">{field.label ?? field.fb_field}</span>
          <span className="return-row-value"><Value field={field} /></span>
        </li>
      ))}
    </ul>
  )
}

function previewWord(action: ReturnField['action']): string {
  if (action === 'filled') return 'היה נכנס לשדה הריק'
  if (action === 'same') return 'כבר כתוב כך בכרטיס'
  if (action === 'conflict') return 'שונה ממה שבכרטיס: היה מחכה לאישור'
  return 'לא נבדק'
}

function ReturnView({ summary, ui, isRecordComponent }: { summary: ReturnSummary; ui: ReturnUi; isRecordComponent: boolean }) {
  if (summary.status === 'preview') return ui.preview ? <PreviewView fields={ui.preview} animate={ui.animate} /> : null
  return <AppliedReturn summary={summary} ui={ui} isRecordComponent={isRecordComponent} />
}

function AppliedReturn({ summary, ui, isRecordComponent }: { summary: ReturnSummary; ui: ReturnUi; isRecordComponent: boolean }) {
  const [showSame, setShowSame] = useState(false)
  const written = summary.fields.filter((field) => field.action === 'filled' || (field.action === 'conflict' && field.decision === 'update'))
  const same = summary.fields.filter((field) => field.action === 'same')
  const failed = summary.fields.filter((field) => field.action === 'failed')
  const conflicts = summary.fields.filter((field) => field.action === 'conflict' && !field.decision)
  const rows = [
    ...written.map((field) => ({ field, kind: 'written' as const })),
    ...failed.map((field) => ({ field, kind: 'failed' as const })),
    ...(showSame || written.length + failed.length === 0 ? same.map((field) => ({ field, kind: 'same' as const })) : []),
  ]

  if (summary.status === 'pending' || summary.status === 'claimed') {
    if (ui.noPermission) return null
    return ui.error ? (
      <div className="note note--danger" role="alert">
        <IconAlert />
        <div>
          {ui.error}
          <div className="note-actions"><Button variant="link" icon={<IconRefresh />} onClick={ui.retry}>ניסיון נוסף</Button></div>
        </div>
      </div>
    ) : null
  }

  return (
    <div className="return">
      {conflicts.map((field) => (
        <ConflictCard key={`${field.target}:${field.fb_field}`} field={field} ui={ui} />
      ))}

      {rows.length > 0 && (
        <ul className="return-list" aria-label="מה נכנס לכרטיס">
          {rows.map(({ field, kind }, index) => (
            <li
              key={`${field.target}:${field.fb_field}`}
              className={`return-row return-row--${kind === 'written' ? 'filled' : kind} ${ui.animate ? 'flow' : ''}`}
              style={{ '--i': index < 8 ? index : 8 } as CSSProperties}
            >
              <span className="return-row-mark" role="img" aria-label={kind === 'failed' ? 'לא נכתב' : kind === 'same' ? 'כבר היה בכרטיס' : 'נכתב לכרטיס'}>
                {kind === 'failed' ? <IconClose size={14} /> : <IconCheck size={14} />}
              </span>
              <span className="return-row-label">{field.label ?? field.fb_field}</span>
              <span className="return-row-value"><Value field={field} /></span>
            </li>
          ))}
        </ul>
      )}

      {same.length > 0 && written.length + failed.length > 0 && (
        <Button variant="link" onClick={() => setShowSame((value) => !value)} aria-expanded={showSame} style={{ justifySelf: 'start' }}>
          {showSame ? 'הסתרת הפרטים שלא השתנו' : same.length === 1 ? 'ועוד פרט אחד שכבר היה נכון בכרטיס' : `ועוד ${same.length} פרטים שכבר היו נכונים בכרטיס`}
        </Button>
      )}

      <Artifacts summary={summary} ui={ui} isRecordComponent={isRecordComponent} />

      {(summary.status === 'failed' || summary.status === 'partially_applied') && (
        <div className="note note--warn">
          <IconAlert />
          <div>
            {failed.length > 0 ? 'חלק מהשדות לא נכתבו לכרטיס. התשובות שמורות ב-Formy.' : 'משהו לא נוסף לכרטיס. התשובות שמורות ב-Formy.'}
            {ui.canUpdate && <div className="note-actions"><Button variant="link" icon={<IconRefresh />} onClick={ui.retry}>ניסיון נוסף</Button></div>}
          </div>
        </div>
      )}
    </div>
  )
}

function Value({ field }: { field: ReturnField }) {
  const text = field.display ?? (field.value === null ? '' : String(field.value))
  return /^[\s\d+\-().@a-zA-Z]/.test(text) && /[a-zA-Z@\d]/.test(text) && !/[\u0590-\u05FF]/.test(text) ? <Ltr>{text}</Ltr> : <>{text}</>
}

function ConflictCard({ field, ui }: { field: ReturnField; ui: ReturnUi }) {
  const [busy, setBusy] = useState<'update' | 'keep' | null>(null)
  // Both values stand as they are until a person chooses, and both choices
  // carry the same weight: the panel never leans toward overwriting the card.
  return (
    <div className="conflict enter" role="group" aria-label={`${field.label ?? field.fb_field}: הערך שבכרטיס שונה מהתשובה`}>
      <span className="conflict-label">{field.label ?? field.fb_field}</span>
      <dl className="conflict-values">
        <div>
          <dt>בכרטיס עכשיו</dt>
          <dd><Value field={{ ...field, display: field.old, value: field.old }} /></dd>
        </div>
        <div>
          <dt>בתשובה בטופס</dt>
          <dd><Value field={field} /></dd>
        </div>
      </dl>
      {ui.canUpdate ? (
        <div className="conflict-actions">
          <Button busy={busy === 'keep'} disabled={busy !== null} onClick={() => {
            setBusy('keep')
            ui.decide(field, 'keep').finally(() => setBusy(null))
          }}
          >
            להשאיר כמו בכרטיס
          </Button>
          <Button busy={busy === 'update'} disabled={busy !== null} onClick={() => {
            setBusy('update')
            ui.decide(field, 'update').finally(() => setBusy(null))
          }}
          >
            לעדכן לתשובה
          </Button>
        </div>
      ) : (
        <p className="t-meta">מי שיש לו הרשאה לעדכן {ui.objectLabel} יוכל להחליט.</p>
      )}
    </div>
  )
}

function Artifacts({ summary, ui, isRecordComponent }: { summary: ReturnSummary; ui: ReturnUi; isRecordComponent: boolean }) {
  const base = Math.min(summary.fields.length, 8)
  const note = noteLine(summary)
  return (
    <div className="return-end">
      <span
        className={`pdf-chip ${summary.file_status === 'attached' ? 'pdf-chip--attached' : ''} ${ui.animate ? 'flow' : ''}`}
        style={{ '--i': base } as CSSProperties}
      >
        <IconPdf size={14} />
        <span>{fileLine(summary, isRecordComponent)}</span>
      </span>
      {note && (
        <span className={`note-line ${ui.animate ? 'flow' : ''}`} style={{ '--i': base + 1 } as CSSProperties}>
          <IconNote size={14} />
          <span>{note}</span>
        </span>
      )}
    </div>
  )
}

function fileLine(summary: ReturnSummary, isRecordComponent: boolean): string {
  switch (summary.file_status) {
    case 'attached': return 'PDF חתום בקבצים של הכרטיס'
    case 'failed': return 'ה-PDF החתום לא נוסף לכרטיס; הוא שמור ב-Formy'
    case 'skipped': return 'PDF חתום שמור ב-Formy'
    default: return isRecordComponent ? 'מצרפים את ה-PDF החתום לכרטיס…' : 'PDF חתום שמור ב-Formy'
  }
}

function noteLine(summary: ReturnSummary): string | null {
  switch (summary.note_status) {
    case 'created': return 'נוספה הערה לכרטיס'
    case 'failed': return 'ההערה לא נוספה לכרטיס'
    case 'pending': return 'ההערה תתווסף עם העדכון'
    default: return null
  }
}

function FollowUpView({ followUp }: { followUp: FollowUp }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(Boolean(followUp.copied))

  useEffect(() => {
    if (followUp.kind === 'copy' && !followUp.copied) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [followUp])

  if (followUp.kind === 'qr') {
    return (
      <div className="qr enter">
        <div aria-hidden="true" dangerouslySetInnerHTML={{ __html: qrSvg(followUp.url) }} />
        <p className="t-meta" style={{ textAlign: 'center' }}>סרקו עם מצלמת הטלפון. הקישור אישי ללקוח הזה בלבד.</p>
      </div>
    )
  }

  if (followUp.kind === 'whatsapp_blocked') {
    return (
      <div className="note note--info enter">
        <IconExternal />
        <div>
          הדפדפן לא פתח את וואטסאפ אוטומטית.
          <div className="note-actions">
            <Button variant="link" onClick={() => { if (followUp.whatsappUrl) openNow(followUp.whatsappUrl) }}>פתיחת וואטסאפ</Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="stack enter">
      <div className="link-box">
        <input ref={inputRef} className="input" readOnly value={followUp.url} aria-label="הקישור האישי" onFocus={(event) => event.currentTarget.select()} />
        <Button icon={<IconCopy />} onClick={() => setCopied(copyText(followUp.url))}>{copied ? 'הועתק' : 'העתקה'}</Button>
      </div>
      <p className="t-meta">{copied ? 'הקישור הועתק. הדביקו אותו בהודעה ללקוח.' : 'הקישור מסומן. אפשר להעתיק עם Ctrl+C או ⌘C.'}</p>
    </div>
  )
}
