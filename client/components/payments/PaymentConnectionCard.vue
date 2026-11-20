<template>
  <article
    class="grid gap-3 rounded-xl border bg-white p-4"
    :class="problem ? 'border-red-200' : 'border-ink-200'"
    :aria-labelledby="renaming ? undefined : nameId"
    :aria-label="renaming ? connection.label : undefined"
  >
    <div class="flex items-start justify-between gap-3">
      <div class="grid min-w-0 gap-1">
        <div
          v-if="renaming"
          class="grid max-w-sm gap-2"
        >
          <TextInput
            :id="`${nameId}-rename`"
            v-model="draftLabel"
            :name="`payment_connection_label_${connection.id}`"
            label="שם לחיבור"
            :max-char-limit="120"
            wrapper-class="mb-0"
            :ui="{ slots: { input: 'max-sm:min-h-11' } }"
            @input-filled="saveLabel"
            @keydown.esc.prevent="stopRenaming"
          />
          <div class="flex flex-wrap gap-2">
            <UButton
              size="sm"
              :loading="busy === 'rename'"
              class="max-sm:min-h-11"
              @click="saveLabel"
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
        <h4
          v-else
          :id="nameId"
          ref="heading"
          tabindex="-1"
          class="truncate text-[0.9375rem] font-semibold text-ink-800 outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <bdi>{{ connection.label }}</bdi>
        </h4>
        <UBadge
          v-if="connection.is_test"
          color="warning"
          variant="subtle"
          size="sm"
          class="w-fit"
        >
          מסוף בדיקה · לא גובה כסף
        </UBadge>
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

    <dl class="flex flex-wrap gap-x-4 gap-y-1 text-[0.8125rem]">
      <div
        v-for="fact in facts"
        :key="fact.key"
        class="flex gap-1"
      >
        <dt class="text-ink-500">
          {{ fact.label }}
        </dt>
        <dd class="font-medium text-ink-700">
          <bdi
            :dir="fact.ltr ? 'ltr' : undefined"
            :class="fact.ltr ? 'tabular-nums' : undefined"
          >{{ fact.value }}</bdi>
        </dd>
      </div>
    </dl>

    <p
      v-if="formsLabel"
      class="text-[0.8125rem] text-ink-600"
    >
      {{ formsLabel }}
    </p>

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
      בודקים את החיבור מול קארדקום…
    </p>

    <div class="flex flex-wrap items-center gap-2">
      <template v-if="canManage">
        <UButton
          size="sm"
          :color="problem?.action === 'check' ? 'primary' : 'neutral'"
          :variant="problem?.action === 'check' ? 'solid' : 'ghost'"
          class="max-sm:min-h-11"
          :loading="busy === 'check'"
          :disabled="Boolean(busy)"
          @click="emit('check', connection)"
        >
          בדיקת חיבור
        </UButton>
        <UButton
          size="sm"
          :color="problem?.action === 'update' ? 'primary' : 'neutral'"
          :variant="problem?.action === 'update' ? 'solid' : 'ghost'"
          class="max-sm:min-h-11"
          :disabled="Boolean(busy)"
          @click="emit('update', connection)"
        >
          עדכון פרטים
        </UButton>
        <UButton
          v-if="!renaming"
          size="sm"
          color="neutral"
          variant="ghost"
          class="max-sm:min-h-11"
          :disabled="Boolean(busy)"
          @click="startRenaming"
        >
          שינוי שם
        </UButton>
      </template>

      <!-- Nuxt UI's error red is 3.8:1 as text on white; red 700 clears 4.5:1. -->
      <UButton
        v-if="canDisconnect"
        size="sm"
        color="error"
        variant="ghost"
        class="text-red-700 dark:text-red-300 max-sm:min-h-11 sm:ms-auto"
        :disabled="Boolean(busy)"
        @click="emit('disconnect', connection)"
      >
        ניתוק
      </UButton>
    </div>
  </article>
</template>

<script setup>
import { computed, nextTick, ref, useId } from 'vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import {
  connectionProblem,
  connectionStatus,
  formsUsingLabel,
} from '~/lib/payments/cardcom-connect.js'

/**
 * One connected terminal: its name, whether it works, and the action that
 * fixes it when it does not. The API name is never shown, only that one is
 * stored.
 */
const props = defineProps({
  connection: { type: Object, required: true },
  canManage: { type: Boolean, default: false },
  canDisconnect: { type: Boolean, default: false },
  busy: { type: String, default: null },
})

const emit = defineEmits(['rename', 'check', 'update', 'disconnect'])

const nameId = useId()
const heading = ref(null)
const problemBox = ref(null)
const renaming = ref(false)
const draftLabel = ref('')

const status = computed(() => connectionStatus(props.connection))
const problem = computed(() => connectionProblem(props.connection))
const formsLabel = computed(() => formsUsingLabel(props.connection.forms_count))

const checkedFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'numeric',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

const facts = computed(() => {
  const list = [
    { key: 'terminal', label: 'מסוף', value: String(props.connection.account_identifier ?? ''), ltr: true },
    { key: 'api_name', label: 'שם משתמש API', value: 'שמור' },
  ]
  const checked = props.connection.last_checked_at ? new Date(props.connection.last_checked_at) : null
  if (checked && !Number.isNaN(checked.getTime())) {
    list.push({ key: 'checked', label: 'נבדק לאחרונה', value: checkedFormat.format(checked), ltr: true })
  }

  return list
})

function startRenaming () {
  draftLabel.value = props.connection.label ?? ''
  renaming.value = true
  nextTick(() => document.getElementById(`${nameId}-rename`)?.focus?.())
}

function stopRenaming () {
  renaming.value = false
  nextTick(() => heading.value?.focus?.())
}

function saveLabel () {
  const label = draftLabel.value.trim()
  if (label === '' || label === props.connection.label) {
    stopRenaming()
    return
  }
  emit('rename', props.connection, label)
  stopRenaming()
}

/** After the owner's own action: the card they connected or asked for. */
function focus () {
  nextTick(() => heading.value?.focus?.())
}

/** After a check the owner ran found it broken: the explanation, which names the fix. */
function focusProblem () {
  nextTick(() => (problemBox.value ?? heading.value)?.focus?.())
}

defineExpose({ focus, focusProblem })
</script>
