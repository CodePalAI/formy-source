<template>
  <div class="mx-auto w-full max-w-[30rem] px-5 py-10 sm:py-14">
    <div class="flex items-center gap-3">
      <img
        src="/img/logo-96.png"
        alt=""
        width="36"
        height="36"
        class="size-9 rounded-lg"
      >
      <p class="text-[0.9375rem] font-semibold text-ink-950">
        Formy <span
          class="font-normal text-ink-500"
          aria-hidden="true"
        >·</span> <span class="font-normal text-ink-600">חיבור מפיירברי</span>
      </p>
    </div>

    <section
      class="mt-7 rounded-2xl border border-ink-100 bg-white p-6 shadow-[0_18px_40px_-28px_rgba(21,21,28,0.35)] sm:p-7"
      aria-live="polite"
    >
      <div
        v-if="view === 'loading'"
        class="grid gap-3"
        aria-hidden="true"
      >
        <USkeleton class="h-7 w-3/4 rounded-md" />
        <USkeleton class="h-4 w-full rounded-md" />
        <USkeleton class="mt-3 h-12 w-full rounded-xl" />
      </div>

      <template v-else-if="view === 'problem'">
        <h1 class="text-[1.25rem] font-semibold text-ink-950">
          {{ problem.title }}
        </h1>
        <p class="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
          {{ problem.body }}
        </p>
        <UButton
          v-if="canClose"
          class="mt-6"
          color="neutral"
          variant="outline"
          @click="closeWindow"
        >
          סגירת החלון
        </UButton>
      </template>

      <template v-else-if="view === 'auth'">
        <h1 class="text-balance text-[1.25rem] font-semibold leading-snug text-ink-950">
          כדי לחבר את פיירברי, נכנסים <span class="whitespace-nowrap">ל-Formy</span>
        </h1>
        <p class="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
          החלון נפתח מתוך פיירברי. אחרי הכניסה מאשרים את החיבור בלחיצה אחת.
        </p>
        <div class="mt-6 grid gap-2.5">
          <UButton
            size="xl"
            block
            class="min-h-12"
            @click="goLogin"
          >
            כניסה <span class="whitespace-nowrap">ל-Formy</span>
          </UButton>
          <UButton
            size="xl"
            block
            color="neutral"
            variant="outline"
            class="min-h-12"
            @click="goRegister"
          >
            אין לי חשבון עדיין
          </UButton>
        </div>
        <RequestLine
          :fireberry="preview?.fireberry"
          class="mt-6"
        />
      </template>

      <template v-else-if="view === 'consent'">
        <h1 class="text-balance text-[1.25rem] font-semibold leading-snug text-ink-950">
          לחבר את פיירברי <span class="whitespace-nowrap">ל-Formy?</span>
        </h1>
        <RequestLine
          :fireberry="preview?.fireberry"
          class="mt-2"
        />

        <fieldset
          v-if="adminWorkspaces.length > 1"
          class="mt-6"
        >
          <legend class="text-[0.8125rem] font-medium text-ink-700">
            לאיזו סביבת עבודה?
          </legend>
          <div class="mt-2 grid gap-2">
            <label
              v-for="workspace in adminWorkspaces"
              :key="workspace.id"
              class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[0.9375rem] transition-colors duration-150"
              :class="selectedId === workspace.id ? 'border-brand-500 bg-brand-50/60 text-ink-950' : 'border-ink-200 text-ink-800 hover:border-ink-300'"
            >
              <input
                v-model="selectedId"
                type="radio"
                name="workspace"
                :value="workspace.id"
                class="size-4"
              >
              <span class="truncate">{{ workspace.name }}</span>
            </label>
          </div>
        </fieldset>
        <p
          v-else-if="adminWorkspaces.length === 1"
          class="mt-6 rounded-xl bg-ink-50 px-4 py-3 text-[0.9375rem] text-ink-700"
        >
          פיירברי יתחבר לסביבת העבודה <span class="font-semibold text-ink-950">{{ adminWorkspaces[0].name }}</span>
        </p>
        <p
          v-else
          class="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-[0.9375rem] text-amber-900"
        >
          אין לכם סביבת עבודה שאתם מנהלים בה, ורק מנהלים יכולים לחבר את פיירברי. בקשו ממנהל של הסביבה, או צרו סביבה משלכם.
        </p>

        <ul class="mt-6 grid gap-2 text-[0.8125rem] leading-relaxed text-ink-700">
          <li
            v-for="line in consentLines"
            :key="line"
            class="flex gap-2"
          >
            <UIcon
              name="i-heroicons-check-20-solid"
              class="mt-0.5 size-4 shrink-0 text-brand-600"
              aria-hidden="true"
            />
            {{ line }}
          </li>
        </ul>

        <p
          v-if="approveError"
          class="mt-5 text-[0.8125rem] text-red-700"
          role="alert"
        >
          {{ approveError }}
        </p>

        <!--
          Approval completes only in the window Fireberry opened: the answer
          is posted to that window and to no other. A link opened any other
          way cannot connect anything, so it says where to start instead.
        -->
        <p
          v-if="!canClose"
          class="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-[0.9375rem] text-amber-900"
          role="status"
        >
          מטעמי אבטחה, מאשרים רק בחלון שנפתח מתוך פיירברי. חזרו לפיירברי, פתחו את Formy ובחרו "אישור בחלון של Formy".
        </p>

        <div class="mt-6 grid gap-2.5">
          <UButton
            size="xl"
            block
            class="min-h-12"
            :loading="approving"
            :disabled="approving || !selectedId || !canClose"
            @click="approve"
          >
            חיבור
          </UButton>
          <UButton
            v-if="canClose"
            size="lg"
            block
            color="neutral"
            variant="ghost"
            :disabled="approving"
            @click="closeWindow"
          >
            לא עכשיו
          </UButton>
        </div>
      </template>

      <template v-else-if="view === 'done'">
        <span
          class="grid size-11 place-items-center rounded-full bg-green-50 text-green-700"
          aria-hidden="true"
        >
          <UIcon
            name="i-heroicons-check-20-solid"
            class="size-6"
          />
        </span>
        <h1 class="mt-4 text-[1.25rem] font-semibold text-ink-950">
          פיירברי מחובר <span class="whitespace-nowrap">ל-Formy</span>
        </h1>
        <p class="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
          {{ canClose ? 'חוזרים לפיירברי…' : 'אפשר לסגור את החלון ולחזור לפיירברי.' }}
        </p>
      </template>
    </section>
  </div>
