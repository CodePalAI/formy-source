import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, ApiError } from '../core/api'
import { cleanName } from '../core/card'
import { objectInfo } from '../core/objects'
import { openAfter } from '../core/open'
import { fieldNames, fieldsMeta, goToRecord, type FieldMeta, type FireberryUser } from '../core/sdk'
import { dateTime, dayMonth, relativeTime, shortDate } from '../core/time'
import type { BackgroundSync, MappingEntry, Member, RequestItem, State, Template } from '../core/types'
import { ConnectDock, PendingApproval } from '../features/Connect'
import { price, upgrade } from '../features/Plan'
import { Stop, Track } from '../features/Track'
import { statusChip, statusWord } from '../features/Trip'
import {
  FormyMark, IconAlert, IconCard, IconCheck, IconDoc, IconExternal, IconGrid, IconKey, IconRefresh, IconSync, IconUsers,
} from '../ui/icons'
import { Button, LiveRegion, Skeleton, TextField, announce } from '../ui/primitives'
import { useAccount, type Account } from './account'
import { beacon } from './telemetry'

/*
 * The Formy page: setup, the forms per object and their field mapping,
 * activity across customers, background sync, people, and the plan.
 */

export type Section = 'start' | 'forms' | 'activity' | 'sync' | 'people' | 'plan'

const SECTIONS: { id: Section; label: string; icon: ReactNode; manage?: boolean }[] = [
  { id: 'start', label: 'התחלה', icon: <IconCheck /> },
  { id: 'forms', label: 'טפסים ומיפוי', icon: <IconDoc /> },
  { id: 'activity', label: 'פעילות', icon: <IconGrid /> },
  { id: 'sync', label: 'סנכרון ברקע', icon: <IconSync />, manage: true },
  { id: 'people', label: 'משתמשים', icon: <IconUsers />, manage: true },
  { id: 'plan', label: 'מסלול', icon: <IconCard /> },
]

export function GlobalApp({ user }: { user: FireberryUser }) {
  const account = useAccount(user)
  const [section, setSection] = useState<Section>(() => (sessionStorage.getItem('formy:gp-section') as Section | null) ?? 'start')

  useEffect(() => {
    try { sessionStorage.setItem('formy:gp-section', section) } catch { /* remembered for this page only */ }
  }, [section])

  useEffect(() => { beacon(user.organizationId, 'global', 'panel_open') }, [user.organizationId])

  if (account.status === 'loading') return <Shell account={account}><div className="gp-main"><Skeleton width={320} height={20} /><Skeleton width="100%" height={180} style={{ marginBlockStart: 16 }} /></div></Shell>
  if (account.status === 'unavailable') return <Shell account={account}><Centered title="Formy לא זמין כרגע" body={account.message ?? 'הטפסים שכבר נשלחו ממשיכים לעבוד.'} /></Shell>
  if (account.status === 'error') return <Shell account={account}><Centered title="לא הצלחנו להתחבר ל-Formy" body={account.message ?? 'בדקו את החיבור ונסו שוב.'} action={<Button icon={<IconRefresh />} onClick={account.reload}>ניסיון נוסף</Button>} /></Shell>
  if (account.status === 'pending_approval') return <Shell account={account}><PendingApproval message={account.message} onCheck={account.reload} /></Shell>
  if (account.status === 'signed_out') {
    return (
      <Shell account={account}>
        <div className="gp-main">
          <section className="sheet connect-card">
            <div className="connect-card-intro">
              <FormyMark size={28} />
              <h2>טפסים חתומים שחוזרים ישר לכרטיס</h2>
              <p>שולחים מכרטיס לקוח או עסקה טופס שכבר מכיר את הלקוח. הלקוח ממלא רק מה שחסר וחותם בטלפון, והתשובות נכנסות לשדות הכרטיס. עם סנכרון ברקע נוספים לכרטיס גם ה-PDF החתום והערה בציר הזמן.</p>
            </div>
            <ConnectDock user={user} boot={account.boot} onConnected={account.connected} />
          </section>
        </div>
      </Shell>
    )
  }

  const state = account.state
  if (!state) return null
  return <ConnectedPage account={account} state={state} section={section} onSection={setSection} />
}

