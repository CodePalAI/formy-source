<template>
  <div
    class="employee-portal"
    dir="rtl"
    lang="he"
    :style="{ '--consent-h': `${consentHeight}px` }"
  >
    <div
      ref="frame"
      class="employee-portal__frame"
    >
      <Transition
        :name="transitionName"
        @before-leave="onBeforeLeave"
        @enter="onEnter"
        @after-enter="onAfterEnter"
      >
        <div
          :key="viewKey"
          class="employee-portal__view"
        >
          <EmployeesPortalNotice
            v-if="view === 'notice'"
            :kind="noticeKind"
            :busy="loading"
            @retry="load"
          />
          <EmployeesPortalHome
            v-else-if="view === 'home'"
            :payload="homePayload"
            :next="nextItem"
            @open="openItem"
            @bundle="openBundle"
          />
          <component
            :is="stepComponent"
            v-else-if="view === 'step'"
            :item="currentItem"
            :scoped="scoped"
            :locked="isLocked(currentItem)"
            @back="goHome"
            @submitted="onSubmitted"
          />
          <EmployeesPortalBundle
            v-else-if="view === 'bundle'"
            :items="payload.items ?? []"
            :pending="pendingBundles"
            @back="goHome"
            @confirmed="onBundleConfirmed"
            @refreshed="applyPayload"
            @settled="settleBundle"
          />
          <EmployeesPortalDone
            v-else-if="view === 'done'"
            :payload="payload"
            :scoped="scoped"
            @open="openItem"
          />
        </div>
      </Transition>
    </div>

    <p
      class="sr-only"
      aria-live="polite"
      aria-atomic="true"
    >
      {{ announcement }}
    </p>
  </div>
</template>

