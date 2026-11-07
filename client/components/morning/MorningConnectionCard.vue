<template>
  <article
    class="grid gap-3 rounded-xl border bg-white p-4"
    :class="problem ? 'border-red-200' : 'border-ink-200'"
    :aria-labelledby="nameId"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="grid min-w-0 gap-0.5">
        <div
          v-if="renaming"
          class="grid max-w-sm gap-2"
        >
          <TextInput
            ref="renameInput"
            v-model="draftName"
            :name="`morning_connection_name_${connection.id}`"
            label="שם לחיבור"
            :max-char-limit="120"
            wrapper-class="mb-0"
            @input-filled="saveName"
            @keydown.esc.prevent="stopRenaming"
          />
          <div class="flex flex-wrap gap-2">
            <UButton
              size="sm"
              :loading="busy === 'rename'"
              class="max-sm:min-h-11"
              @click="saveName"
            >
              שמירה
            </UButton>
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              class="max-sm:min-h-11"
              @click="stopRenaming"
            >
              ביטול
            </UButton>
          </div>
        </div>
        <template v-else>
          <h4
            :id="nameId"
            class="truncate text-[0.9375rem] font-semibold text-ink-800"
          >
            <bdi>{{ connection.name }}</bdi>
          </h4>
          <p
            v-if="showEmail"
            class="truncate text-[0.8125rem] text-ink-600"
          >
            <bdi dir="ltr">{{ connection.morning_email }}</bdi>
          </p>
        </template>
        <p
          v-if="connection.environment === 'sandbox'"
          class="text-xs font-medium text-ink-500"
        >
          סביבת הבדיקות של מורנינג
        </p>
      </div>
      <UBadge
        :color="status.color"
        variant="subtle"
        size="sm"
        class="shrink-0"
      >
        {{ status.label }}
      </UBadge>
    </div>

    <p
      v-if="connection.is_additional_key"
      class="max-w-prose text-[0.8125rem] leading-relaxed text-ink-700"
    >
      באותו אישור התקבל חיבור נוסף. ייתכן שהוא שייך לעסק אחר שלכם במורנינג: פתחו מסמך לדוגמה, בדקו את פרטי העסק שמופיעים בו ותנו לחיבור שם. אם אין בו צורך, אפשר להסיר אותו.
    </p>

    <dl
      v-if="facts.length"
      class="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]"
    >
      <div
        v-for="fact in facts"
        :key="fact.key"
        class="flex gap-1"
      >
        <dt class="text-ink-500">
          {{ fact.label }}
        </dt>
        <dd class="font-medium text-ink-700">
          <bdi :dir="fact.ltr ? 'ltr' : undefined">{{ fact.value }}</bdi>
        </dd>
      </div>
    </dl>

    <p
      v-if="formsLabel"
      class="text-[0.8125rem] text-ink-600"
    >
      {{ formsLabel }}
    </p>

    <details
      v-if="connection.status === 'verified' && connection.business?.tax_authority_connected === false"
      class="group max-w-prose text-[0.8125rem] text-ink-700"
    >
      <summary class="flex min-h-9 cursor-pointer items-center gap-1 font-medium text-ink-700 marker:content-none">
        <UIcon
          name="i-heroicons-information-circle"
          class="size-4 text-brand-600"
          aria-hidden="true"
        />
        אין חיבור לרשות המסים במורנינג — חשוב אם אתם מפיקים חשבוניות מס
      </summary>
      <div class="mt-1 grid gap-1 ps-5 leading-relaxed">
        <p>עוסק מורשה, עמותה או חברה צריכים מספר הקצאה על חשבוניות מס מסוימות. מורנינג מבקשת אותו מרשות המסים כשהחשבון מחובר אליה:</p>
        <ol class="list-decimal ps-4">
          <li
            v-for="step in TAX_AUTHORITY_STEPS"
            :key="step"
          >
            {{ step }}
          </li>
        </ol>
        <a
          :href="MORNING_TAX_AUTHORITY_VIDEO_URL"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-9 w-fit items-center font-medium text-brand-700 underline underline-offset-4"
        >סרטון ההסבר של מורנינג<span class="sr-only"> (נפתח בלשונית חדשה)</span></a>
      </div>
    </details>

    <div
      v-if="problem"
      ref="problemBox"
      tabindex="-1"
      class="grid max-w-xl gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-3 text-[0.8125rem] leading-relaxed text-red-700 outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:px-4"
    >
      <p class="text-[0.9375rem] font-semibold text-red-800">
        {{ problem.title }}
      </p>
      <p>{{ problem.body }}</p>
    </div>

    <p
      v-if="connection.status === 'pending'"
      class="flex items-center gap-2 text-[0.8125rem] text-ink-600"
    >
      <UIcon
        name="i-heroicons-arrow-path"
        class="size-4 animate-spin text-brand-600 motion-reduce:animate-none"
        aria-hidden="true"
      />
      בודקים את החיבור מול מורנינג…
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="problem && canManage">
        <UButton
          v-if="problem.action === 'reconnect'"
          size="sm"
          class="max-sm:min-h-11"
          @click="emit('reconnect', connection)"
        >
          חיבור מחדש
        </UButton>
        <UButton
          v-else
          size="sm"
          class="max-sm:min-h-11"
          :loading="busy === 'recheck'"
          @click="emit('recheck', connection)"
        >
          בדיקה מחדש
        </UButton>
      </template>

      <MorningSampleLink
        v-if="connection.status === 'verified' && canManage"
        :workspace-id="workspaceId"
        :connection-id="connection.id"
        @stopped="onSampleStopped"
      />

      <!-- Asks Morning about the key itself, never a remembered answer: how
           an owner who just removed Formy inside Morning sees it at once. -->
      <UButton
        v-if="connection.status === 'verified' && canManage"
        size="sm"
        color="neutral"
        variant="ghost"
        class="max-sm:min-h-11"
        :loading="busy === 'recheck'"
        :disabled="busy === 'recheck'"
        @click="recheckConnected"
      >
        בדיקה מחדש
      </UButton>

      <UButton
        v-if="canManage && !renaming"
        size="sm"
        color="neutral"
        variant="ghost"
        class="max-sm:min-h-11"
        @click="startRenaming"
      >
        {{ hasOwnName ? 'שינוי שם' : 'מתן שם' }}
      </UButton>

      <UButton
        v-if="connection.is_additional_key && !connection.forms_count && !connection.trashed_forms_count && canDisconnect"
        size="sm"
        color="error"
        variant="ghost"
        class="max-sm:min-h-11"
        :loading="busy === 'remove'"
        @click="emit('remove', connection)"
      >
        הסרה
      </UButton>
      <UButton
        v-else-if="canDisconnect"
        size="sm"
        color="error"
        variant="ghost"
        class="max-sm:min-h-11 sm:ms-auto"
        @click="emit('disconnect', connection)"
      >
        ניתוק
      </UButton>
    </div>
  </article>