</template>

<script setup>
import { h } from 'vue'
import { fireberryLinkApi, FIREBERRY_APPROVED_MESSAGE } from '~/api/fireberry'
import { readStorageItem, removeStorageItem, writeStorageItem } from '~/lib/browser/safe-storage'
import { readableMessage } from '~/lib/server-message'

/*
 * The popup that links a Fireberry organization to a Formy workspace.
 *
 * Opened by a Formy component inside Fireberry for someone already signed in
 * to Formy (or willing to sign in here, first-party). The link state rides in
 * the fragment, so it never reaches a server log or a Referer; it is kept in
 * sessionStorage across a sign-in round trip and dropped from the address.
 * Never framed; a credential page for every tracker (lib/fireberry/routes.js).
 */
definePageMeta({
  layout: 'cashcow',
})

useHead({
  title: 'חיבור מפיירברי ל-Formy',
})

const STATE_KEY = 'formy:fireberry:connect-state'
const STATE_RE = /^[A-Za-z0-9]{48}$/

const { isAuthenticated } = useCurrentActor()

const state = ref(null)
const preview = ref(null)
const previewFailed = ref(null)
const approving = ref(false)
const approveError = ref(null)
const done = ref(false)
const selectedId = ref(null)
const canClose = ref(false)

const adminWorkspaces = computed(() => preview.value?.workspaces || [])

watch(adminWorkspaces, (list) => {
  if (!selectedId.value && list.length) selectedId.value = list[0].id
}, { immediate: true })

const consentLines = [
  'אנשי הצוות בפיירברי יוכלו לשלוח טפסים מסביבת העבודה הזו, מתוך כרטיסי לקוח ועסקה.',
  'תשובות שחוזרות ייכתבו לכרטיסים בפיירברי. שדה שכבר יש בו ערך לא ישתנה בלי אישור.',
  'אפשר לנתק בכל רגע מעמוד Formy בפיירברי.',
]

const PROBLEMS = {
  missing: { title: 'הקישור לא שלם', body: 'חזרו לפיירברי ולחצו שוב על "כבר יש לי Formy".' },
  not_found: { title: 'בקשת החיבור לא נמצאה', body: 'חזרו לפיירברי ולחצו שוב על "כבר יש לי Formy".' },
  expired: { title: 'עבר יותר מדי זמן', body: 'מטעמי אבטחה, בקשת חיבור תקפה לרבע שעה. חזרו לפיירברי והתחילו שוב.' },
  cancelled: { title: 'בקשת החיבור בוטלה', body: 'אם עדיין רוצים לחבר, חזרו לפיירברי והתחילו שוב.' },
  approved: { title: 'החיבור כבר אושר', body: 'אפשר לסגור את החלון ולחזור לפיירברי.' },
  consumed: { title: 'החיבור כבר הושלם', body: 'אפשר לסגור את החלון ולחזור לפיירברי.' },
  network: { title: 'לא הצלחנו לטעון את בקשת החיבור', body: 'בדקו את החיבור לאינטרנט ורעננו את הדף.' },
}

