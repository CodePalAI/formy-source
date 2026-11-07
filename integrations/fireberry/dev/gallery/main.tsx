import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { aheadCardLine, contactOf } from '../../src/core/card'
import { recommend } from '../../src/core/recommend'
import { relativeTime } from '../../src/core/time'
import type { FireberryUser } from '../../src/core/sdk'
import type { RequestItem, Template } from '../../src/core/types'
import { ComposeStation } from '../../src/features/Compose'
import { ConnectDock } from '../../src/features/Connect'
import { PanelHeader } from '../../src/features/PanelHeader'
import { SendDock } from '../../src/features/SendDock'
import { Stop, Track } from '../../src/features/Track'
import { statusChip, statusWord, Trip, type ReturnUi } from '../../src/features/Trip'
import { IconMore, IconPlus } from '../../src/ui/icons'
import { Button, Dock, LiveRegion, PanelBody } from '../../src/ui/primitives'
import { ConnectedPage, type Section } from '../../src/app/GlobalApp'
import { NotOnCardBody } from '../../src/app/PanelApp'
import type { Account } from '../../src/app/account'
import '../../src/ui/base.css'
import '../../src/ui/panel.css'
import '../../src/ui/global.css'
import { agreement, boot, company, completed, deal, detailsConsent, earlier, entitlement, identity, onboarding, pageState, shimrit, shimritAfter, waiting } from './fixtures'

/*
 * The side panel's states from one set of fixtures, one per URL (?s=…), at
 * Fireberry's real 450×844, for review captures without Fireberry, the API
 * or Docker. States: 01 first open (signed out), 03 ready to send, 07 a
 * deal, 09 no mobile or email, 10 sent and waiting, 13 the return.
 *
 * The founder compared this structure (A, the round-trip track) with a
 * card-field mirror and a situation-first briefing on 2026-10-24 and locked
 * it; those two live in git history (45aaaf56b).
 */

type State = '01' | '03' | '07' | '08' | '09' | '10' | '13'

const params = new URLSearchParams(location.search)
const state = (params.get('s') ?? '03') as State
/** side (default) | record | page */
const surface = params.get('surface') ?? 'side'
const pageSection = (params.get('section') ?? 'start') as Section
/** ?plan=active shows the Formy page for a paying organization. */
const activePlan = params.get('plan') === 'active'

const user: FireberryUser = {
  id: 'a6a54dd6-9cfe-4a3e-9135-a9ffc3a662f6', fullName: 'תומר גל', organizationId: '6faa241f-590b-47d8-bff9-9f61076c8ee2',
  permissions: { objects: { 1: { create: true, read: true, update: true, delete: true }, 4: { create: true, read: true, update: true, delete: true } }, features: {} },
}
sessionStorage.setItem(`formy:profile:${user.id}`, JSON.stringify({ email: 'tomer@formy.co.il', fullName: 'תומר גל' }))

/** 08 lists the latest requests across cards: Shimrit's return and Avi's agreement, still waiting. */
const dealWaiting: RequestItem = {
  ...waiting, id: '01JQ0000000000000000000009', template_id: agreement.id, title: agreement.title, recipient_name: 'אבי מרקוביץ',
  record: { object_type: 4, record_id: deal.recordId, label: deal.label },
}

const accountTemplates = [detailsConsent, onboarding]
const scenario = (() => {
  switch (state) {
    case '07': return { snapshot: deal, templates: [agreement], requests: [] as RequestItem[], request: null as RequestItem | null }
    case '09': return { snapshot: company, templates: accountTemplates, requests: [], request: null }
    case '10': return { snapshot: shimrit, templates: accountTemplates, requests: [waiting, earlier], request: waiting }
    case '13': return { snapshot: shimritAfter, templates: accountTemplates, requests: [completed, earlier], request: completed }
    default: return { snapshot: shimrit, templates: accountTemplates, requests: [], request: null }
  }
})()

const recommendation = recommend(scenario.templates, scenario.snapshot, scenario.requests.filter((r) => r !== scenario.request), scenario.snapshot.status ?? undefined)
const template: Template = scenario.request
  ? scenario.templates.find((t) => t.id === scenario.request?.template_id) ?? scenario.templates[0]!
  : recommendation?.template ?? scenario.templates[0]!
const reason = recommendation?.reason ?? ''
const signedIn = state !== '01'
const composing = !scenario.request
const recipientName = contactOf(template, scenario.snapshot).name || null
const history = scenario.requests.filter((r) => r !== scenario.request)

const menu = signedIn
  ? <button type="button" className="btn btn--ghost btn--icon" aria-label="תפריט Formy"><IconMore /></button>
  : undefined

const ui: ReturnUi = {
  preview: null, applying: false, noPermission: false, error: null, animate: true, canUpdate: true, objectLabel: 'לקוחות',
  retry: () => undefined, decide: async () => undefined,
}