<script setup>
/**
 * קליטת עובדים: the new hire's portal. A public page whose token is the
 * credential, sent to the hire by SMS, WhatsApp or email. Home is the route
 * of everything to hand in; each item opens as its own step (`?step=<id>`,
 * so the phone's back button works), and the bundle path files one big file
 * for them. Views slide in from the inline end and back out to it on return
 * (a crossfade under reduced motion); focus lands on each view's heading.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { employeePortalApi } from '~/api/employeePortal'
import EmployeesPortalBundle from '~/components/employees/portal/EmployeesPortalBundle.vue'
import EmployeesPortalContractStep from '~/components/employees/portal/EmployeesPortalContractStep.vue'
import EmployeesPortalDone from '~/components/employees/portal/EmployeesPortalDone.vue'
import EmployeesPortalFillStep from '~/components/employees/portal/EmployeesPortalFillStep.vue'
import EmployeesPortalHome from '~/components/employees/portal/EmployeesPortalHome.vue'
import EmployeesPortalNotice from '~/components/employees/portal/EmployeesPortalNotice.vue'
import EmployeesPortalPensionStep from '~/components/employees/portal/EmployeesPortalPensionStep.vue'
import EmployeesPortalUploadStep from '~/components/employees/portal/EmployeesPortalUploadStep.vue'
import { joinUrl, uploadForm } from '~/lib/employees/file-prep'
import { prefersReducedMotion } from '~/lib/motion/spring'
import { isConnectionFailure, readableMessage, readableServerMessage } from '~/lib/server-message.js'

definePageMeta({ layout: 'empty' })

useOpnSeoMeta({
  title: 'Formy',
  robots: 'noindex, nofollow',
})
useHead({
  meta: [{ name: 'referrer', content: 'no-referrer' }],
})

const TOKEN_PATTERN = /^[A-Za-z0-9]{48}$/
const HANDED_IN = ['submitted', 'review', 'approved']
const STEP_COMPONENTS = {
  fill: EmployeesPortalFillStep,
  upload: EmployeesPortalUploadStep,
  pension: EmployeesPortalPensionStep,
  contract: EmployeesPortalContractStep,
}

const { t, locale, setLocale } = useI18n()
const route = useRoute()
const router = useRouter()
const config = useRuntimeConfig()
const token = String(route.params.token ?? '')
const previousLocale = locale.value
const consentHeight = useState('cookie-consent-height', () => 0)

const frame = ref(null)
const payload = ref(null)
const loading = ref(true)
const noticeKind = ref('loading')
const announcement = ref('')
const bundleChecks = ref({})
const direction = ref('forward')
const fadeOnly = ref(true)
const reducedMotion = ref(false)
let homeScroll = 0
let pending = null
let pendingTimer = null
let disposed = false

// The hire reads Hebrew whatever the browser says; put the app back on leave.
if (locale.value !== 'he') setLocale('he')
onBeforeRouteLeave(() => {
  if (locale.value !== previousLocale) setLocale(previousLocale)
})

// --- What is on screen --------------------------------------------------

const items = computed(() => payload.value?.items ?? [])
const scoped = computed(() => payload.value?.scope === 'item')
const scopedItem = computed(() => (scoped.value
  ? items.value.find(item => String(item.id) === String(payload.value?.scoped_item_id)) ?? null
  : null))
const stepParam = computed(() => {
  const value = route.query.step
  return (Array.isArray(value) ? value[0] : value) || null
})

function everyHandedIn(list) {
  return list.length > 0
    && list.every(item => item.required === false || HANDED_IN.includes(item.state))
    && !list.some(item => item.state === 'rejected')
}

const finished = computed(() => Boolean(payload.value?.completed) || everyHandedIn(items.value))

const currentItem = computed(() => {
  if (!payload.value) return null
  if (scoped.value) return scopedItem.value
  if (!stepParam.value || stepParam.value === 'bundle') return null
  return items.value.find(item => String(item.id) === String(stepParam.value)) ?? null
})

const view = computed(() => {
  if (!payload.value) return 'notice'
  if (scoped.value) {
    const item = scopedItem.value
    return !item || HANDED_IN.includes(item.state) ? 'done' : 'step'
  }
  if (stepParam.value === 'bundle') return 'bundle'
  if (currentItem.value) return 'step'
  return finished.value ? 'done' : 'home'
})

const viewKey = computed(() => {
  if (view.value === 'notice') return `notice:${noticeKind.value}`
  if (view.value === 'step') return `step:${currentItem.value?.id}`
  return view.value
})

const stepComponent = computed(() => STEP_COMPONENTS[currentItem.value?.kind] ?? EmployeesPortalUploadStep)

// The next thing to do: the first item that is missing or sent back,
// required ones before optional ones.
const nextItem = computed(() => {
  const open = items.value.filter(item => ['missing', 'rejected'].includes(item.state))
  return open.find(item => item.required !== false) ?? open[0] ?? null
})

// Bundles still waiting for the hire. The payload lists every bundle the hire
// uploaded, confirmed or not, so a filed one is offered only once its pages
// show it was never confirmed (see checkBundles).
const pendingBundles = computed(() => (payload.value?.bundles ?? []).filter((bundle) => {
  if (!bundle?.id || bundle.status === 'failed' || bundle.confirmed === true) return false
  const check = bundleChecks.value[bundle.id]
  if (check === 'settled') return false
  return bundle.status !== 'filed' || check === 'open'
}))

const homePayload = computed(() => ({ ...payload.value, bundles: pendingBundles.value }))

// Handed in and waiting (or approved): shown, not edited.
function isLocked(item) {
  return HANDED_IN.includes(item?.state)
}

// --- Loading and errors -------------------------------------------------

function status(error) {
  return error?.status || error?.statusCode || error?.response?.status || null
}

function showNotice(kind) {
  noticeKind.value = kind
  payload.value = null
}

// An unknown or expired link answers 404 everywhere: say so, calmly, once.
function fatal(error) {
  if (status(error) !== 404) return false
  if (!disposed) showNotice('invalid')
  return true
}

function readable(message) {
  return readableMessage(message, { locale: 'he' })
}

function errorText(error, fallbackKey = 'employees.portal.errors.generic') {
  const code = status(error)
  if (code === 429) return t('employees.portal.errors.rate_limited')
  if (isConnectionFailure(error)) return t('employees.portal.errors.offline')
  if (code === 413) return t('employees.portal.upload.errors.too_large')
  return readableServerMessage(error, { locale: 'he' }) ?? t(fallbackKey)
}

function load() {
  if (!TOKEN_PATTERN.test(token)) {
    loading.value = false
    showNotice('invalid')
    return Promise.resolve()
  }
  loading.value = true
  return employeePortalApi.show(token)
    .then((data) => {
      if (disposed) return
      payload.value = data
      if (stepParam.value && !scoped.value && stepParam.value !== 'bundle' && !currentItem.value) {
        router.replace({ query: {} })
      }
    })
    .catch((error) => {
      if (disposed) return
      const code = status(error)
      if (code === 404 || code === 403 || code === 410) showNotice('invalid')
      else if (code === 429) showNotice('rate_limited')
      else if (isConnectionFailure(error)) showNotice('offline')
      else showNotice('error')
    })
    .finally(() => {
      if (!disposed) loading.value = false
    })
}

// --- Keeping the payload in step with what the hire did -----------------

function patchItem(itemId, changes) {
  if (!payload.value) return
  payload.value = {
    ...payload.value,
    items: payload.value.items.map(item => (String(item.id) === String(itemId) ? { ...item, ...changes } : item)),
  }
}

function addFile(itemId, result, form) {
  const file = result?.file
  const item = items.value.find(entry => String(entry.id) === String(itemId))
  if (!file?.id || !item) return
  const sentPart = typeof form?.get === 'function' ? form.get('part_key') : null
  const entry = {
    ...file,
    part_key: file.part_key ?? (sentPart || null),
    thumb_url: file.thumb_url ?? result?.pages?.[0]?.thumb_url ?? null,
  }
  patchItem(itemId, { files: [...(item.files ?? []).filter(other => other.id !== file.id), entry] })
}

function dropFile(fileId) {
  if (!payload.value) return
  payload.value = {
    ...payload.value,
    items: payload.value.items.map(item => (item.files?.some(file => file.id === fileId)
      ? { ...item, files: item.files.filter(file => file.id !== fileId) }
      : item)),
  }
}

function mergeResult(result) {
  if (!payload.value || !result) return
  const next = { ...payload.value }
  if (result.item?.id !== undefined) {
    next.items = next.items.map(item => (item.id === result.item.id ? { ...item, ...result.item } : item))
  }
  if (result.progress) next.progress = result.progress
  if (typeof result.completed === 'boolean') next.completed = result.completed
  payload.value = next
}

function applyPayload(data) {
  if (data?.items) payload.value = data
}

function settleBundle(id) {
  bundleChecks.value = { ...bundleChecks.value, [id]: 'settled' }
}

function checkBundles() {
  const unknown = (payload.value?.bundles ?? [])
    .filter(bundle => bundle?.id && bundle.status === 'filed' && bundle.confirmed !== true && !bundleChecks.value[bundle.id])
  unknown.forEach((bundle) => {
    employeePortalApi.file(token, bundle.id)
      .then((result) => {
        const pages = result?.pages ?? []
        const settled = pages.length > 0 && pages.every(page => page.confirmed)
        bundleChecks.value = { ...bundleChecks.value, [bundle.id]: settled ? 'settled' : 'open' }
      })
      .catch(() => {
        bundleChecks.value = { ...bundleChecks.value, [bundle.id]: 'open' }
      })
  })
}

watch(() => payload.value?.bundles, checkBundles)

function apiUrl(path) {
  return joinUrl(config.public.apiBase, path)
}

provide('employeePortal', {
  token,
  saveDraft: (itemId, draft) => employeePortalApi.draft(token, itemId, { draft })
    .then((response) => {
      patchItem(itemId, { draft })
      return response
    }),
  submit: (itemId, body) => employeePortalApi.submit(token, itemId, body),
  contract: () => employeePortalApi.contract(token),
  // Uploads go over XHR for real progress; the same endpoints as the API module.
  uploadItem: (itemId, form, onProgress, signal) => uploadForm({
    url: apiUrl(`/employee-portal/${token}/items/${itemId}/files`),
    body: form,
    headers: { Accept: 'application/json' },
    onProgress,
    signal,
  }).then((result) => {
    addFile(itemId, result, form)
    return result
  }),
  uploadBundle: (form, onProgress, signal) => uploadForm({
    url: apiUrl(`/employee-portal/${token}/bundle`),
    body: form,
    headers: { Accept: 'application/json' },
    onProgress,
    signal,
  }),
  bundleFile: fileId => employeePortalApi.file(token, fileId),
  removeFile: fileId => employeePortalApi.removeFile(token, fileId)
    .then((response) => {
      dropFile(fileId)
      return response
    }),
  confirmBundle: (fileId, body) => employeePortalApi.confirmBundle(token, fileId, body),
  status,
  fatal,
  readable,
  errorText,
})

// --- Navigation ---------------------------------------------------------

function say(message) {
  announcement.value = ''
  nextTick(() => {
    announcement.value = message
  })
}

function openItem(item) {
  if (!item) return
  homeScroll = window.scrollY
  router.push({ query: { step: String(item.id) } })
}

function openBundle() {
  homeScroll = window.scrollY
  router.push({ query: { step: 'bundle' } })
}

function goHome() {
  if (!route.query.step) return
  // Back to the entry this step was pushed from, when there is one, so the
  // history does not grow a home entry for every step.
  const back = window.history.state?.back
  const previous = back ? router.resolve(back) : null
  if (previous && previous.path === route.path && !previous.query.step) router.back()
  else router.replace({ query: {} })
}

watch(stepParam, (next) => {
  direction.value = next ? 'forward' : 'back'
}, { flush: 'pre' })

// Loading and notices fade; only moves between views travel.
watch(viewKey, (key, previous) => {
  fadeOnly.value = key.startsWith('notice') || Boolean(previous?.startsWith('notice'))
}, { flush: 'pre' })

// --- After a submit: back to the route, then the station morphs -----------

function nameOf(itemId) {
  return items.value.find(item => item.id === itemId)?.station?.name ?? ''
}

function announceProgress(prefix) {
  const progress = payload.value?.progress
  const line = progress ? t('employees.portal.handed_in', { done: progress.done, total: progress.total }) : ''
  say([prefix, line].filter(Boolean).join('. '))
}

function flushPending() {
  clearTimeout(pendingTimer)
  pendingTimer = null
  if (!pending) return
  const { kind, data } = pending
  pending = null
  if (kind === 'result') {
    mergeResult(data)
    announceProgress(t('employees.portal.announce.submitted', { name: nameOf(data?.item?.id) }))
  } else {
    applyPayload(data)
    announceProgress(t('employees.portal.announce.filed'))
  }
}

function wouldFinish(result) {
  if (result?.completed) return true
  return everyHandedIn(items.value.map(item => (item.id === result?.item?.id ? { ...item, ...result.item } : item)))
}

// The route is shown first with the old state, and the station changes once
// it is on screen: that is when the morph and the green segment read.
function onSubmitted(result) {
  direction.value = 'forward'
  if (scoped.value || wouldFinish(result)) {
    mergeResult(result)
    homeScroll = 0
    if (!scoped.value) goHome()
    announceProgress(t('employees.portal.announce.submitted', { name: nameOf(result?.item?.id) }))
    return
  }
  pending = { kind: 'result', data: result }
  goHome()
  pendingTimer = setTimeout(flushPending, 1000)
}

function onBundleConfirmed(data) {
  if (data?.items) {
    pending = { kind: 'payload', data }
    pendingTimer = setTimeout(flushPending, 1000)
  }
  goHome()
}

// --- Transitions ----------------------------------------------------------

const transitionName = computed(() => {
  if (reducedMotion.value || fadeOnly.value) return 'portal-fade'
  return direction.value === 'back' ? 'portal-pop' : 'portal-push'
})

function targetScroll() {
  return view.value === 'home' || view.value === 'done' ? homeScroll : 0
}

// The leaving view is lifted out of the flow and held where the reader saw
// it, while the page scrolls to where the entering view begins.
function onBeforeLeave(el) {
  el.style.position = 'absolute'
  el.style.insetInline = '0'
  el.style.top = `${targetScroll() - window.scrollY}px`
  el.style.pointerEvents = 'none'
}

function onEnter(el) {
  window.scrollTo({ top: targetScroll(), behavior: 'instant' })
  el.querySelector('[data-portal-heading]')?.focus({ preventScroll: true })
}

function onAfterEnter() {
  if (view.value === 'home' && pending) flushPending()
}

function noop() {}

onMounted(() => {
  reducedMotion.value = prefersReducedMotion()
  // iOS applies :active styles only when the page listens for touches.
  document.addEventListener('touchstart', noop, { passive: true })
  load()
})

onBeforeUnmount(() => {
  disposed = true
  clearTimeout(pendingTimer)
  document.removeEventListener('touchstart', noop)
})
</script>

<style>
/* Focus moves to each view's heading for screen readers; it is not a control, so no ring. */
.employee-portal [data-portal-heading]:focus {
  outline: none;
  box-shadow: none;
}