/** The Formy page once connected: the section list and the working column. */
export function ConnectedPage({ account, state, section, onSection }: { account: Account; state: State; section: Section; onSection: (section: Section) => void }) {
  const manage = Boolean(state.identity.can_manage)
  const visible = SECTIONS.filter((item) => !item.manage || manage)
  const counts: Partial<Record<Section, number>> = {
    activity: state.counts.open_returns,
    people: state.counts.pending_members,
  }

  return (
    <Shell account={account}>
      <div className="gp-layout">
        <nav className="gp-nav" aria-label="Formy">
          <ul>
            {visible.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="gp-nav-item"
                  aria-current={section === item.id ? 'page' : undefined}
                  onClick={() => onSection(item.id)}
                >
                  {item.icon}
                  <span>{item.label}</span>
                  {(counts[item.id] ?? 0) > 0 && <span className="gp-nav-count" aria-label={`${counts[item.id]} דורשים טיפול`}>{counts[item.id]}</span>}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <main className="gp-main" id="gp-main">
          {section === 'start' && <StartSection state={state} account={account} onGo={onSection} />}
          {section === 'forms' && <FormsSection account={account} state={state} />}
          {section === 'activity' && <ActivitySection />}
          {section === 'sync' && manage && <SyncSection state={state} account={account} />}
          {section === 'people' && manage && <PeopleSection state={state} account={account} />}
          {section === 'plan' && <PlanSection state={state} account={account} />}
        </main>
      </div>
    </Shell>
  )
}

function Shell({ account, children }: { account: Account; children: ReactNode }) {
  const workspace = account.state?.connection.workspace?.name
  const manage = Boolean(account.state?.identity.can_manage)
  return (
    <div className="gp" lang="he" dir="rtl">
      <header className="gp-header">
        <div className="gp-brand">
          <span className="gp-brand-mark" aria-hidden="true"><FormyMark size={22} /></span>
          <div>
            <h1>Formy</h1>
            <p>{workspace ? <>מחובר לסביבת העבודה <b>{workspace}</b></> : 'טפסים חתומים מתוך פיירברי'}</p>
          </div>
        </div>
        {account.status === 'connected' && manage && (
          <Button icon={<IconExternal />} onClick={() => { void openAfter(() => api.handoff('/home').then((r) => r.url)) }}>פתיחת Formy</Button>
        )}
      </header>
      {children}
      <LiveRegion />
    </div>
  )
}

function Centered({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="gp-main">
      <div className="quiet">
        <h2>{title}</h2>
        <p>{body}</p>
        {action}
      </div>
    </div>
  )
}

/** A section's heading; `id` is what the section's aria-labelledby names. */
function Head({ id, title, body, action }: { id: string; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="gp-section-head">
      <div>
        <h2 id={id}>{title}</h2>
        {body && <p>{body}</p>}
      </div>
      {action}
    </div>
  )
}

/* ---------- Start ---------- */

function StartSection({ state, account, onGo }: { state: State; account: Account; onGo: (section: Section) => void }) {
  const c = state.checklist
  const manage = state.identity.can_manage
  return (
    <section className="gp-section" aria-labelledby="start-title">
      <Head id="start-title" title="התחלה" body="חמישה צעדים, ושניים מהם קורים מעצמם בזמן העבודה." />
      <div className="sheet">
        <div className="sheet-body">
          <Track label="צעדי ההתחלה">
            <Stop level={3} index={0} state="done" segmentDone title="Formy מחובר לפיירברי" meta={state.connection.owner_name ? `חיבר: ${state.connection.owner_name}${state.connection.verified_at ? ` · ${shortDate(state.connection.verified_at)}` : ''}` : undefined} />
            <Stop
              level={3}
              index={1}
              state={c.templates > 0 ? 'done' : 'current'}
              segmentDone={c.first_send}
              title={c.templates === 1 ? 'טופס אחד מוכן לשליחה' : `${c.templates} טפסים מוכנים לשליחה`}
              meta="השלמת פרטים והסכמה, קליטת לקוח, והסכם התקשרות לעסקאות. כל אחד ממופה לשדות בפיירברי."
              actions={<Button variant="link" onClick={() => onGo('forms')}>לטפסים ולמיפוי</Button>}
            />
            <Stop
              level={3}
              index={2}
              state={c.first_send ? 'done' : 'current'}
              segmentDone={c.first_write_back}
              title="שליחה ראשונה מכרטיס"
              meta={c.first_send ? 'נשלח. מכאן כל שליחה היא שתי לחיצות.' : 'פתחו כרטיס לקוח, לחצו על Formy בתפריט הצד, ושלחו. אפשר קודם לשלוח לעצמכם לבדיקה.'}
            />
            <Stop
              level={3}
              index={3}
              state={c.first_write_back ? 'done' : c.first_send ? 'waiting' : 'ahead'}
              title="תשובה ראשונה חזרה לכרטיס"
              meta={c.first_write_back ? 'התשובות נכנסו לכרטיס.' : 'כשהלקוח ימלא ויחתום, התשובות ייכנסו לכרטיס.'}
            />
            <Stop
              level={3}
              index={4}
              state="ahead"
              title="מומלץ: Formy בעמוד הכרטיס"
              meta="כך המסמך החתום נשמר אוטומטית בקבצים של הכרטיס, וכל מי שפותח את הכרטיס רואה את הבקשות."
            >
              <ol className="steps">
                <li>פתחו כרטיס לקוח (ואחר כך גם כרטיס עסקה).</li>
                <li>בתפריט של העמוד בחרו "עריכת עמוד".</li>
                <li>הוסיפו את הרכיב Formy, ושמרו.</li>
              </ol>
            </Stop>
          </Track>
        </div>
      </div>

      {manage && !state.background_sync.connected && (
        <div className="sheet">
          <div className="sheet-body stack">
            <b className="t-strong">רוצים שהתשובות ייכנסו לכרטיס גם כשאף אחד לא מסתכל?</b>
            <p className="t-body" style={{ color: 'var(--fb-gray-8)' }}>
              בלי סנכרון ברקע, Formy מעדכן את הכרטיס כשמישהו פותח אותו עם Formy. עם מפתח API של פיירברי, העדכון קורה מיד.
            </p>
            <Button style={{ justifySelf: 'start' }} icon={<IconKey />} onClick={() => onGo('sync')}>לחיבור סנכרון ברקע</Button>
          </div>
        </div>
      )}

      {state.identity.is_owner && <DisconnectZone account={account} />}
    </section>
  )
}

function DisconnectZone({ account }: { account: Account }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <div className="danger-zone">
      <h3>ניתוק הארגון מ-Formy</h3>
      <p>כל מי שמחובר כאן ינותק, המפתח לסנכרון ברקע יימחק ורשימת הטפסים של פיירברי תתאפס. הטפסים וכל התשובות נשארים בסביבת העבודה ב-Formy.</p>
      {confirming ? (
        <div className="dock-row" style={{ justifyContent: 'flex-start', gap: 8 }}>
          <Button
            style={{ flex: 'none', ['--btn-bg' as string]: 'var(--fb-red)', ['--btn-edge' as string]: 'var(--fb-red)', ['--btn-ink' as string]: 'var(--fb-white)' }}
            busy={busy}
            onClick={() => {
              setBusy(true)
              api.disconnect().then(() => { announce('הארגון נותק מ-Formy'); void account.signOut() }).finally(() => setBusy(false))
            }}
          >
            כן, לנתק
          </Button>
          <Button variant="ghost" style={{ flex: 'none' }} onClick={() => setConfirming(false)}>ביטול</Button>
        </div>
      ) : (
        <Button variant="danger-link" onClick={() => setConfirming(true)}>ניתוק…</Button>
      )}
    </div>
  )
}

