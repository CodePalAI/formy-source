import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError } from '../core/api'
import { aheadCardLine, cleanName, contactOf } from '../core/card'
import { COMPONENT } from '../core/env'
import { objectInfo, SUPPORTED_OBJECTS } from '../core/objects'
import { recommend } from '../core/recommend'
import { canUpdate, contextRecordRef, goToRecord, HostError, navigation, onNavigation, type FireberryUser, type NavigationState } from '../core/sdk'
import { relativeTime } from '../core/time'
import type { Entitlement, RequestItem, ReturnField, SendResult, Template } from '../core/types'
import { ComposeStation, key } from '../features/Compose'
import { ConnectDock, PendingApproval } from '../features/Connect'
import { PanelHeader } from '../features/PanelHeader'
import { TrialRecap } from '../features/Plan'
import { SendDock, type FollowUp } from '../features/SendDock'
import { Stop, Track } from '../features/Track'
import { statusChip, statusWord, Trip, type ReturnUi } from '../features/Trip'
import { FormyMark, IconMore, IconPlus, IconRefresh, IconUser } from '../ui/icons'
import { Button, Dock, LiveRegion, MenuButton, PanelBody, Skeleton, announce } from '../ui/primitives'
import { useAccount, type Account } from './account'
import { checkTemplate, isInFlight, needsCheck, useCard } from './card'
import { beacon } from './telemetry'
import { applyInApp, attachPendingFile, decideConflict, needsPermission, previewReturn } from './writeback'

/*
 * The side panel and the record component share this app. The side panel
 * follows Fireberry's navigation (it is record-aware); the record component
 * is fixed to the card it sits on and also attaches the signed PDF there.
 */

interface Props {
  user: FireberryUser
  open: boolean
  /** When the person first opened Formy; the clock for the first preview. */
  openedAt: number
}

/** Why a card update did not happen, in words; a development build names its sample-only rule. */
function writeFailureMessage(error: unknown): string {
  if (error instanceof HostError && error.code === 'sample_only') return 'בגרסת הפיתוח אפשר לעדכן רק רשומות שמסומנות (דוגמה).'
  return 'לא הצלחנו לעדכן את הכרטיס. נסו שוב.'
}

export function PanelApp({ user, open, openedAt }: Props) {
  const surface = COMPONENT === 'record' ? 'record' : 'side'
  const account = useAccount(user)
  const [nav, setNav] = useState<NavigationState | null>(() => {
    if (surface !== 'record') return null
    const ref = contextRecordRef()
    return { kind: 'record', objectType: ref.type, recordId: ref.id }
  })

  useEffect(() => {
    if (surface === 'record') return
    let cancelled = false
    navigation().then((state) => { if (!cancelled) setNav(state) }).catch(() => { if (!cancelled) setNav({ kind: 'other', objectType: null, recordId: null }) })
    const off = onNavigation((state) => setNav(state))
    return () => {
      cancelled = true
      off()
    }
  }, [surface])

  useEffect(() => {
    if (open) beacon(user.organizationId, surface, 'panel_open')
  }, [open, surface, user.organizationId])

  const body = (() => {
    if (account.status === 'loading' || nav === null) return <LoadingTrack />
    if (account.status === 'unavailable') return <Quiet title="Formy לא זמין כרגע" body={account.message ?? 'הטפסים שכבר נשלחו ממשיכים לעבוד.'} />
    if (account.status === 'error') return <Quiet title="לא הצלחנו להתחבר ל-Formy" body={account.message ?? 'בדקו את החיבור ונסו שוב.'} action={<Button icon={<IconRefresh />} onClick={account.reload}>ניסיון נוסף</Button>} />
    if (account.status === 'pending_approval') return <PendingApproval message={account.message} onCheck={account.reload} />
    if (nav.kind !== 'record' || !nav.objectType || !nav.recordId) return <NotOnCard account={account} />
    if (!(SUPPORTED_OBJECTS as readonly number[]).includes(nav.objectType)) {
      return <Quiet title="כרגע Formy עובד בכרטיסי לקוחות ועסקאות" body="פתחו כרטיס לקוח או עסקה כדי לשלוח ממנו טופס." />
    }
    return (
      <CardView
        key={`${nav.objectType}:${nav.recordId}`}
        user={user}
        account={account}
        objectType={nav.objectType}
        recordId={nav.recordId}
        surface={surface}
        active={open}
        openedAt={openedAt}
      />
    )
  })()

  return (
    <div className={`panel ${surface === 'record' ? 'panel--record' : ''}`} lang="he" dir="rtl">
      {body}
      <LiveRegion />
    </div>
  )
}

