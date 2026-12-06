import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, configureSession, connectedHintKey, hasSession, refreshSession, refreshedIdentity, setSession } from '../core/api'
import type { Bootstrap, Identity, Session, State, Template } from '../core/types'
import type { FireberryUser } from '../core/sdk'

/*
 * Who is using Formy here: the organization's availability (public), the
 * signed-in person (the session the three components share), their
 * organization's state and its templates.
 */

export type AccountStatus = 'loading' | 'unavailable' | 'signed_out' | 'pending_approval' | 'connected' | 'error'

export interface Account {
  status: AccountStatus
  boot: Bootstrap | null
  state: State | null
  identity: Identity | null
  templates: Template[] | null
  message: string | null
  reload: () => void
  refreshState: () => Promise<State | null>
  connected: (result: { session: Session; identity: Identity; status: 'connected' | 'pending_approval' }) => void
  signOut: () => Promise<void>
  replaceTemplate: (template: Template) => void
}

const BOOT_TTL_MS = 5 * 60 * 1000

function cachedBoot(org: string): Bootstrap | null {
  try {
    const raw = sessionStorage.getItem(`formy:boot:${org}`)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { at: number; boot: Bootstrap }
    return Date.now() - parsed.at < BOOT_TTL_MS ? parsed.boot : null
  } catch {
    return null
  }
}

function storeBoot(org: string, boot: Bootstrap) {
  try {
    sessionStorage.setItem(`formy:boot:${org}`, JSON.stringify({ at: Date.now(), boot }))
  } catch {
    // Not cached; asked again next time.
  }
}

export function markConnected(user: FireberryUser, connected: boolean) {
  try {
    const key = connectedHintKey(user.organizationId, user.id)
    if (connected) sessionStorage.setItem(key, '1')
    else sessionStorage.removeItem(key)
  } catch {
    // Only a hint for the closed panel's badge.
  }
}

export function useAccount(user: FireberryUser): Account {
  const [status, setStatus] = useState<AccountStatus>('loading')
  const [boot, setBoot] = useState<Bootstrap | null>(() => cachedBoot(user.organizationId))
  const [state, setState] = useState<State | null>(null)
  const [identity, setIdentity] = useState<Identity | null>(null)
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const bootRef = useRef(boot)
  const alive = useRef(true)

  const signedOut = useCallback(() => {
    setSession(null)
    markConnected(user, false)
    setState(null)
    setIdentity(null)
    setTemplates(null)
    setStatus('signed_out')
  }, [user])

  useEffect(() => {
    configureSession({ orgId: user.organizationId, userId: user.id, onSignedOut: signedOut })
  }, [user.organizationId, user.id, signedOut])

  const loadConnected = useCallback(async () => {
    const [nextState, list] = await Promise.all([api.state(), api.templates()])
    if (!alive.current) return
    setState(nextState)
    setIdentity(nextState.identity)
    setTemplates(list.templates)
    setStatus('connected')
    markConnected(user, true)
  }, [user])

  useEffect(() => {
    alive.current = true
    let cancelled = false

    const run = async () => {
      try {
        let current = bootRef.current
        if (!current) {
          current = await api.bootstrap(user.organizationId)
          if (cancelled) return
          storeBoot(user.organizationId, current)
          bootRef.current = current
          setBoot(current)
        }
        if (!current.available) {
          setMessage(current.message)
          setStatus('unavailable')
          return
        }

        const signedIn = hasSession() || (await refreshSession())
        if (cancelled) return
        if (!signedIn) {
          signedOut()
          return
        }

        const fresh = refreshedIdentity()
        if (fresh?.status === 'pending_approval') {
          setIdentity(fresh)
          setStatus('pending_approval')
          return
        }

        await loadConnected()
      } catch (error) {
        if (cancelled) return
        if (error instanceof ApiError && error.code === 'fireberry.pending_approval') {
          setStatus('pending_approval')
          setMessage(error.message)
          return
        }
        if (error instanceof ApiError && (error.status === 401 || error.code === 'fireberry.session_expired')) {
          signedOut()
          return
        }
        if (error instanceof ApiError && error.code === 'fireberry.unavailable') {
          setMessage(error.message)
          setStatus('unavailable')
          return
        }
        setMessage(error instanceof ApiError ? error.message : 'משהו השתבש. נסו שוב בעוד רגע.')
        setStatus('error')
      }
    }
    void run()

    return () => {
      cancelled = true
    }
  }, [user.organizationId, nonce, loadConnected, signedOut])

  useEffect(() => () => { alive.current = false }, [])

  const reload = useCallback(() => {
    bootRef.current = null
    setStatus('loading')
    setMessage(null)
    setNonce((value) => value + 1)
  }, [])

  const refreshState = useCallback(async () => {
    try {
      const next = await api.state()
      setState(next)
      setIdentity(next.identity)
      return next
    } catch {
      return null
    }
  }, [])

  const connected = useCallback((result: { session: Session; identity: Identity; status: 'connected' | 'pending_approval' }) => {
    setSession(result.session)
    setIdentity(result.identity)
    if (result.status === 'pending_approval') {
      setStatus('pending_approval')
      return
    }
    loadConnected().catch(() => {
      setMessage('התחברתם, אבל לא הצלחנו לטעון את הטפסים. נסו שוב.')
      setStatus('error')
    })
  }, [loadConnected])

  const signOut = useCallback(async () => {
    try {
      await api.signout()
    } finally {
      signedOut()
    }
  }, [signedOut])

  const replaceTemplate = useCallback((template: Template) => {
    setTemplates((list) => (list ?? []).map((item) => (item.id === template.id ? template : item)))
  }, [])

  return { status, boot, state, identity, templates, message, reload, refreshState, connected, signOut, replaceTemplate }
}