/* The sticky action bar owns the bottom of the screen: keep focused fields above it. */
html:has(.employee-portal) {
  scroll-padding-block-end: 132px;
}

.employee-portal {
  --portal-pad: 16px;
  --end: -1;
  min-block-size: 100dvh;
  background: var(--color-surface-muted);
  color: var(--color-ink-900);
  -webkit-text-size-adjust: 100%;
}

.employee-portal__frame {
  position: relative;
  max-inline-size: 40rem;
  min-block-size: 100dvh;
  margin-inline: auto;
  overflow-x: clip;
}

.employee-portal__view {
  position: relative;
  display: flex;
  flex-direction: column;
  min-block-size: 100dvh;
  padding-block-start: 20px;
  padding-inline: var(--portal-pad);
  background: var(--color-surface-muted);
}

.employee-portal__view > * {
  flex: 1;
}

@media (min-width: 640px) {
  .employee-portal {
    --portal-pad: 24px;
  }

  .employee-portal__view {
    padding-block-start: 32px;
  }
}

/* The primary action of every view: full width, 52px, pressed on touch. */
.employee-portal .portal-cta {
  justify-content: center;
  min-block-size: 52px;
  border-radius: var(--radius-lg);
  font-size: var(--text-md);
  font-weight: var(--weight-semibold);
  transition: transform var(--dur-fast) var(--ease-out), background-color var(--dur-fast) var(--ease-out);
}

