<template />

<script setup>
import Clarity from '@microsoft/clarity'
import { useIsAuthenticated } from '~/composables/useAuthFlow'
import { decodeJwtPayload } from '~/lib/auth/jwt.js'

const authStore = useAuthStore()
const user = computed(() => authStore.user)
// Staff inside somebody's account must never be recorded as that person: the
// admin console links each account to its Clarity recordings.
const isImpersonating = computed(() => Boolean(authStore.isImpersonating))
// The account the session belongs to, or null while the loaded account and the
// token disagree. Right after an impersonation ends the token is the operator's
// again but the store still holds the account they were reading, until it
// reloads; identifying then would file the operator under that person.
const identity = computed(() => {
  const id = user.value?.id
  if (id == null) return null
  const subject = decodeJwtPayload(authStore.token)?.sub
  return subject == null || String(subject) === String(id) ? String(id) : null
})
const isIframe = useIsIframe()
const loaded = ref(false)
const runtimeConfig = useRuntimeConfig()
const firstPartyReplay = computed(() => runtimeConfig.public.journey?.enabled !== false
  && runtimeConfig.public.journey?.replay === true)
const clarityProjectId = computed(() => runtimeConfig.public.clarityProjectId || null)
const { isAuthenticated } = useIsAuthenticated()
const { analyticsAllowed } = useCookieConsent()
const route = useRoute()

/**
 * The form editor is the most main-thread-sensitive surface in the app — every
 * keystroke re-renders blocks — and Clarity is a session recorder that installs
 * a document-wide MutationObserver and serialises DOM diffs. That multiplies
 * the cost of exactly the re-renders we are trying to make cheap, and only
 * logged-in users (i.e. editor users) ever pay it. Keep it off the editor.
 *
 * `/forms/{slug}/edit` and `/forms/create` are the same component:
 * `pages/forms/[slug]/edit.vue` re-exports `../create/index.vue`.
 */
const EDITOR_ROUTE_NAMES = new Set(['forms-slug-edit', 'forms-create'])
const isEditorRoute = computed(() => EDITOR_ROUTE_NAMES.has(route.name))

// `@microsoft/clarity` is a thin shim over `window.clarity(command, ...)` but
// does not expose start/stop, so issue those through the same global it uses.
function clarityCommand(command) {
  try {
    if (typeof window !== 'undefined' && typeof window.clarity === 'function') {
      window.clarity(command)
    }
  } catch (error) {
    console.error(`[Clarity] Failed to ${command}`, error)
  }
}

async function loadClarity() {
  if (firstPartyReplay.value) return
  const projectId = clarityProjectId.value
  if (!projectId || !isAuthenticated.value || isIframe || loaded.value || !analyticsAllowed.value) return
  if (isEditorRoute.value || isImpersonating.value) return
  // Wait for the account to catch up with the token; the user watcher retries.
  if (user.value?.id != null && identity.value === null) return

  try {
    Clarity.init(projectId)
    Clarity.consent(true)
    if (identity.value) {
      Clarity.identify(identity.value, null, null, identity.value)
    }
    loaded.value = true
  } catch (error) {
    console.error('[Clarity] Failed to init', error)
  }
}

watch(isAuthenticated, (val) => {
  if (val) loadClarity()
})

// Entering the editor from another route (e.g. /home) means Clarity is already
// recording; pause it rather than let it observe the editor's DOM churn.
watch(isEditorRoute, (inEditor) => {
  if (import.meta.server) return
  if (firstPartyReplay.value) return
  if (inEditor) {
    if (loaded.value) clarityCommand('stop')
    return
  }
  if (isImpersonating.value) return
  if (loaded.value) clarityCommand('start')
  else loadClarity()
})

watch(isImpersonating, (impersonating) => {
  if (import.meta.server || firstPartyReplay.value) return
  if (impersonating) {
    if (loaded.value) clarityCommand('stop')
    return
  }
  if (!loaded.value) {
    loadClarity()
    return
  }
  // Resumes under the operator's own identity, which was never replaced; the
  // user watcher below re-identifies once their account has reloaded.
  if (!isEditorRoute.value) clarityCommand('start')
})

watch(analyticsAllowed, (allowed) => {
  if (import.meta.server) return
  if (allowed) {
    if (loaded.value) Clarity.consent(true)
    else loadClarity()
  } else if (loaded.value) {
    Clarity.consent(false)
  }
})

watch(user, () => {
  if (import.meta.server) return
  if (!isAuthenticated.value || isIframe || isImpersonating.value) return
  if (!loaded.value) {
    loadClarity()
    return
  }
  if (identity.value) {
    try {
      Clarity.identify(identity.value, null, null, identity.value)
    } catch (error) {
      console.error('[Clarity] Failed to identify user', error)
    }
  }
})

onMounted(() => {
  if (import.meta.server) return
  loadClarity()
})
</script>

