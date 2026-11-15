import { api, configureSession, connectedHintKey, hasSession, refreshSession } from '../../core/api'
import { badge, connectToHost, HostError, onSideMenuState, type FireberryUser } from '../../core/sdk'
import { watchShown } from './visibility'

/*
 * The side panel's idle shell. Fireberry loads it on every page, whether or
 * not anyone opens Formy — so until the panel opens it does nothing but
 * listen: no React, no styles, no calls to Fireberry. The app itself is
 * fetched when the panel first opens: when Fireberry says so
 * (side-menu-state), or, before it has, when the frame is actually on screen.
 */

let user: FireberryUser | null = null
let open = false
// When the person first opened Formy: the frame itself loads, hidden, with every page.
let openedAt: number | null = null
// Once Fireberry has announced the panel's state, its word outranks what the frame can see.
let hostSpoke = false
let update: ((open: boolean) => void) | null = null
let loading: Promise<void> | null = null

function ensureApp(): Promise<void> {
  if (loading) return loading
  loading = import('./app').then(({ mount }) => {
    const root = document.getElementById('root')
    if (!root || !user) return
    update = mount(root, user, open, openedAt ?? performance.now())
  })
  return loading
}

function setOpen(next: boolean) {
  if (next === open && (update || !next)) return
  open = next
  if (open && openedAt === null) openedAt = performance.now()
  if (open) void ensureApp().then(() => update?.(open))
  else update?.(false)
}

/** While closed and connected: at most every five minutes, the number of answers waiting, on Formy's icon. */
async function quietBadge(current: FireberryUser) {
  try {
    if (sessionStorage.getItem(connectedHintKey(current.organizationId, current.id)) !== '1') return
    const last = Number(sessionStorage.getItem('formy:badge-at') ?? 0)
    if (Date.now() - last < 5 * 60 * 1000) return
    sessionStorage.setItem('formy:badge-at', String(Date.now()))
  } catch {
    return
  }
  configureSession({ orgId: current.organizationId, userId: current.id, onSignedOut: () => undefined })
  if (!hasSession() && !(await refreshSession())) return
  const state = await api.state().catch(() => null)
  if (state) await badge(state.counts.open_returns)
}

async function start() {
  try {
    user = await connectToHost()
  } catch (error) {
    // A frame no one is looking at stays silent; once it is shown, it says why it cannot work.
    let explained = false
    watchShown((shown) => {
      if (!shown || explained) return
      explained = true
      void import('../shared/host-problem').then(({ renderHostProblem }) => {
        renderHostProblem(document.getElementById('root'), error instanceof HostError ? error.code : 'no_context')
      })
    })
    return
  }

  onSideMenuState((isOpen) => {
    hostSpoke = true
    setOpen(isOpen)
  })
  watchShown((shown) => {
    if (!hostSpoke) setOpen(shown)
  })

  if (!open) void quietBadge(user)
}

void start()
