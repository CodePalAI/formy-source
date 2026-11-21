<template>
  <div
    id="public-form"
    class="flex min-h-screen flex-col"
  >
    <div
      v-if="view === 'loading'"
      class="mx-auto mt-10 w-full max-w-[30rem] px-5"
      aria-hidden="true"
    >
      <USkeleton class="h-6 w-2/3 rounded-md" />
      <USkeleton class="mt-3 h-4 w-full rounded-md" />
      <USkeleton class="mt-8 h-12 w-full rounded-xl" />
      <USkeleton class="mt-3 h-12 w-full rounded-xl" />
    </div>

    <section
      v-else-if="view === 'state'"
      class="mx-auto mt-10 w-full max-w-[30rem] px-5 sm:mt-16"
      aria-live="polite"
    >
      <div class="rounded-2xl border border-ink-100 bg-white p-6 shadow-[0_18px_40px_-28px_rgba(21,21,28,0.35)] sm:p-7">
        <span
          class="grid size-11 place-items-center rounded-full"
          :class="stateCopy.tone === 'done' ? 'bg-green-50 text-green-700' : 'bg-ink-50 text-ink-600'"
          aria-hidden="true"
        >
          <UIcon
            :name="stateCopy.icon"
            class="size-6"
          />
        </span>
        <h1 class="mt-4 text-balance text-[1.25rem] font-semibold text-ink-950">
          {{ stateCopy.title }}
        </h1>
        <p class="mt-2 text-[0.9375rem] leading-relaxed text-ink-600">
          {{ stateCopy.body }}
        </p>
        <UButton
          v-if="stateCopy.retry"
          class="mt-6"
          color="neutral"
          variant="outline"
          :loading="loading"
          @click="load"
        >
          ניסיון נוסף
        </UButton>
      </div>
    </section>

    <template v-else>
      <div
        v-if="greeting"
        class="mx-auto mt-6 w-full max-w-[44rem] px-5 sm:mt-8"
      >
        <div class="rounded-xl border border-brand-100 bg-brand-50/70 px-4 py-3 text-[0.9375rem] leading-relaxed text-ink-800">
          <p class="font-semibold text-ink-950">
            {{ greeting.title }}
          </p>
          <p
            v-if="greeting.body"
            class="mt-0.5 text-ink-700"
          >
            {{ greeting.body }}
          </p>
        </div>
      </div>
      <OpenCompleteForm
        :form="personalizedForm"
        :fill-link="fillLink"
        class="w-full grow min-h-0"
        :mode="FormMode.LIVE"
      />
    </template>
  </div>
</template>

<script setup>
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'
import { FormMode } from '~/lib/forms/FormModeStrategy.js'
import { formsApi } from '~/api/forms'
import { validatePublicFormResponse } from '~/lib/forms/public-form-loading.js'
import { fillLinkGreeting, personalizeFillLinkForm, fillLinkProblem } from '~/lib/forms/fill-link.js'

/*
 * A personal fill link: one form, sent to one person, already holding what
 * the sender knows about them (Formy for Fireberry, or the external API).
 *
 * The address carries nothing but the token. The opening values arrive by
 * POST and seed the form the way a prefilled link would, and each field gets
 * this person's mode: asked, shown to confirm, shown locked, or not asked at
 * all because it is already known. The server keeps known and locked values
 * whatever the browser sends, so hiding them here is about not asking twice,
 * not about trust.
 *
 * Never framed, never cached, shared with no analytics or chat
 * (server/plugins/embeddable.js, lib/fireberry/routes.js).
 */
definePageMeta({
  layout: 'empty',
})

useHead({
  title: 'טופס אישי',
  meta: [{ name: 'robots', content: 'noindex, nofollow' }, { name: 'referrer', content: 'no-referrer' }],
})

const route = useRoute()
const token = computed(() => (typeof route.params.token === 'string' && /^[A-Za-z0-9]{32}$/.test(route.params.token) ? route.params.token : null))

const loading = ref(true)
const payload = ref(null)
const form = ref(null)
const problem = ref(null)

const STATES = {
  not_found: {
    icon: 'i-heroicons-link-slash-20-solid',
    title: 'הקישור לא נמצא',
    body: 'בדקו שהקישור הועתק במלואו, או בקשו קישור חדש ממי ששלח אותו.',
  },
  expired: {
    icon: 'i-heroicons-clock-20-solid',
    title: 'תוקף הקישור פג',
    body: 'כדי למלא את הטופס, בקשו קישור חדש ממי ששלח אותו.',
  },
  cancelled: {
    icon: 'i-heroicons-x-mark-20-solid',
    title: 'הבקשה בוטלה',
    body: 'מי ששלח את הקישור ביטל אותו. אם זו טעות, פנו אליו ישירות.',
  },
  completed: {
    tone: 'done',
    icon: 'i-heroicons-check-20-solid',
    title: 'הטופס כבר מולא',
    body: 'התשובות התקבלו. תודה!',
  },
  network: {
    icon: 'i-heroicons-wifi-20-solid',
    title: 'לא הצלחנו לטעון את הטופס',
    body: 'בדקו את החיבור לאינטרנט ונסו שוב.',
    retry: true,
  },
}

const view = computed(() => {
  if (loading.value) return 'loading'
  if (problem.value || !payload.value || !form.value) return 'state'
  return 'form'
})

const stateCopy = computed(() => STATES[problem.value] || STATES.not_found)
const fillLink = computed(() => (payload.value ? { token: token.value, params: payload.value.params || [] } : null))
const personalizedForm = computed(() => personalizeFillLinkForm(form.value, payload.value?.modes))
const greeting = computed(() => fillLinkGreeting(payload.value))

function load() {
  if (!token.value) {
    problem.value = 'not_found'
    loading.value = false
    return
  }
  loading.value = true
  problem.value = null

  formsApi.openFillLink(token.value)
    .then((opened) => {
      payload.value = opened
      const blocked = fillLinkProblem(opened?.status)
      if (blocked) {
        problem.value = blocked
        return null
      }
      return formsApi.publicGet(opened.form_slug).then((loaded) => {
        form.value = validatePublicFormResponse(loaded)
      })
    })
    .catch((error) => {
      const status = error?.response?.status ?? error?.status ?? error?.statusCode
      problem.value = Number(status) === 404 ? 'not_found' : 'network'
    })
    .finally(() => {
      loading.value = false
    })
}

onMounted(load)
</script>
