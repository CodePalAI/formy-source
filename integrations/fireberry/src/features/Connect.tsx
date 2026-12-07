import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, type ChooseWorkspace } from '../core/api'
import { APP_URL } from '../core/env'
import { currentUserProfile, type FireberryUser } from '../core/sdk'
import type { Bootstrap, Identity, Session } from '../core/types'
import { FormyMark, IconExternal, IconMail } from '../ui/icons'
import { Button, Dock, Ltr, TextField, announce } from '../ui/primitives'
import { planLine } from './Plan'

/*
 * Connecting in about twenty seconds, inside Fireberry's frame: no sign-up
 * form, no password. Formy emails a six-digit code to the address the
 * Fireberry profile already has; a person who already has a Formy account
 * can instead approve in a Formy window (and must, if their account has
 * two-factor verification). Google sign-in cannot run in this frame.
 */

type Phase =
  | { kind: 'intro' }
  | { kind: 'email' }
  | { kind: 'code'; attemptId: string; email: string; resendAt: number; minutes: number }
  | { kind: 'workspace'; attemptId: string; finishToken: string; workspaces: ChooseWorkspace['workspaces']; via: 'code' | 'popup' }
  | { kind: 'popup'; attemptId: string; state: string; url: string; reason: string | null }

type Connected = { session: Session; identity: Identity; status: 'connected' | 'pending_approval' }

const PROFILE_KEY = (userId: string) => `formy:profile:${userId}`

function readProfile(userId: string): { email: string | null; fullName: string } | null {
  try {
    const raw = sessionStorage.getItem(PROFILE_KEY(userId))
    return raw ? (JSON.parse(raw) as { email: string | null; fullName: string }) : null
  } catch {
    return null
  }
}

