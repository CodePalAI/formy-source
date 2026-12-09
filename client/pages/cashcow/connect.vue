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
        >·</span> <span class="font-normal text-ink-600">חיבור חנות מקאשקאו</span>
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
          class="cc-press mt-6"
          color="neutral"
          variant="outline"
          @click="closeWindow"
        >
          סגירת החלון
        </UButton>
      </template>

      <template v-else-if="view === 'auth'">
        <h1 class="text-balance text-[1.25rem] font-semibold leading-snug text-ink-950">
          כדי לחבר את <span class="text-brand-700">{{ storeName }}</span>, נכנסים ל-Formy
        </h1>
        <p class="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
          אין לכם עדיין חשבון? ניצור אחד עם הפרטים של החנות, וזה לוקח פחות מדקה.
        </p>
        <div class="mt-6 grid gap-2.5">
          <UButton
            size="xl"
            block
            class="cc-press min-h-12"
            @click="goRegister"
          >
            יצירת חשבון ב-Formy
          </UButton>
          <UButton
            size="xl"
            block
            color="neutral"
            variant="outline"
            class="cc-press min-h-12"
            @click="goLogin"
          >
            כבר יש לי חשבון
          </UButton>
        </div>
        <StoreLine
          :store="preview?.store"
          class="mt-6"
        />
      </template>

      <template v-else-if="view === 'consent'">
        <h1 class="text-balance text-[1.25rem] font-semibold leading-snug text-ink-950">
          לחבר את <span class="text-brand-700">{{ storeName }}</span> ל-Formy?
        </h1>
        <StoreLine
          :store="preview?.store"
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
              class="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-[0.9375rem] t-fast"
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
          החנות תתחבר לסביבת העבודה <span class="font-semibold text-ink-950">{{ adminWorkspaces[0].name }}</span>
        </p>
        <p
          v-else
          class="mt-6 rounded-xl bg-amber-50 px-4 py-3 text-[0.9375rem] text-amber-900"
        >
          אין לכם סביבת עבודה שאתם מנהלים בה, ורק מנהלים יכולים לחבר חנות. בקשו ממנהל של הסביבה לחבר, או צרו סביבה משלכם ב-Formy.
        </p>

        <ul class="mt-6 grid gap-2 text-[0.8125rem] leading-relaxed text-ink-700">
          <li class="flex gap-2">
            <UIcon
              name="i-heroicons-check-20-solid"
              class="mt-0.5 size-4 shrink-0 text-brand-600"
              aria-hidden="true"
            />
            תוכלו להציג בחנות טפסים מסביבת העבודה הזו.
          </li>
          <li class="flex gap-2">
            <UIcon
              name="i-heroicons-check-20-solid"
              class="mt-0.5 size-4 shrink-0 text-brand-600"
              aria-hidden="true"
            />
            תוכלו לשלוח ללקוחות טפסים לחתימה אחרי רכישה, עם פרטי ההזמנה.
          </li>
          <li class="flex gap-2">
            <UIcon
              name="i-heroicons-check-20-solid"
              class="mt-0.5 size-4 shrink-0 text-brand-600"
              aria-hidden="true"
            />
            מנהלי הסביבה יקבלו על כך מייל, ואפשר לנתק בכל רגע.
          </li>
        </ul>

        <p
          v-if="approveError"
          class="mt-5 text-[0.8125rem] text-red-700"
          role="alert"
        >
          {{ approveError }}
        </p>

        <div class="mt-6 grid gap-2.5">
          <UButton
            size="xl"
            block
            class="cc-press min-h-12"
            :loading="approving"
            :disabled="approving || !selectedId"
            @click="approve"
          >
            חיבור החנות
          </UButton>
          <UButton
            v-if="canClose"
            size="lg"
            block
            color="neutral"
            variant="ghost"
            class="cc-press"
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
          החנות חוברה ל-Formy
        </h1>
        <p class="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
          {{ canClose ? 'חוזרים לקאשקאו…' : 'אפשר לסגור את החלון ולחזור לניהול החנות בקאשקאו.' }}
        </p>
      </template>
    </section>
  </div>
</template>

<script setup>
import { h } from 'vue'
import { cashcowLinkApi } from '~/api/cashcow'
import { LINKED_MESSAGE } from '~/composables/cashcow/useCashCowLink'
import { readableMessage } from '~/lib/server-message'

/*
 * The popup that links a CashCow store to a Formy workspace.
 *
 * It runs first-party on formy.co.il, where the merchant can actually sign
 * in, and is the only place the link is approved. It is never framed
 * (frame-ancestors 'none': it is an approval screen) and is a credential page
 * for every tracker, because its address carries the link state.
 */
definePageMeta({
  layout: 'cashcow',
})

useHead({
  title: 'חיבור חנות ל-Formy',
})

const route = useRoute()
const { isAuthenticated } = useCurrentActor()
const { list: listWorkspaces } = useWorkspaces()
const workspacesQuery = listWorkspaces()