/* ---------- Forms and mapping ---------- */

function healthLine(template: Template): { text: string; tone: 'done' | 'warn' | 'bad' | 'muted' } {
  const mapped = (template.mapping?.entries ?? []).filter((entry) => entry.status !== 'fireberry_field_missing' && entry.status !== 'form_field_missing').length
  switch (template.mapping_health) {
    case 'ok': return { text: mapped === 1 ? 'שדה אחד ממופה' : `${mapped} שדות ממופים`, tone: 'done' }
    case 'warning': return { text: 'יש שדה שלא ממופה', tone: 'warn' }
    case 'broken': return { text: 'צריך לתקן את המיפוי', tone: 'bad' }
    default: return { text: 'המיפוי ייבדק בשימוש הראשון', tone: 'muted' }
  }
}

function FormsSection({ account, state }: { account: Account; state: State }) {
  const templates = account.templates ?? []
  const manage = state.identity.can_manage
  const [editing, setEditing] = useState<number | null>(null)
  const groups = [1, 4].map((type) => ({ type, info: objectInfo(type)!, items: templates.filter((t) => t.object_type === type) }))

  return (
    <section className="gp-section" aria-labelledby="forms-title">
      <Head
        id="forms-title"
        title="טפסים ומיפוי"
        body="כל טופס מחובר לשדות בכרטיס: מה שכבר ידוע לא יישאל שוב, ותשובות לשדות ריקים ייכנסו לכרטיס."
      />
      {groups.map(({ type, info, items }) => (
        <div className="sheet" key={type}>
          <div className="sheet-head">
            <h3>{type === 1 ? 'כרטיסי לקוחות' : 'כרטיסי עסקאות'}</h3>
            <span className="t-meta">{items.length === 1 ? 'טופס אחד' : `${items.length} טפסים`}</span>
          </div>
          {items.length === 0 ? (
            <div className="sheet-body t-meta">עוד אין טפסים ל{info.label === 'לקוח' ? 'לקוחות' : 'עסקאות'}.</div>
          ) : (
            <ul className="rows">
              {items.map((template) => {
                const health = healthLine(template)
                return (
                  <li key={template.id}>
                    <div className="row">
                      <div className="row-main">
                        <span className="row-title">{template.title}</span>
                        <span className="row-sub">
                          <span className={`chip ${health.tone === 'done' ? 'chip--done' : health.tone === 'warn' ? 'chip--warn' : health.tone === 'bad' ? 'chip--warn' : 'chip--muted'}`}>{health.text}</span>
                          <span>{template.last_used_at ? `נשלח לאחרונה ${relativeTime(template.last_used_at)}` : 'עוד לא נשלח'}</span>
                        </span>
                      </div>
                      <div className="row-actions">
                        {manage && (
                          <label className="toggle">
                            <input
                              type="checkbox"
                              aria-label={`הטופס ${template.title} פעיל`}
                              checked={template.enabled}
                              onChange={(event) => {
                                api.updateTemplate(template.id, { enabled: event.target.checked })
                                  .then((result) => { account.replaceTemplate(result.template); announce(result.template.enabled ? 'הטופס הופעל' : 'הטופס הושבת') })
                                  .catch(() => announce('לא הצלחנו לשמור. נסו שוב.'))
                              }}
                            />
                            <span className="toggle-track" aria-hidden="true" />
                            <span aria-hidden="true">{template.enabled ? 'פעיל' : 'כבוי'}</span>
                          </label>
                        )}
                        <Button
                          onClick={() => setEditing(editing === template.id ? null : template.id)}
                          aria-expanded={editing === template.id}
                          aria-label={`${manage ? 'מיפוי שדות' : 'צפייה במיפוי'}: ${template.title}`}
                        >
                          {manage ? 'מיפוי שדות' : 'צפייה במיפוי'}
                        </Button>
                        {manage && template.form?.slug && (
                          <Button
                            variant="ghost"
                            icon={<IconExternal />}
                            aria-label={`עריכה ב-Formy: ${template.title} (בלשונית חדשה)`}
                            onClick={() => { void openAfter(() => api.handoff(`/forms/${template.form!.slug}/edit`).then((r) => r.url)) }}
                          >
                            עריכה ב-Formy
                          </Button>
                        )}
                      </div>
                    </div>
                    {editing === template.id && (
                      <MappingEditor template={template} manage={manage} onSaved={(updated) => account.replaceTemplate(updated)} onClose={() => setEditing(null)} />
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      ))}
    </section>
  )
}

const SYSTEM_FIELDS = new Set([
  'createdby', 'createdon', 'modifiedby', 'modifiedon', 'deletedon', 'deletedby', 'statecode', 'duplicaterecordcode',
  'accountageindays', 'ownerid', 'lastconversation', 'lastactiondate', 'accountid', 'opportunityid',
])

function MappingEditor({ template, manage, onSaved, onClose }: { template: Template; manage: boolean; onSaved: (template: Template) => void; onClose: () => void }) {
  const [entries, setEntries] = useState<MappingEntry[]>(() => (template.mapping?.entries ?? []).map((entry) => ({ ...entry })))
  const [fields, setFields] = useState<Record<number, FieldMeta[]> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const objects = useMemo(() => Array.from(new Set([template.object_type, ...entries.map((entry) => (entry.target === 'account' ? 1 : template.object_type))])), [template.object_type, entries])
  const formFields = useMemo(() => new Map((template.form?.fields ?? []).map((field) => [field.id, field])), [template.form])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const result: Record<number, FieldMeta[]> = {}
      for (const object of objects) {
        const names = (await fieldNames(object)).filter((name) => !SYSTEM_FIELDS.has(name))
        result[object] = (await fieldsMeta(object, names)).filter((field) => !field.readonly && field.type !== 'lookUp' && field.type !== 'formula' && field.type !== 'summary')
      }
      if (!cancelled) setFields(result)
    })().catch(() => { if (!cancelled) setError('פיירברי לא החזיר את רשימת השדות. נסו שוב בעוד רגע.') })
    return () => { cancelled = true }
  }, [objects])

  const issues = new Map((template.mapping_issues ?? []).map((issue) => [issue.field, issue]))
  const update = (index: number, patch: Partial<MappingEntry>) => setEntries((list) => list.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)))

  const save = () => {
    setSaving(true)
    setError(null)
    const metadata: Record<number, FieldMeta[]> = {}
    for (const [object, list] of Object.entries(fields ?? {})) metadata[Number(object)] = list
    api.saveMapping(template.id, entries.map((entry) => ({
      field: entry.field,
      target: entry.target,
      fb_field: entry.fb_field,
      fb_type: entry.fb_type ?? null,
      when_known: entry.when_known,
      write_back: entry.write_back,
      required: Boolean(entry.required),
    })), fields ? metadata : undefined)
      .then((result) => { onSaved(result.template); announce('המיפוי נשמר'); onClose() })
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לשמור את המיפוי.'))
      .finally(() => setSaving(false))
  }

  return (
    <div className="sheet-body" style={{ background: 'var(--fb-gray-1)', borderBlockStart: '1px solid var(--fb-gray-3)' }}>
      {error && <div className="note note--danger" role="alert" style={{ marginBlockEnd: 12 }}><IconAlert /><div>{error}</div></div>}
      <div className="sheet" style={{ overflowX: 'auto' }}>
        <table className="mapping">
          <thead>
            <tr>
              <th scope="col">שדה בטופס</th>
              <th scope="col">שדה בפיירברי</th>
              <th scope="col">כשהערך כבר בכרטיס</th>
              <th scope="col">תשובה חוזרת לכרטיס</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry, index) => {
              const object = entry.target === 'account' ? 1 : template.object_type
              const options = fields?.[object] ?? null
              const issue = issues.get(entry.field)
              const formField = formFields.get(entry.field)
              return (
                <tr key={entry.field}>
                  <td>
                    <span className="mapping-field">
                      <b>{formField?.name ?? entry.field}</b>
                      {entry.target === 'account' && template.object_type !== 1 && <span className="t-meta">בכרטיס הלקוח של העסקה</span>}
                      {issue && <span className={`mapping-issue ${issue.severity === 'blocking' ? 'mapping-issue--blocking' : ''}`}>{issueText(issue.code)}</span>}
                    </span>
                  </td>
                  <td>
                    {options ? (
                      <select
                        aria-label={`שדה בפיירברי עבור ${formField?.name ?? entry.field}`}
                        value={entry.fb_field}
                        disabled={!manage}
                        onChange={(event) => {
                          const meta = options.find((field) => field.name === event.target.value)
                          update(index, { fb_field: event.target.value, fb_type: meta?.type, fb_label: meta?.label })
                        }}
                      >
                        {!options.some((field) => field.name === entry.fb_field) && <option value={entry.fb_field}>{entry.fb_label ?? entry.fb_field} (לא נמצא)</option>}
                        {options.map((field) => <option key={field.name} value={field.name}>{field.label} · {field.name}</option>)}
                      </select>
                    ) : <Skeleton width="100%" height={30} />}
                  </td>
                  <td>
                    <select aria-label={`כשהערך כבר בכרטיס: ${formField?.name ?? entry.field}`} value={entry.when_known} disabled={!manage} onChange={(event) => update(index, { when_known: event.target.value as MappingEntry['when_known'] })}>
                      <option value="hide">לא לשאול שוב</option>
                      <option value="confirm">להציג לאישור</option>
                      <option value="lock">להציג בלי אפשרות לשנות</option>
                    </select>
                  </td>
                  <td>
                    <select aria-label={`תשובה חוזרת לכרטיס: ${formField?.name ?? entry.field}`} value={entry.write_back} disabled={!manage || entry.when_known === 'lock'} onChange={(event) => update(index, { write_back: event.target.value as MappingEntry['write_back'] })}>
                      <option value="fill_empty">למלא אם השדה ריק</option>
                      <option value="never">לא לכתוב לכרטיס</option>
                    </select>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="t-meta" style={{ marginBlock: 10 }}>ערך שכבר בכרטיס ושונה מהתשובה לא נדרס: הוא מחכה לאישור של מי שפותח את הכרטיס.</p>
      <div className="dock-row" style={{ justifyContent: 'flex-start', gap: 8 }}>
        {manage && <Button variant="primary" busy={saving} disabled={!fields} style={{ flex: 'none' }} onClick={save}>שמירת המיפוי</Button>}
        <Button variant="ghost" style={{ flex: 'none' }} onClick={onClose}>סגירה</Button>
      </div>
    </div>
  )
}

function issueText(code: string): string {
  switch (code) {
    case 'fireberry_field_missing': return 'השדה הזה כבר לא קיים בפיירברי'
    case 'form_field_missing': return 'השדה נמחק מהטופס ב-Formy'
    case 'fireberry_field_readonly': return 'השדה בפיירברי לקריאה בלבד, אז התשובה לא תיכתב אליו'
    default: return 'כדאי לבדוק את השדה הזה'
  }
}

/* ---------- Activity ---------- */

const FILTERS: { id: '' | 'waiting' | 'needs_attention' | 'completed' | 'cancelled'; label: string }[] = [
  { id: '', label: 'הכול' },
  { id: 'waiting', label: 'ממתינים ללקוח' },
  { id: 'needs_attention', label: 'דורשים טיפול' },
  { id: 'completed', label: 'הושלמו' },
  { id: 'cancelled', label: 'בוטלו או פגו' },
]

function ActivitySection() {
  const [status, setStatus] = useState<(typeof FILTERS)[number]['id']>('')
  const [items, setItems] = useState<RequestItem[] | null>(null)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback((nextPage: number, reset: boolean) => {
    api.activity({ status, page: nextPage })
      .then((result) => {
        setError(null)
        setItems((list) => (reset ? result.requests : [...(list ?? []), ...result.requests]))
        setPage(result.page)
        setMore(result.has_more)
      })
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לטעון את הפעילות.'))
  }, [status])

  useEffect(() => {
    load(1, true)
  }, [load])

  return (
    <section className="gp-section" aria-labelledby="activity-title">
      <Head id="activity-title" title="פעילות" body="כל הטפסים שנשלחו מכרטיסים בפיירברי. לחיצה על שורה פותחת את הכרטיס." />
      <div className="filters" role="group" aria-label="סינון">
        {FILTERS.map((filter) => (
          <button
            key={filter.id || 'all'}
            type="button"
            className="filter"
            aria-pressed={status === filter.id}
            onClick={() => {
              if (filter.id === status) return
              setItems(null)
              setStatus(filter.id)
            }}
          >
            {filter.label}
          </button>
        ))}
      </div>
      {error && <div className="note note--danger" role="alert"><IconAlert /><div>{error}</div></div>}
      <div className="sheet">
        {items === null ? (
          <div className="sheet-body stack">{[0, 1, 2, 3].map((i) => <Skeleton key={i} width="100%" height={40} />)}</div>
        ) : items.length === 0 ? (
          <div className="sheet-body t-meta">{status ? 'אין כאן כלום כרגע.' : 'עוד לא נשלחו טפסים מכרטיסים. פתחו כרטיס לקוח ושלחו את הראשון.'}</div>
        ) : (
          <ul className="rows">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="row row--button"
                  onClick={() => { if (item.record.object_type && item.record.record_id) void goToRecord(item.record.object_type, item.record.record_id) }}
                >
                  <span className="row-main">
                    <span className="row-title">{item.record.label ? cleanName(item.record.label) : (item.recipient_name ?? 'כרטיס')}</span>
                    <span className="row-sub">
                      <span>{item.title}</span>
                      <span>{relativeTime(item.sent_at ?? item.created_at)}</span>
                      {item.sent_by && <span>נשלח על ידי {item.sent_by}</span>}
                      {item.is_test && <span className="chip chip--test">בדיקה</span>}
                    </span>
                  </span>
                  <span className={`chip ${statusChip(item)}`}>{statusWord(item)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {more && <Button style={{ marginBlockStart: 12 }} onClick={() => load(page + 1, false)}>עוד</Button>}
    </section>
  )
}

/* ---------- Background sync ---------- */

function SyncSection({ state, account }: { state: State; account: Account }) {
  const [sync, setSync] = useState<BackgroundSync>(state.background_sync)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connect = () => {
    setBusy(true)
    setError(null)
    api.connectToken(token.trim())
      .then((result) => { setSync(result.background_sync); setToken(''); announce('הסנכרון ברקע מחובר'); void account.refreshState() })
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לחבר את המפתח.'))
      .finally(() => setBusy(false))
  }

  return (
    <section className="gp-section" aria-labelledby="sync-title">
      <Head
        id="sync-title"
        title="סנכרון ברקע"
        body="בלי סנכרון ברקע, התשובות נכנסות לכרטיס כשמישהו פותח אותו עם Formy. עם מפתח API של פיירברי, Formy מעדכן את הכרטיס, מצרף את ה-PDF ומוסיף הערה בציר הזמן מיד, גם כשאף אחד לא מסתכל."
      />
      <div className="sheet">
        <div className="sheet-head">
          <h3>{sync.connected ? 'מחובר' : sync.status === 'invalid' ? 'המפתח הפסיק לעבוד' : 'לא מחובר'}</h3>
          <span className={`chip ${sync.connected ? 'chip--done' : sync.status === 'invalid' ? 'chip--warn' : 'chip--muted'}`}>
            {sync.connected ? 'פעיל' : sync.status === 'invalid' ? 'צריך מפתח חדש' : 'כבוי'}
          </span>
        </div>
        <div className="sheet-body stack">
          {sync.connected ? (
            <>
              <dl className="kv">
                <dt>המפתח של</dt><dd>{sync.owner_name ?? '—'}</dd>
                <dt>חובר</dt><dd>{dateTime(sync.verified_at)}</dd>
                <dt>שימוש אחרון</dt><dd>{sync.last_used_at ? relativeTime(sync.last_used_at) : 'עוד לא'}</dd>
              </dl>
              <p className="t-meta">העדכונים בכרטיסים נכתבים בשם בעל המפתח, עם ההרשאות שלו בפיירברי.</p>
              <Button
                variant="danger-link"
                busy={busy}
                style={{ justifySelf: 'start' }}
                onClick={() => {
                  setBusy(true)
                  api.disconnectToken().then((result) => { setSync(result.background_sync); announce('הסנכרון ברקע נותק'); void account.refreshState() }).finally(() => setBusy(false))
                }}
              >
                ניתוק הסנכרון ברקע
              </Button>
            </>
          ) : (
            <form className="stack" onSubmit={(event) => { event.preventDefault(); if (token.trim().length >= 20) connect() }}>
              {sync.status === 'invalid' && sync.last_error_code && (
                <div className="note note--warn"><IconAlert /><div>פיירברי דחה את המפתח הקודם. הדביקו מפתח חדש.</div></div>
              )}
              <TextField
                label="מפתח API של פיירברי"
                type="password"
                ltr
                autoComplete="off"
                spellCheck={false}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                error={error}
                hint="מעתיקים אותו מהפרופיל שלכם בפיירברי. הוא נשמר מוצפן ב-Formy, ולא מוצג שוב לאף אחד."
              />
              <Button type="submit" variant="primary" busy={busy} disabled={token.trim().length < 20} style={{ justifySelf: 'start' }} icon={<IconKey />}>
                חיבור
              </Button>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}

/* ---------- People ---------- */

const ROLE: Record<Member['role'], string> = { owner: 'בעלות על החיבור', editor: 'עריכת טפסים ושליחה', sender: 'שליחה מכרטיסים' }

function PeopleSection({ state, account }: { state: State; account: Account }) {
  const [members, setMembers] = useState<Member[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    api.members().then((result) => setMembers(result.members)).catch(() => setError('לא הצלחנו לטעון את רשימת המשתמשים.'))
  }, [])

  useEffect(() => { load() }, [load])

  const act = (member: Member, action: 'approve' | 'revoke') => {
    const call = action === 'approve' ? api.approveMember(member.id) : api.revokeMember(member.id)
    call.then(() => { announce(action === 'approve' ? `הגישה של ${member.name} אושרה` : `הגישה של ${member.name} הוסרה`); load(); void account.refreshState() })
      .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לשמור.'))
  }

  return (
    <section className="gp-section" aria-labelledby="people-title">
      <Head id="people-title" title="משתמשים" body="מי שרק שולח טפסים מכרטיסים לא תופס מושב ב-Formy. כל שליחה נרשמת עם שם השולח." />
      {error && <div className="note note--danger" role="alert"><IconAlert /><div>{error}</div></div>}
      <div className="sheet">
        {members === null ? (
          <div className="sheet-body stack">{[0, 1, 2].map((i) => <Skeleton key={i} width="100%" height={40} />)}</div>
        ) : (
          <ul className="rows">
            {members.map((member) => (
              <li key={member.id}>
                <div className="row">
                  <div className="row-main">
                    <span className="row-title">{member.name}</span>
                    <span className="row-sub">
                      <bdi dir="ltr">{member.email}</bdi>
                      <span>{ROLE[member.role]}</span>
                      {member.last_seen_at && <span>פעילות אחרונה: {relativeTime(member.last_seen_at)}</span>}
                    </span>
                  </div>
                  <div className="row-actions">
                    {member.status === 'pending_approval' && <span className="chip chip--warn">ממתין לאישור</span>}
                    {member.status === 'revoked' && <span className="chip chip--muted">ללא גישה</span>}
                    {member.status === 'pending_approval' && <Button variant="primary" onClick={() => act(member, 'approve')}>אישור</Button>}
                    {member.role !== 'owner' && member.status !== 'revoked' && member.id !== state.identity.id && (
                      <Button variant="danger-link" onClick={() => act(member, 'revoke')}>{member.status === 'pending_approval' ? 'דחייה' : 'הסרת גישה'}</Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/* ---------- Plan ---------- */

function PlanSection({ state }: { state: State; account: Account }) {
  const e = state.entitlement
  const manage = state.identity.can_manage
  const monthly = price(e.price.monthly)
  const yearly = price(e.price.yearly_monthly)
  const used = e.plan.signed_used
  const limit = e.plan.signed_limit
  const resets = e.plan.signed_resets_at ? dayMonth(e.plan.signed_resets_at) : null
  const smsMeter = Boolean(e.sms_available && e.trial && e.trial.sms_allowance > 0)
  const title = e.state === 'trial' ? `ניסיון ${e.price.plan}` : e.state === 'active' ? `מסלול ${e.plan.name}` : e.state === 'locked' ? 'השליחה מחכה לשדרוג' : 'לפני הניסיון'

  return (
    <section className="gp-section" aria-labelledby="plan-title">
      <Head id="plan-title" title="מסלול" body={`Formy for Fireberry כלול ב-${e.price.plan} ומעלה. החיוב ב-Formy, לא בפיירברי.`} />
      <div className="sheet">
        <div className="sheet-head">
          <h3>{title}</h3>
          {e.state === 'trial' && e.trial && <span className="chip chip--opened">{e.trial.days_left === 1 ? 'נשאר יום אחד' : `נשארו ${e.trial.days_left} ימים`}</span>}
          {e.state === 'locked' && <span className="chip chip--warn">שליחה מושהית</span>}
        </div>
        <div className="sheet-body stack" style={{ gap: 18 }}>
          {e.state === 'pre_trial' && (
            <p className="t-body">14 ימי הניסיון מתחילים בשליחה הראשונה ללקוח, בלי כרטיס אשראי. עד אז בדיקות (QR ושליחה לעצמכם) הן בחינם: {e.tests.used} מתוך {e.tests.cap}.</p>
          )}
          {e.state === 'locked' && (
            <p className="t-body">טפסים שכבר נשלחו ממשיכים לעבוד, התשובות ממשיכות להיכנס לכרטיסים, וההיסטוריה נשארת. רק שליחה חדשה מחכה לשדרוג.</p>
          )}
          {limit === null && e.state === 'active' && (
            <p className="t-body">
              מסמכים חתומים בלי הגבלה.{used > 0 ? ` מתחילת תקופת החיוב ${used === 1 ? 'נחתם מסמך אחד' : `נחתמו ${used}`}.` : ''}
            </p>
          )}
          {(limit !== null || smsMeter) && (
            <div className="stats">
              {limit !== null && (
                <div className="meter">
                  <div className="meter-label"><span>מסמכים חתומים</span><b>{used} מתוך {limit}</b></div>
                  <div className="meter-bar" data-tone={used >= limit * 0.9 ? 'warn' : undefined} role="img" aria-label={`${used} מתוך ${limit}`}>
                    <span style={{ inlineSize: `${Math.min(100, Math.round((used / Math.max(1, limit)) * 100))}%` }} />
                  </div>
                  {resets && <span className="t-meta">הספירה מתחילה מחדש ב-{resets}</span>}
                </div>
              )}
              {smsMeter && e.trial && (
                <div className="meter">
                  <div className="meter-label"><span>SMS בניסיון</span><b>{e.trial.sms_used} מתוך {e.trial.sms_allowance}</b></div>
                  <div className="meter-bar" data-tone={e.trial.sms_used >= e.trial.sms_allowance ? 'warn' : undefined} role="img" aria-label={`${e.trial.sms_used} מתוך ${e.trial.sms_allowance}`}>
                    <span style={{ inlineSize: `${Math.min(100, Math.round((e.trial.sms_used / Math.max(1, e.trial.sms_allowance)) * 100))}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}
          {(monthly || yearly) && e.state !== 'active' && (
            <p className="t-body">{e.price.plan}: {monthly ? `${monthly} לחודש` : ''}{monthly && yearly ? ', או ' : ''}{yearly ? `${yearly} לחודש בתשלום שנתי` : ''}.</p>
          )}
          {manage ? (
            <Button variant={e.state === 'active' ? 'default' : 'primary'} icon={<IconExternal />} style={{ justifySelf: 'start' }} onClick={() => { void upgrade() }}>
              {e.state === 'active' ? 'ניהול המסלול ב-Formy' : `שדרוג ל-${e.price.plan}`}
            </Button>
          ) : (
            <p className="t-meta">מי שמנהל את Formy בארגון יכול לשדרג מכאן.</p>
          )}
        </div>
      </div>
    </section>
  )
}