function PanelDock() {
  if (!composing) {
    return (
      <Dock label="שליחה">
        <Button icon={<IconPlus />} block size="lg">שליחת טופס נוסף מהכרטיס</Button>
      </Dock>
    )
  }
  if (!signedIn) return <ConnectDock user={user} boot={boot} onConnected={() => undefined} />
  return (
    <SendDock
      template={template}
      snapshot={scenario.snapshot}
      objectType={scenario.snapshot.objectType}
      recordId={scenario.snapshot.recordId}
      entitlement={entitlement}
      boot={boot}
      identity={identity}
      onSent={() => undefined}
      onEntitlement={() => undefined}
    />
  )
}

function TrackBody(): ReactNode {
  const snapshot = scenario.snapshot
  if (composing) {
    return (
      <Track label="שליחת טופס מהכרטיס">
        <Stop index={0} state="current" title="שליחה" meta={snapshot.objectType === 4 ? 'מומלץ לעסקה הזו' : 'מומלץ ללקוח הזה'}>
          <ComposeStation
            template={template}
            reason={reason}
            templates={scenario.templates}
            onSelect={() => undefined}
            snapshot={snapshot}
            recipientName={recipientName}
            senderName="תומר גל"
            canManage
          />
        </Stop>
        <Stop compact index={1} state="ahead" title="נפתח" meta="יופיע כאן כשהקישור נפתח" />
        <Stop compact index={2} state="ahead" title="מולא ונחתם" meta="נשמר ב-Formy עם תיעוד מלא" />
        <Stop compact index={3} state="ahead" title="בכרטיס" meta={aheadCardLine(template, snapshot)} />
      </Track>
    )
  }
  const current = scenario.request!
  return (
    <>
      <div className="section-pad" style={{ paddingBlockStart: 14 }}>
        <div className="trip-head">
          <div className="trip-title">
            <b>{current.title}</b>
            <span>אל {current.recipient_name}</span>
          </div>
          <span className={`chip ${statusChip(current)}`}>{statusWord(current)}</span>
        </div>
      </div>
      <Trip item={current} followUp={null} onCancel={async () => undefined} onRemind={async () => null} returnUi={ui} isRecordComponent={false} />
      <History />
    </>
  )
}

function History() {
  if (history.length === 0) return null
  return (
    <section className="history" aria-labelledby="history-title">
      <h2 id="history-title" className="history-title">בקשות קודמות בכרטיס</h2>
      <ul>
        {history.map((item) => (
          <li key={item.id}>
            <button type="button" className="history-item">
              <b>{item.title}</b>
              <span className={`chip ${statusChip(item)}`}>{statusWord(item)}</span>
              <span className="meta">{relativeTime(item.sent_at ?? item.created_at)} · {item.sent_by}{item.is_test ? ' · בדיקה' : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Body(): ReactNode {
  return <TrackBody />
}

function Panel() {
  const record = surface === 'record'
  if (state === '08') {
    return (
      <div className="panel" lang="he" dir="rtl" data-state={state}>
        <PanelHeader title="Formy" objectType={null} lead="סביבת העבודה של תומר" menu={menu} />
        <NotOnCardBody items={[completed, dealWaiting]} onOpen={() => undefined} />
        <LiveRegion />
      </div>
    )
  }
  return (
    <div className={`panel ${record ? 'panel--record' : ''}`} lang="he" dir="rtl" data-state={state}>
      {record ? (
        <PanelHeader title="Formy" objectType={null} lead={scenario.snapshot.objectType === 4 ? 'טפסים חתומים לכרטיס העסקה' : 'טפסים חתומים לכרטיס הלקוח'} menu={menu} />
      ) : (
        <PanelHeader title={scenario.snapshot.label} sub={scenario.snapshot.status} objectType={scenario.snapshot.objectType} menu={menu} />
      )}
      <PanelBody>
        <Body />
      </PanelBody>
      <PanelDock />
      <LiveRegion />
    </div>
  )
}

const pageAccount: Account = {
  status: 'connected', boot, state: pageState, identity, templates: [detailsConsent, onboarding, agreement], message: null,
  reload: () => undefined, refreshState: async () => pageState, connected: () => undefined, signOut: async () => undefined, replaceTemplate: () => undefined,
}

function Page() {
  const state = activePlan
    ? { ...pageState, entitlement: { ...pageState.entitlement, state: 'active' as const, trial: null, plan: { tier: 'enterprise', name: 'Unlimited', signed_used: 38, signed_limit: null } } }
    : pageState
  return <ConnectedPage account={{ ...pageAccount, state }} state={state} section={pageSection} onSection={() => undefined} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {surface === 'page' ? <Page /> : <Panel />}
  </StrictMode>,
)