export function ConnectDock({ user, boot, onConnected }: { user: FireberryUser; boot: Bootstrap | null; onConnected: (result: Connected) => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'intro' })
  const [profile, setProfile] = useState(() => readProfile(user.id))
  const [email, setEmail] = useState(profile?.email ?? '')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const emailRef = useRef<HTMLInputElement>(null)

  // The address field appears because the person asked for it: take them there.
  useEffect(() => {
    if (phase.kind === 'email') emailRef.current?.focus()
  }, [phase.kind])

  useEffect(() => {
    if (profile) return
    let cancelled = false
    currentUserProfile()
      .then((value) => {
        if (cancelled) return
        const next = { email: value.email, fullName: value.fullName }
        setProfile(next)
        setEmail(value.email ?? '')
        try { sessionStorage.setItem(PROFILE_KEY(user.id), JSON.stringify(next)) } catch { /* not cached */ }
      })
      .catch(() => {
        if (!cancelled) setProfile({ email: null, fullName: user.fullName })
      })
    return () => { cancelled = true }
  }, [profile, user.id, user.fullName])

  const fullName = profile?.fullName || user.fullName
  const profileEmail = profile?.email ?? null
  const claim = useCallback((address: string | null) => ({
    org_id: user.organizationId,
    user_id: user.id,
    full_name: fullName,
    email: address,
  }), [fullName, user.id, user.organizationId])

  const handleOutcome = useCallback((result: Connected | ChooseWorkspace | { status: 'pending' }, via: 'code' | 'popup') => {
    if ('workspaces' in result) {
      setPhase({ kind: 'workspace', attemptId: result.attempt_id, finishToken: result.finish_token, workspaces: result.workspaces, via })
      return
    }
    if ('session' in result) {
      announce(result.status === 'pending_approval' ? 'הבקשה להצטרף נשלחה' : 'התחברתם ל-Formy')
      onConnected(result)
    }
  }, [onConnected])

  const startPopup = useCallback(async (reason: string | null) => {
    setError(null)
    // Open inside the click; the address arrives a moment later.
    let win: Window | null = null
    try {
      win = window.open('', 'formy-connect', 'popup,width=480,height=720')
    } catch {
      win = null
    }
    setBusy('popup')
    try {
      const started = await api.connect.popup(claim(email.trim() || profileEmail))
      if (win && !win.closed) win.location.href = started.approval_url
      setPhase({ kind: 'popup', attemptId: started.attempt_id, state: started.state, url: started.approval_url, reason })
    } catch (caught) {
      win?.close()
      setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לפתוח את החלון של Formy.')
    } finally {
      setBusy(null)
    }
  }, [claim, email, profileEmail])

  const startCode = useCallback(async (address: string) => {
    setError(null)
    setBusy('start')
    try {
      const started = await api.connect.start({ ...claim(address), email: address })
      setPhase({
        kind: 'code',
        attemptId: started.attempt_id,
        email: started.email,
        resendAt: Date.now() + started.resend_after * 1000,
        minutes: Math.max(1, Math.round(started.expires_in / 60)),
      })
      announce(`שלחנו קוד ל-${started.email}`)
    } catch (caught) {
      if (caught instanceof ApiError && (caught.code === 'fireberry.popup_required' || caught.code === 'fireberry.staff_popup_required')) {
        setPhase({ kind: 'intro' })
      }
      setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לשלוח קוד. נסו שוב.')
    } finally {
      setBusy(null)
    }
  }, [claim])

  const plan = planLine(null, boot)

  return (
    <Dock label="חיבור ל-Formy">
      {phase.kind === 'intro' && (
        <div className="dock-sheet" key="intro">
          <div className="dock-row" style={{ alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 'none', display: 'grid' }}><FormyMark size={18} /></span>
            <p className="t-body" style={{ flex: 1 }}>
              <b>חברו את Formy כדי לשלוח את הטופס הזה.</b>{' '}
              התשובות והחתימה יחזרו לכרטיס.
            </p>
          </div>
          {error && <div className="note note--warn" role="alert"><IconMail /><div>{error}</div></div>}
          <Button
            variant="primary"
            size="lg"
            block
            busy={busy === 'start'}
            disabled={!profile}
            onClick={() => {
              if (email && /.+@.+\..+/.test(email)) void startCode(email.trim())
              else setPhase({ kind: 'email' })
            }}
          >
            התחלה עם Formy
          </Button>
          <p className="dock-plan">
            {profile?.email ? (
              <>בלי טופס הרשמה: נשלח קוד <span className="nowrap">ל-<Ltr>{profile.email}</Ltr></span> · <button type="button" className="btn btn--link" style={{ minBlockSize: 0, padding: 0 }} onClick={() => setPhase({ kind: 'email' })}>מייל אחר</button></>
            ) : profile ? 'בלי טופס הרשמה: רק קוד שיגיע למייל שלכם' : 'רגע, מזהים את המשתמש בפיירברי…'}
          </p>
          <p className="dock-plan">
            כבר יש לכם חשבון ב-Formy?{' '}
            <button type="button" className="btn btn--link" style={{ minBlockSize: 0, padding: 0 }} onClick={() => { void startPopup(null) }} aria-busy={busy === 'popup' || undefined}>
              אישור בחלון של Formy
            </button>
          </p>
          {plan && <p className="dock-plan">{plan.text}</p>}
        </div>
      )}

      {phase.kind === 'email' && (
        <form
          className="dock-sheet"
          key="email"
          onSubmit={(event) => {
            event.preventDefault()
            if (/.+@.+\..+/.test(email)) void startCode(email.trim())
          }}
        >
          <TextField
            ref={emailRef}
            label="לאיזה מייל לשלוח את הקוד?"
            type="email"
            ltr
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={error}
            hint="בדרך כלל זה המייל שאיתו אתם נכנסים לפיירברי."
            autoComplete="email"
          />
          <div className="dock-row">
            <Button type="submit" variant="primary" busy={busy === 'start'} disabled={!/.+@.+\..+/.test(email)}>שליחת קוד</Button>
            <Button variant="ghost" onClick={() => { setError(null); setPhase({ kind: 'intro' }) }}>חזרה</Button>
          </div>
        </form>
      )}

      {phase.kind === 'code' && (
        <CodeStep
          key={phase.attemptId}
          attemptId={phase.attemptId}
          email={phase.email}
          resendAt={phase.resendAt}
          minutes={phase.minutes}
          onChangeEmail={() => { setError(null); setPhase({ kind: 'email' }) }}
          onPopup={(reason) => { void startPopup(reason) }}
          onOutcome={(result) => handleOutcome(result, 'code')}
          onResent={(resendAfter) => setPhase({ ...phase, resendAt: Date.now() + resendAfter * 1000 })}
        />
      )}

      {phase.kind === 'workspace' && (
        <WorkspaceStep phase={phase} onOutcome={(result) => handleOutcome(result, phase.via)} />
      )}

      {phase.kind === 'popup' && (
        <PopupStep
          phase={phase}
          onOutcome={(result) => handleOutcome(result, 'popup')}
          onCancel={() => setPhase({ kind: 'intro' })}
        />
      )}
    </Dock>
  )
}