const problem = computed(() => {
  if (!state.value) return PROBLEMS.missing
  if (previewFailed.value) return PROBLEMS[previewFailed.value] || PROBLEMS.network
  const status = preview.value?.status
  return status && status !== 'pending' ? (PROBLEMS[status] || PROBLEMS.not_found) : null
})

const view = computed(() => {
  if (done.value) return 'done'
  if (!state.value || previewFailed.value) return 'problem'
  if (!preview.value) return 'loading'
  if (preview.value.status !== 'pending') return 'problem'
  if (!isAuthenticated.value) return 'auth'
  return 'consent'
})

function intendedHere() {
  useCookie('intended_url', { maxAge: 60 * 30, sameSite: 'lax', path: '/' }).value = '/fireberry/connect'
}

function goLogin() {
  intendedHere()
  navigateTo({ name: 'login' })
}

function goRegister() {
  intendedHere()
  const query = {}
  if (preview.value?.fireberry?.email) query.email = preview.value.fireberry.email
  if (preview.value?.fireberry?.user_name) query.name = preview.value.fireberry.user_name
  navigateTo({ name: 'register', query })
}

function closeWindow() {
  try {
    window.close()
  } catch {
    // Not a window we opened; the text already says what to do.
  }
}

function approve() {
  if (!selectedId.value || !state.value || !window.opener) return
  approving.value = true
  approveError.value = null

  fireberryLinkApi.approve(state.value, selectedId.value)
    .then((result) => {
      done.value = true
      useCookie('intended_url').value = null
      removeStorageItem('session', STATE_KEY)
      const target = result?.opener_origin
      try {
        // Exactly the component that asked, never '*': the server recorded
        // its origin when the request was made, and the one-time code that
        // finishes the connection goes to that window only.
        if (target && result?.exchange_code) {
          window.opener?.postMessage({ type: FIREBERRY_APPROVED_MESSAGE, code: result.exchange_code }, target)
        }
      } catch {
        // The opener went away; the component can start again.
      }
      if (canClose.value) setTimeout(closeWindow, 1400)
    })
    .catch((error) => {
      approveError.value = readableMessage(error?.data?.message)
        || 'החיבור לא הצליח. נסו שוב, ואם זה חוזר, חזרו לפיירברי והתחילו מחדש.'
    })
    .finally(() => {
      approving.value = false
    })
}

function readState() {
  const fromHash = new URLSearchParams(window.location.hash.replace(/^#/, '')).get('state')
  if (fromHash && STATE_RE.test(fromHash)) {
    writeStorageItem('session', STATE_KEY, fromHash)
    window.history.replaceState(window.history.state, '', window.location.pathname)
    return fromHash
  }
  const kept = readStorageItem('session', STATE_KEY)
  return kept && STATE_RE.test(kept) ? kept : null
}

function loadPreview() {
  if (!state.value) return
  fireberryLinkApi.preview(state.value)
    .then((payload) => {
      preview.value = payload
    })
    .catch((error) => {
      const code = String(error?.data?.code || '')
      previewFailed.value = code === 'fireberry.attempt_not_found' ? 'not_found' : 'network'
    })
}

onMounted(() => {
  canClose.value = Boolean(window.opener) && window.opener !== window
  state.value = readState()
  loadPreview()
})

// Signing in on this page brings the workspaces the preview could not list.
watch(isAuthenticated, (now, before) => {
  if (now && !before) loadPreview()
})

const RequestLine = (props) => {
  const fireberry = props.fireberry
  if (!fireberry) return null
  return h('p', { class: 'flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-ink-500' }, [
    h('span', null, 'משתמש בפיירברי'),
    fireberry.user_name ? h('span', { 'aria-hidden': 'true' }, '·') : null,
    fireberry.user_name ? h('bdi', { class: 'font-medium text-ink-700' }, fireberry.user_name) : null,
    fireberry.email ? h('span', { 'aria-hidden': 'true' }, '·') : null,
    fireberry.email ? h('bdi', { dir: 'ltr' }, fireberry.email) : null,
  ])
}
</script>