/* ---------- Header ---------- */

function Header({ title, sub, objectType, account, lead }: { title: string | null; sub?: string | null; objectType: number | null; account: Account; lead?: string }) {
  return (
    <PanelHeader
      title={title}
      sub={sub}
      objectType={objectType}
      lead={lead ?? account.state?.connection.workspace?.name}
      menu={<HeaderMenu account={account} />}
    />
  )
}

function HeaderMenu({ account }: { account: Account }) {
  if (account.status !== 'connected') return <span style={{ inlineSize: 32 }} aria-hidden="true" />
  const name = account.identity?.name
  return (
    <MenuButton
      label="Formy"
      items={[
        { id: 'who', label: name ? `מחוברים כ${name}` : 'מחוברים ל-Formy', description: account.state?.connection.workspace?.name, icon: <FormyMark size={16} />, disabled: true, onSelect: () => undefined },
        { id: 'refresh', label: 'רענון', icon: <IconRefresh />, separatorBefore: true, onSelect: () => account.reload() },
        { id: 'signout', label: 'התנתקות מ-Formy בדפדפן הזה', icon: <IconUser />, onSelect: () => { void account.signOut() } },
      ]}
      trigger={({ toggle, ref, open: _open, ...aria }) => (
        <button ref={ref} type="button" className="btn btn--ghost btn--icon" onClick={toggle} aria-label="תפריט Formy" {...aria}>
          <IconMore />
        </button>
      )}
    />
  )
}

/* ---------- One card ---------- */