function CodeStep({ attemptId, email, resendAt, minutes, onChangeEmail, onPopup, onOutcome, onResent }: {
  attemptId: string
  email: string
  resendAt: number
  minutes: number
  onChangeEmail: () => void
  onPopup: (reason: string) => void
  onOutcome: (result: Connected | ChooseWorkspace) => void
  onResent: (resendAfter: number) => void
}) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [shake, setShake] = useState(false)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [focused, setFocused] = useState(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const submitted = useRef('')

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => { inputRef.current?.focus() }, [])

  const verify = useCallback(async (value: string) => {
    if (busy || submitted.current === value) return
    submitted.current = value
    setBusy(true)
    setError(null)
    try {
      onOutcome(await api.connect.verify(attemptId, value))
    } catch (caught) {
      if (caught instanceof ApiError && (caught.code === 'fireberry.popup_required' || caught.code === 'fireberry.staff_popup_required')) {
        onPopup(caught.message)
        return
      }
      setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לבדוק את הקוד. נסו שוב.')
      setShake(true)
      window.setTimeout(() => setShake(false), 320)
      setCode('')
      submitted.current = ''
      inputRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }, [attemptId, busy, onOutcome, onPopup])

  const wait = Math.max(0, Math.ceil((resendAt - now) / 1000))
  const cells = Array.from({ length: 6 }, (_, index) => code[index] ?? '')
  const active = Math.min(code.length, 5)

  return (
    <div className="dock-sheet" key="code">
      <div className="dock-sheet-head">
        <p className="t-body">
          שלחנו קוד בן 6 ספרות <span className="nowrap">ל-<Ltr><b>{email}</b></Ltr></span>
        </p>
        <Button variant="link" onClick={onChangeEmail}>שינוי</Button>
      </div>
      <div className="code" data-error={shake || undefined}>
        {cells.map((digit, index) => (
          <span key={index} className="code-cell" data-active={focused && index === active && !busy ? 'true' : undefined} aria-hidden="true">
            {digit || (focused && index === active && !busy ? <span className="code-caret" /> : '')}
          </span>
        ))}
        <input
          ref={inputRef}
          className="code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          maxLength={6}
          aria-label={`הקוד בן 6 הספרות שנשלח ל-${email}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'code-error' : undefined}
          value={code}
          disabled={busy}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => {
            const value = event.target.value.replace(/\D/g, '').slice(0, 6)
            setCode(value)
            if (value.length === 6) void verify(value)
          }}
        />
      </div>
      {error && <p id="code-error" className="field-error" role="alert">{error}</p>}
      <div className="dock-to">
        <span>{busy ? 'בודקים…' : `הקוד תקף ל-${minutes} דקות.`}</span>
        {wait > 0 ? (
          <span className="t-meta">שליחה שוב בעוד <Ltr>{`0:${String(wait).padStart(2, '0')}`}</Ltr></span>
        ) : (
          <Button variant="link" onClick={() => {
            api.connect.resend(attemptId)
              .then((result) => { onResent(result.resend_after); announce('שלחנו קוד חדש') })
              .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לשלוח קוד חדש.'))
          }}
          >
            שליחת קוד חדש
          </Button>
        )}
      </div>
    </div>
  )
}

function WorkspaceStep({ phase, onOutcome }: { phase: Extract<Phase, { kind: 'workspace' }>; onOutcome: (result: Connected) => void }) {
  const [selected, setSelected] = useState<number | null>(phase.workspaces[0]?.id ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <form
      className="dock-sheet"
      onSubmit={(event) => {
        event.preventDefault()
        if (selected === null) return
        setBusy(true)
        api.connect.finish(phase.attemptId, phase.finishToken, selected)
          .then((result) => onOutcome(result))
          .catch((caught: unknown) => setError(caught instanceof ApiError ? caught.message : 'לא הצלחנו לחבר את סביבת העבודה.'))
          .finally(() => setBusy(false))
      }}
    >
      <fieldset style={{ border: 0, margin: 0, padding: 0 }} className="stack">
        <legend className="t-strong" style={{ marginBlockEnd: 8 }}>לאיזו סביבת עבודה ב-Formy לחבר את הארגון?</legend>
        <div className="workspace-list">
          {phase.workspaces.map((workspace) => (
            <label key={workspace.id} className="workspace-option">
              <input type="radio" name="workspace" value={workspace.id} checked={selected === workspace.id} onChange={() => setSelected(workspace.id)} />
              <span>{workspace.name}</span>
            </label>
          ))}
        </div>
      </fieldset>
      {error && <p className="field-error" role="alert">{error}</p>}
      <Button type="submit" variant="primary" busy={busy} disabled={selected === null}>חיבור</Button>
    </form>
  )
}

function PopupStep({ phase, onOutcome, onCancel }: {
  phase: Extract<Phase, { kind: 'popup' }>
  onOutcome: (result: Connected | ChooseWorkspace) => void
  onCancel: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const done = useRef(false)

  // The Formy window posts a one-time code to this window, and to this
  // origin only, once the person approves there. Nothing else completes it.
  useEffect(() => {
    const formy = (() => {
      try { return new URL(APP_URL).origin } catch { return '' }
    })()
    const onMessage = (event: MessageEvent) => {
      if (done.current || event.origin !== formy) return
      const data = event.data as { type?: string; code?: unknown } | null
      if (data?.type !== 'formy:fireberry:approved' || typeof data.code !== 'string' || !/^[A-Za-z0-9]{48}$/.test(data.code)) return
      done.current = true
      api.connect.popupExchange(phase.attemptId, phase.state, data.code)
        .then((result) => {
          if ('status' in result && result.status === 'pending') {
            done.current = false
            return
          }
          onOutcome(result as Connected | ChooseWorkspace)
        })
        .catch((caught: unknown) => {
          setError(caught instanceof ApiError ? caught.message : 'האישור לא הושלם. נסו שוב.')
        })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [onOutcome, phase.attemptId, phase.state])

  return (
    <div className="dock-sheet">
      {phase.reason && <div className="note note--info"><IconExternal /><div>{phase.reason}</div></div>}
      <div className="dock-row" style={{ gap: 10 }}>
        <span className="spinner" style={{ flex: 'none', color: 'var(--fb-navy)' }} aria-hidden="true" />
        <p className="t-body" style={{ flex: 1 }} role="status">מחכים לאישור שלכם בחלון של Formy.</p>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="dock-row">
        <Button icon={<IconExternal />} onClick={() => { window.open(phase.url, 'formy-connect', 'popup,width=480,height=720') }}>פתיחת החלון שוב</Button>
        <Button variant="ghost" onClick={() => {
          done.current = true
          void api.connect.popupCancel(phase.attemptId, phase.state).catch(() => undefined)
          onCancel()
        }}
        >
          ביטול
        </Button>
      </div>
    </div>
  )
}

export function PendingApproval({ message, onCheck }: { message: string | null; onCheck: () => void }) {
  return (
    <div className="quiet">
      <div className="quiet-mark" aria-hidden="true"><i /><i /><i /></div>
      <h2>הבקשה שלכם להצטרף ל-Formy נשלחה</h2>
      <p>{message ?? 'מי שחיבר את Formy בארגון יאשר אתכם מעמוד Formy בפיירברי.'} מיד אחרי האישור תוכלו לשלוח טפסים מהכרטיסים.</p>
      <Button onClick={onCheck}>בדיקה שוב</Button>
    </div>
  )
}