const state = computed(() => (typeof route.query.state === 'string' && /^[A-Za-z0-9]{48}$/.test(route.query.state) ? route.query.state : null))
const preview = ref(null)
const previewFailed = ref(null)
const approving = ref(false)
const approveError = ref(null)
const done = ref(false)
const selectedId = ref(null)
const canClose = ref(false)

const storeName = computed(() => preview.value?.store?.name || 'החנות שלכם')

const adminWorkspaces = computed(() => (workspacesQuery.data.value || []).filter((workspace) => workspace.is_admin))

watch(adminWorkspaces, (list) => {
  if (!selectedId.value && list.length) selectedId.value = list[0].id
}, { immediate: true })

const PROBLEMS = {
  missing: { title: 'הקישור לא שלם', body: 'חזרו לניהול החנות בקאשקאו ולחצו שוב על "חיבור ל-Formy".' },
  not_found: { title: 'בקשת החיבור לא נמצאה', body: 'חזרו לניהול החנות בקאשקאו ולחצו שוב על "חיבור ל-Formy".' },
  expired: { title: 'עבר יותר מדי זמן', body: 'מטעמי אבטחה, בקשת חיבור תקפה לרבע שעה. חזרו לקאשקאו ולחצו שוב על "חיבור ל-Formy".' },
  cancelled: { title: 'בקשת החיבור בוטלה', body: 'אם עדיין רוצים לחבר את החנות, חזרו לקאשקאו ולחצו שוב על "חיבור ל-Formy".' },
  approved: { title: 'החנות כבר מחוברת', body: 'אפשר לסגור את החלון ולחזור לניהול החנות בקאשקאו.' },
  network: { title: 'לא הצלחנו לטעון את בקשת החיבור', body: 'בדקו את החיבור לאינטרנט ורעננו את הדף.' },
}

const problem = computed(() => {
  if (!state.value) return PROBLEMS.missing
  if (previewFailed.value) return PROBLEMS[previewFailed.value] || PROBLEMS.network
  const status = preview.value?.link_request?.status
  return PROBLEMS[status] || null
})

const view = computed(() => {
  if (done.value) return 'done'
  if (!state.value || previewFailed.value) return 'problem'
  if (!preview.value) return 'loading'
  if (preview.value.link_request?.status !== 'pending') return 'problem'
  if (!isAuthenticated.value) return 'auth'
  if (workspacesQuery.isLoading.value) return 'loading'
  return 'consent'
})

function intendedHere() {
  useCookie('intended_url', { maxAge: 60 * 30, sameSite: 'lax', path: '/' }).value = `/cashcow/connect?state=${state.value}`
}

function goRegister() {
  intendedHere()
  const query = {}
  if (preview.value?.store?.owner_email) query.email = preview.value.store.owner_email
  if (preview.value?.store?.owner_name) query.name = preview.value.store.owner_name
  navigateTo({ name: 'register', query })
}

function goLogin() {
  intendedHere()
  const query = {}
  if (preview.value?.store?.owner_email) query.email = preview.value.store.owner_email
  navigateTo({ name: 'login', query })
}

function closeWindow() {
  try {
    window.close()
  } catch {
    // Not a window we opened; the text already says what to do.
  }
}

function approve() {
  if (!selectedId.value || !state.value) return
  approving.value = true
  approveError.value = null

  cashcowLinkApi.approve(state.value, selectedId.value)
    .then(() => {
      done.value = true
      useCookie('intended_url').value = null
      try {
        window.opener?.postMessage({ type: LINKED_MESSAGE }, window.location.origin)
      } catch {
        // The settings page also polls; it will notice either way.
      }
      if (canClose.value) setTimeout(closeWindow, 1400)
    })
    .catch((error) => {
      approveError.value = readableMessage(error?.data?.message)
        || 'החיבור לא הצליח. נסו שוב, ואם זה חוזר, חזרו לקאשקאו והתחילו מחדש.'
    })
    .finally(() => {
      approving.value = false
    })
}

onMounted(() => {
  canClose.value = Boolean(window.opener) && window.opener !== window
  if (!state.value) return

  cashcowLinkApi.preview(state.value)
    .then((payload) => {
      preview.value = payload
    })
    .catch((error) => {
      const code = String(error?.data?.code || '')
      previewFailed.value = code === 'cashcow.link.not_found' ? 'not_found' : 'network'
    })
})

const StoreLine = (props) => {
  const store = props.store
  if (!store) return null
  let host = store.url || ''
  try {
    host = store.url ? new URL(store.url).host : ''
  } catch {
    // Keep what CashCow sent.
  }
  return h('p', { class: 'flex flex-wrap items-center gap-x-2 text-[0.8125rem] text-ink-500' }, [
    h('span', null, 'חנות בקאשקאו'),
    host ? h('span', { 'aria-hidden': 'true' }, '·') : null,
    host ? h('bdi', { dir: 'ltr', class: 'text-ink-700' }, host) : null,
  ])
}
StoreLine.props = ['store']
</script>