function CardView({ user, account, objectType, recordId, surface, active, openedAt }: {
  user: FireberryUser
  account: Account
  objectType: number
  recordId: string
  surface: 'side' | 'record'
  active: boolean
  openedAt: number
}) {
  const info = objectInfo(objectType)!
  const connected = account.status === 'connected'
  const allTemplates = useMemo(() => (connected ? account.templates ?? [] : account.boot?.starters ?? []), [connected, account.templates, account.boot])
  const templates = useMemo(() => allTemplates.filter((t) => t.object_type === objectType && t.enabled && t.form), [allTemplates, objectType])
  const card = useCard({ objectType, recordId, templates, connected, active })
  const { snapshot, requests } = card
  const entitlement: Entitlement | null = card.entitlement ?? account.state?.entitlement ?? null
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [composing, setComposing] = useState<boolean | null>(null)
  const [followUps, setFollowUps] = useState<Record<string, FollowUp>>({})
  const [returnState, setReturnState] = useState<Record<number, { applying?: boolean; noPermission?: boolean; error?: string | null; animate?: boolean; preview?: ReturnField[] }>>({})
  const attempted = useRef(new Set<number>())
  // Where keyboard focus goes after the view changes under it (WCAG 2.4.3).
  const pendingFocus = useRef<'trip' | 'compose' | 'send' | null>(null)
  const tripHeadRef = useRef<HTMLDivElement>(null)
  const composeRef = useRef<HTMLDivElement>(null)
  const [recapDismissed, setRecapDismissed] = useState(() => recapSeen(user.organizationId, entitlement))
  const previewed = useRef(false)

  // Mapping checked against this organization's live fields, the first time.
  useEffect(() => {
    if (!connected) return
    for (const template of templates) {
      if (!needsCheck(template)) continue
      void checkTemplate(template).then((updated) => { if (updated) account.replaceTemplate(updated) })
    }
  }, [connected, templates, account])

  const recommendation = useMemo(
    () => (snapshot ? recommend(templates, snapshot, requests, snapshot.status ?? undefined) : null),
    [templates, snapshot, requests],
  )
  const selected: Template | null = templates.find((t) => key(t) === selectedKey) ?? recommendation?.template ?? templates[0] ?? null
  const reason = selectedKey && recommendation && key(recommendation.template) !== selectedKey ? 'נבחר ידנית' : recommendation?.reason ?? ''

  const visible = requests.filter((item) => item.status !== 'cancelled' || item.id === focusId)
  const current = (focusId ? requests.find((item) => item.id === focusId) : null) ?? pickCurrent(visible)
  const showCompose = composing ?? !current
  const earlier = visible.filter((item) => item.id !== current?.id || showCompose)

  // Time to the first preview with the customer's own details.
  useEffect(() => {
    if (previewed.current || !snapshot || !selected || !showCompose) return
    previewed.current = true
    beacon(user.organizationId, surface, 'time_to_first_preview', Math.round(performance.now() - openedAt))
  }, [snapshot, selected, showCompose, openedAt, surface, user.organizationId])

  const canUpdateObject = useCallback((type: number) => canUpdate(type), [])

  // The return: write what came back into this card, as the person looking at it.
  useEffect(() => {
    if (!connected || !active) return
    for (const item of requests) {
      const ret = item.return
      if (!ret) continue
      if (ret.status === 'preview') {
        if (attempted.current.has(ret.id)) continue
        attempted.current.add(ret.id)
        void previewReturn(ret).then((fields) => {
          setReturnState((s) => ({ ...s, [ret.id]: { preview: fields, animate: true } }))
        })
        continue
      }
      if (item.is_test) continue
      if (ret.status === 'pending' && !attempted.current.has(ret.id)) {
        if (needsPermission(ret, canUpdateObject)) {
          setReturnState((s) => ({ ...s, [ret.id]: { ...s[ret.id], noPermission: true } }))
          continue
        }
        attempted.current.add(ret.id)
        setReturnState((s) => ({ ...s, [ret.id]: { applying: true } }))
        setFocusId((id) => id ?? item.id)
        setComposing(false)
        void applyInApp(item, { canUpdate: canUpdateObject, canAttachFiles: surface === 'record' }).then((outcome) => {
          if (outcome.kind === 'applied') {
            card.replaceRequest({ ...item, return: outcome.summary })
            setReturnState((s) => ({ ...s, [ret.id]: { animate: true } }))
            announce(returnAnnouncement(item, outcome.summary.filled, outcome.summary.open_conflicts))
            void card.reloadCard()
          } else if (outcome.kind === 'no_permission') {
            setReturnState((s) => ({ ...s, [ret.id]: { noPermission: true } }))
          } else if (outcome.kind === 'failed') {
            setReturnState((s) => ({ ...s, [ret.id]: { error: outcome.message } }))
          } else {
            setReturnState((s) => ({ ...s, [ret.id]: {} }))
            void card.reloadRequests()
          }
        })
      } else if (surface === 'record' && ret.file_status === 'pending' && ret.applied_at && !attempted.current.has(-ret.id)) {
        attempted.current.add(-ret.id)
        void attachPendingFile(ret).then((summary) => {
          if (summary) card.replaceRequest({ ...item, return: summary })
        })
      }
    }
  }, [connected, active, requests, surface, card, canUpdateObject])

  const onSent = useCallback((result: SendResult, followUp: FollowUp | null) => {
    card.addRequest(result.fill_link)
    card.setEntitlement(result.entitlement)
    if (followUp) setFollowUps((map) => ({ ...map, [result.fill_link.id]: followUp }))
    setFocusId(result.fill_link.id)
    setComposing(false)
    pendingFocus.current = 'trip'
    if (result.trial_started) void account.refreshState()
  }, [card, account])

  useEffect(() => {
    if (pendingFocus.current === 'trip' && tripHeadRef.current) {
      tripHeadRef.current.focus()
      pendingFocus.current = null
    } else if (pendingFocus.current === 'compose' && composeRef.current) {
      const heading = composeRef.current.querySelector<HTMLElement>('h2')
      if (heading) {
        heading.tabIndex = -1
        heading.focus()
      }
      pendingFocus.current = null
    }
  })

  const takeSendFocus = useCallback(() => {
    if (pendingFocus.current !== 'send') return false
    pendingFocus.current = null
    return true
  }, [])

  const returnUi = (item: RequestItem): ReturnUi => {
    const ret = item.return
    const state = ret ? returnState[ret.id] ?? {} : {}
    return {
      preview: state.preview ?? null,
      applying: Boolean(state.applying),
      noPermission: Boolean(state.noPermission),
      error: state.error ?? null,
      animate: Boolean(state.animate),
      canUpdate: ret ? !needsPermission({ ...ret, fields: ret.fields.map((f) => ({ ...f, action: 'pending' })) }, canUpdateObject) : canUpdate(objectType),
      objectLabel: objectType === 4 ? 'עסקאות' : 'לקוחות',
      retry: () => {
        if (!ret) return
        attempted.current.delete(ret.id)
        setReturnState((s) => ({ ...s, [ret.id]: {} }))
        void card.reloadRequests()
      },
      decide: async (field: ReturnField, decision: 'update' | 'keep') => {
        if (!ret) return
        try {
          const summary = await decideConflict(ret, field, decision, { canUpdate: canUpdateObject, canAttachFiles: false })
          card.replaceRequest({ ...item, return: summary })
          announce(decision === 'update' ? `${field.label ?? field.fb_field} עודכן בכרטיס` : `${field.label ?? field.fb_field} נשאר כמו שהיה`)
          if (decision === 'update') void card.reloadCard()
        } catch (error) {
          setReturnState((s) => ({ ...s, [ret.id]: { ...s[ret.id], error: error instanceof ApiError ? error.message : writeFailureMessage(error) } }))
        }
      },
    }
  }

  const sub = snapshot?.status ?? null
  const usage = account.state?.usage
  const showRecap = connected && entitlement?.state === 'trial' && (entitlement.trial?.day ?? 0) >= 10 && !recapDismissed

  return (
    <>
      {surface === 'record' ? (
        // On the card itself the name is already on screen: a slim Formy bar instead.
        <Header title="Formy" lead={`טפסים חתומים ל${info.card}`} objectType={null} account={account} />
      ) : (
        <Header title={snapshot?.label || (card.cardError ? info.label : null)} sub={sub} objectType={objectType} account={account} />
      )}
      <PanelBody busy={card.loading}>
        {showRecap && entitlement && (
          <TrialRecap
            entitlement={entitlement}
            sent={usage?.sent ?? 0}
            completed={usage?.completed ?? 0}
            identity={account.identity}
            onDismiss={() => { markRecapSeen(user.organizationId, entitlement); setRecapDismissed(true) }}
          />
        )}

        {card.cardError && (
          <div className="section-pad" style={{ paddingBlockStart: 12 }}>
            <div className="note note--danger" role="alert">
              <IconRefresh />
              <div>
                פיירברי לא ענה כשביקשנו את פרטי הכרטיס.
                <div className="note-actions"><Button variant="link" onClick={() => { void card.reloadCard() }}>ניסיון נוסף</Button></div>
              </div>
            </div>
          </div>
        )}

        {card.requestsError && (
          <div className="section-pad" style={{ paddingBlockStart: 12 }}>
            <div className="note note--warn" role="status">
              <IconRefresh />
              <div>
                {card.requestsError}
                <div className="note-actions"><Button variant="link" onClick={() => { void card.reloadRequests() }}>ניסיון נוסף</Button></div>
              </div>
            </div>
          </div>
        )}

        {showCompose ? (
          selected ? (
            <div ref={composeRef}>
            <Track label="שליחת טופס מהכרטיס">
              <Stop index={0} state="current" title="שליחה" meta={current ? 'טופס חדש מהכרטיס' : info.label === 'לקוח' ? 'מומלץ ללקוח הזה' : 'מומלץ לעסקה הזו'}>
                <ComposeStation
                  template={selected}
                  reason={reason}
                  templates={templates}
                  onSelect={(template) => setSelectedKey(key(template))}
                  snapshot={snapshot}
                  recipientName={snapshot ? contactOf(selected, snapshot).name || null : null}
                  senderName={account.identity?.name ?? user.fullName}
                  canManage={Boolean(account.identity?.can_manage)}
                />
              </Stop>
              <Stop compact index={1} state="ahead" title="נפתח" meta="יופיע כאן כשהקישור נפתח" />
              <Stop compact index={2} state="ahead" title="מולא ונחתם" meta="נשמר ב-Formy עם תיעוד מלא" />
              <Stop compact index={3} state="ahead" title="בכרטיס" meta={snapshot ? aheadCardLine(selected, snapshot) : undefined} />
            </Track>
            </div>
          ) : (
            <Quiet title="אין עדיין טופס לכרטיסים מהסוג הזה" body={account.identity?.can_manage ? 'אפשר להפעיל טופס בעמוד Formy בפיירברי.' : 'מי שמנהל את Formy בארגון יכול להפעיל טופס בעמוד Formy.'} />
          )
        ) : current ? (
          <>
            <div className="section-pad" style={{ paddingBlockStart: 14 }}>
              <div className="trip-head" ref={tripHeadRef} tabIndex={-1} aria-label={`${current.title}, ${statusWord(current)}`}>
                <div className="trip-title">
                  <b>{current.title}</b>
                  <span>{current.recipient_name ? `אל ${cleanName(current.recipient_name)}` : 'קישור אישי'}</span>
                </div>
                <span className={`chip ${statusChip(current)}`}>{statusWord(current)}</span>
              </div>
            </div>
            <Trip
              item={current}
              followUp={followUps[current.id] ?? null}
              isRecordComponent={surface === 'record'}
              returnUi={returnUi(current)}
              onCancel={async () => {
                const result = await api.cancel(current.id)
                card.replaceRequest(result.fill_link)
                announce('הבקשה בוטלה')
              }}
              onRemind={async () => {
                try {
                  const result = await api.remind(current.id)
                  card.replaceRequest(result.fill_link)
                  announce(current.channel === 'email' ? 'שלחנו תזכורת במייל' : 'קישור חדש מוכן')
                  return result.url
                } catch {
                  announce('לא הצלחנו להכין תזכורת')
                  return null
                }
              }}
            />
          </>
        ) : null}

        {earlier.length > 0 && (
          <section className="history" aria-labelledby="history-title">
            <h2 id="history-title" className="history-title">{showCompose ? 'נשלחו מהכרטיס' : 'בקשות קודמות בכרטיס'}</h2>
            <ul>
              {earlier.slice(0, 12).map((item, index) => (
                <li key={item.id} className="enter" style={{ ['--i' as string]: Math.min(index, 6) }}>
                  <button type="button" className="history-item" onClick={() => { setFocusId(item.id); setComposing(false) }}>
                    <b>{item.title}</b>
                    <span className={`chip ${statusChip(item)}`}>{statusWord(item)}</span>
                    <span className="meta">{relativeTime(item.sent_at ?? item.created_at)}{item.sent_by ? ` · ${item.sent_by}` : ''}{item.is_test ? ' · בדיקה' : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </PanelBody>

      {showCompose && selected ? (
        connected && account.identity ? (
          snapshot ? (
            <SendDock
              key={dockKey(selected, snapshot)}
              takeFocus={takeSendFocus}
              template={selected}
              snapshot={snapshot}
              objectType={objectType}
              recordId={recordId}
              entitlement={entitlement}
              boot={account.boot}
              identity={account.identity}
              onSent={onSent}
              onEntitlement={card.setEntitlement}
            />
          ) : <DockSkeleton />
        ) : (
          <ConnectDock
            user={user}
            boot={account.boot}
            onConnected={(result) => {
              // Signing in replaces the dock under the person's focus: continue on the send button.
              pendingFocus.current = 'send'
              account.connected(result)
            }}
          />
        )
      ) : (
        !showCompose && connected && templates.length > 0 && (
          <Dock label="שליחה">
            <Button icon={<IconPlus />} block size="lg" onClick={() => { pendingFocus.current = 'compose'; setComposing(true); setFocusId(null) }}>
              שליחת טופס נוסף מהכרטיס
            </Button>
          </Dock>
        )
      )}
    </>
  )
}

/** A fresh dock for another form or when the card's contact details change. */
function dockKey(template: Template, snapshot: NonNullable<ReturnType<typeof useCard>['snapshot']>): string {
  const contact = contactOf(template, snapshot)
  return `${key(template)}|${contact.name}|${contact.phone ?? ''}|${contact.email ?? ''}`
}

function pickCurrent(requests: RequestItem[]): RequestItem | null {
  const live = requests.filter((item) => !item.is_test && item.status !== 'cancelled' && item.status !== 'expired')
  const waiting = live.find((item) => isInFlight(item) || item.return?.status === 'needs_approval')
  if (waiting) return waiting
  const recent = live.find((item) => item.status === 'completed' && item.completed_at && Date.now() - new Date(item.completed_at).getTime() < 24 * 3600 * 1000)
  return recent ?? null
}

function returnAnnouncement(item: RequestItem, filled: number, conflicts: number): string {
  const who = item.recipient_name ? cleanName(item.recipient_name) : 'הלקוח'
  const parts = [`הטופס של ${who} חזר מלא וחתום.`]
  if (filled > 0) parts.push(filled === 1 ? 'פרט אחד נוסף לכרטיס.' : `${filled} פרטים נוספו לכרטיס.`)
  if (conflicts > 0) parts.push(conflicts === 1 ? 'פרט אחד מחכה להחלטה שלכם.' : `${conflicts} פרטים מחכים להחלטה שלכם.`)
  return parts.join(' ')
}

function recapKey(org: string, entitlement: Entitlement | null): string | null {
  const day = entitlement?.trial?.day ?? 0
  if (day < 10) return null
  return `formy:recap:${org}:${day >= 13 ? 13 : 10}`
}

function recapSeen(org: string, entitlement: Entitlement | null): boolean {
  const k = recapKey(org, entitlement)
  if (!k) return false
  try { return localStorage.getItem(k) === '1' } catch { return false }
}

function markRecapSeen(org: string, entitlement: Entitlement | null) {
  const k = recapKey(org, entitlement)
  if (!k) return
  try { localStorage.setItem(k, '1') } catch { /* shown again next time */ }
}

/* ---------- Quiet states ---------- */

function NotOnCard({ account }: { account: Account }) {
  const [items, setItems] = useState<RequestItem[] | null>(null)
  const connected = account.status === 'connected'

  useEffect(() => {
    if (!connected) return
    let cancelled = false
    api.activity({ page: 1 }).then((result) => { if (!cancelled) setItems(result.requests.slice(0, 6)) }).catch(() => { if (!cancelled) setItems([]) })
    return () => { cancelled = true }
  }, [connected])

  return (
    <>
      <Header title="Formy" objectType={null} account={account} sub={null} />
      <NotOnCardBody items={connected ? items : null} onOpen={(item) => { if (item.record.object_type && item.record.record_id) void goToRecord(item.record.object_type, item.record.record_id) }} />
    </>
  )
}

/** Off a card: what to do, and the latest requests across cards (each opens its card). */
export function NotOnCardBody({ items, onOpen }: { items: RequestItem[] | null; onOpen: (item: RequestItem) => void }) {
  return (
    <PanelBody>
      <Quiet
        title="פתחו כרטיס לקוח או עסקה"
        body="Formy יציע את הטופס שהכרטיס צריך, ימלא מראש את מה שכבר ידוע, ויראה לכם כאן כשהוא חוזר מלא וחתום."
      />
      {items && items.length > 0 && (
        <section className="history" aria-labelledby="recent-title">
          <h2 id="recent-title" className="history-title">פעילות אחרונה</h2>
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <button type="button" className="history-item" onClick={() => onOpen(item)}>
                  <b>{item.record.label ? cleanName(item.record.label) : item.title}</b>
                  <span className={`chip ${statusChip(item)}`}>{statusWord(item)}</span>
                  <span className="meta">{item.title} · {relativeTime(item.sent_at ?? item.created_at)}{item.is_test ? ' · בדיקה' : ''}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </PanelBody>
  )
}

function Quiet({ title, body, action }: { title: string; body: string; action?: React.ReactNode }) {
  return (
    <div className="quiet fade">
      <div className="quiet-mark" aria-hidden="true"><i /><i /><i /></div>
      <h2>{title}</h2>
      <p>{body}</p>
      {action}
    </div>
  )
}

function LoadingTrack() {
  return (
    <>
      <header className="panel-header" aria-hidden="true">
        <span className="record-glyph" />
        <div className="stack" style={{ gap: 6 }}>
          <Skeleton width={160} height={14} />
          <Skeleton width={70} height={10} />
        </div>
        <span />
      </header>
      <main className="panel-body" aria-busy="true" aria-label="טוען">
        <ol className="track" aria-hidden="true">
          {[0, 1, 2, 3].map((index) => (
            <li key={index} className="stop" data-state={index === 0 ? 'current' : 'ahead'}>
              <span className="stop-node" />
              <div className="stack" style={{ gap: 6, paddingBlockStart: 4 }}>
                <Skeleton width={index === 0 ? 90 : 70} height={12} />
                <Skeleton width={index === 0 ? 220 : 180} height={10} />
                {index === 0 && <Skeleton width="100%" height={300} radius={24} style={{ marginBlockStart: 8 }} />}
              </div>
            </li>
          ))}
        </ol>
      </main>
      <DockSkeleton />
    </>
  )
}

function DockSkeleton() {
  return (
    <div className="dock" aria-hidden="true">
      <Skeleton width="100%" height={36} radius={6} />
      <Skeleton width="100%" height={40} radius={4} />
    </div>
  )
}