.employee-portal .portal-cta:active:not(:disabled) {
  transform: scale(0.985);
}

.employee-portal button {
  -webkit-tap-highlight-color: transparent;
  touch-action: manipulation;
}

/* Push: the new view comes in from the inline end over the old one, which
 * slips a little toward the inline start; pop is the same in reverse.
 * --end is the sign of "toward the inline end" on the x axis (-1 in RTL). */
.employee-portal[dir='ltr'] {
  --end: 1;
}

.portal-push-enter-active,
.portal-push-leave-active,
.portal-pop-enter-active,
.portal-pop-leave-active {
  transition:
    transform 380ms cubic-bezier(0.32, 0.72, 0, 1),
    opacity 380ms cubic-bezier(0.32, 0.72, 0, 1);
  will-change: transform;
}

.portal-push-enter-active,
.portal-pop-leave-active {
  z-index: 2;
  box-shadow: 0 0 32px rgb(21 21 28 / 0.08);
}

.portal-push-leave-active,
.portal-pop-enter-active {
  z-index: 1;
}

.portal-push-enter-from,
.portal-pop-leave-to {
  transform: translateX(calc(var(--end) * 100%));
}

.portal-push-leave-to,
.portal-pop-enter-from {
  opacity: 0.6;
  transform: translateX(calc(var(--end) * -30%));
}

/* Reduced motion and loading: a short crossfade, no travel (the class
 * specificity and !important beat the global 0.001ms rule). */
.employee-portal .portal-fade-enter-active,
.employee-portal .portal-fade-leave-active {
  transition: opacity 180ms linear !important;
}

.employee-portal .portal-fade-enter-from,
.employee-portal .portal-fade-leave-to {
  opacity: 0;
}

@media (prefers-contrast: more) {
  .employee-portal,
  .employee-portal__view {
    background: var(--color-surface);
  }
}

@media (forced-colors: active) {
  .employee-portal__view {
    background: Canvas;
  }
}
</style>