</template>

<script setup>
import { computed, nextTick, ref, useId, watch } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import MorningSampleLink from './MorningSampleLink.vue'
import {
  MORNING_TAX_AUTHORITY_VIDEO_URL,
  TAX_AUTHORITY_STEPS,
  businessFacts,
  connectionProblem,
  connectionStatus,
} from '~/lib/morning/connect-copy.js'

/**
 * One Morning connection: whose it is (its name and the Morning email that
 * approved it), whether it works, the business facts Morning reported, and
 * the one action that fixes it when it does not.
 */
const props = defineProps({
  connection: { type: Object, required: true },
  workspaceId: { type: Number, required: true },
  canManage: { type: Boolean, default: false },
  canDisconnect: { type: Boolean, default: false },
  busy: { type: String, default: null },
})

// `changed`: this connection's state moved under the owner (Morning refused
// it while showing a sample), so the list should be read again.
const emit = defineEmits(['rename', 'recheck', 'reconnect', 'disconnect', 'remove', 'changed'])

const nameId = useId()
const renameInput = ref(null)
const renaming = ref(false)
const draftName = ref('')
const problemBox = ref(null)
// Until when a problem appearing on this card should take focus: shortly
// after the owner's own action, never on a later background refresh.
let focusProblemUntil = 0

const status = computed(() => connectionStatus(props.connection))
const problem = computed(() => connectionProblem(props.connection))

/**
 * The sample button the owner just pressed goes away once the connection is
 * known to be broken; focus moves to the explanation that replaces it, which
 * names the fix.
 */
function onSampleStopped () {
  focusProblemUntil = Date.now() + 10_000
  emit('changed', props.connection)
}

// Likewise for "check again" on a working connection: when Morning refuses
// the key, the button goes with the working state. The window opens when the
// answer arrives (the card stops being busy), however long Morning took.
let awaitingRecheck = false

function recheckConnected () {
  awaitingRecheck = true
  emit('recheck', props.connection)
}

watch(() => props.busy, (now, before) => {
  if (before !== 'recheck' || now === 'recheck' || !awaitingRecheck) return
  awaitingRecheck = false
  focusProblemUntil = Date.now() + 10_000
})

watch(problem, (now) => {
  if (!now || Date.now() > focusProblemUntil) return
  focusProblemUntil = 0
  nextTick(() => problemBox.value?.focus?.())
})
const hasOwnName = computed(() => props.connection.name && props.connection.name !== props.connection.morning_email)
const showEmail = computed(() => Boolean(props.connection.morning_email) && hasOwnName.value)

const dateFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric' })
const facts = computed(() => businessFacts(props.connection.business, {
  formatDate: (value) => {
    const date = new Date(value)

    return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
  },
}))

const formsLabel = computed(() => {
  const count = props.connection.forms_count
  if (typeof count !== 'number') return null
  if (count === 0) return 'עדיין אף טופס לא משתמש בחיבור הזה.'
  if (count === 1) return 'טופס אחד מפיק מסמכים דרך החיבור הזה.'

  return `${count} טפסים מפיקים מסמכים דרך החיבור הזה.`
})

function startRenaming () {
  draftName.value = hasOwnName.value ? props.connection.name : ''
  renaming.value = true
  nextTick(() => {
    const root = renameInput.value?.$el ?? renameInput.value
    root?.querySelector?.('input')?.focus()
  })
}

function stopRenaming () {
  renaming.value = false
}

function saveName () {
  const name = draftName.value.trim()
  if (name === '') {
    stopRenaming()

    return
  }
  emit('rename', props.connection, name)
  renaming.value = false
}
</script>
