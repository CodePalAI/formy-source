<template>
  <SigningSection
    id="incident"
    :title="label('incident.title')"
    :description="label('incident.description')"
    data-testid="signing-incident"
  >
    <template #actions>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-heroicons-document-text"
        :loading="pending"
        data-testid="incident-prepare"
        @click="prepare"
      >
        {{ incident ? label('incident.prepare_again') : label('incident.prepare') }}
      </UButton>
    </template>

    <p
      v-if="!incident"
      class="rounded-lg border border-dashed border-neutral-200 px-3 py-6 text-center text-sm text-neutral-500 dark:border-neutral-800"
    >
      {{ label('incident.not_prepared') }}
    </p>
    <div
      v-else
      class="rounded-lg border border-neutral-200 dark:border-neutral-800"
    >
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 px-3 py-2 dark:border-neutral-800">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span
            v-if="incident.prepared_at"
            class="text-neutral-500"
            :title="absolute(incident.prepared_at)"
          >{{ label('incident.prepared', { time: relative(incident.prepared_at, now) }) }}</span>
          <span
            v-if="markerCount"
            class="inline-flex items-center gap-1 font-medium text-amber-800 dark:text-amber-300"
            data-testid="incident-markers"
          >
            <UIcon
              name="i-heroicons-pencil-square"
              class="size-3.5"
              aria-hidden="true"
            />
            {{ t('admin.signing_service.incident.to_complete', { count: markerCount }, markerCount) }}
          </span>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          :icon="copied ? 'i-heroicons-check' : 'i-heroicons-clipboard-document'"
          @click="copy"
        >
          {{ copied ? label('incident.copied') : label('incident.copy') }}
        </UButton>
      </div>
      <div
        class="max-h-96 overflow-auto whitespace-pre-wrap px-3 py-3 text-sm leading-7 text-neutral-900 dark:text-neutral-100"
        dir="rtl"
        lang="he"
        tabindex="0"
        :aria-label="label('incident.title')"
        data-testid="incident-body"
      >
        <span
          v-for="(part, index) in bodyParts"
          :key="index"
          :class="part.marker ? 'rounded bg-amber-100 px-1 text-amber-900 dark:bg-amber-900/50 dark:text-amber-100' : ''"
          :data-marker="part.marker ? 'true' : undefined"
        >{{ part.text }}</span>
      </div>
    </div>

    <div
      v-if="incident?.sent_at"
      class="flex items-start gap-2 rounded-lg bg-green-50 px-3 py-2.5 text-sm text-green-900 dark:bg-green-950/30 dark:text-green-200"
      role="status"
    >
      <UIcon
        name="i-heroicons-check-circle"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      <p>
        {{ label('incident.sent', { time: absolute(incident.sent_at), via: incident.sent_via }) }}
        <span
          v-if="incident.reference"
          class="font-mono text-xs"
          dir="ltr"
        >{{ incident.reference }}</span>
      </p>
    </div>

    <form
      v-else
      class="rounded-lg border border-neutral-200 p-3 sm:p-4 dark:border-neutral-800"
      @submit.prevent="submitMark"
    >
      <div class="grid gap-4 md:grid-cols-2">
        <UFormField
          :label="label('incident.sent_via')"
          :help="label('incident.sent_via_help')"
          required
        >
          <UInput
            v-model="form.sent_via"
            :dir="fieldDir(form.sent_via)"
            :maxlength="120"
            :disabled="!incident"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="label('incident.reference')">
          <UInput
            v-model="form.reference"
            dir="ltr"
            :maxlength="120"
            :disabled="!incident"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p
          v-if="!incident"
          class="text-xs text-neutral-500"
        >
          {{ label('incident.mark_needs_draft') }}
        </p>
        <span v-else />
        <div class="flex flex-wrap items-center gap-3">
          <SigningProtectedHint />
          <UButton
            icon="i-heroicons-paper-airplane"
            :disabled="!canMark"
            :loading="pending"
            @click="submitMark"
          >
            {{ label('incident.mark_sent') }}
          </UButton>
        </div>
      </div>
    </form>
  </SigningSection>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import SigningProtectedHint from './SigningProtectedHint.vue'
import SigningSection from './SigningSection.vue'

const props = defineProps({
  incident: { type: Object, default: null },
  pending: { type: Boolean, default: false },
  prepare: { type: Function, required: true },
  markSent: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

// The draft marks every fact the operator has to supply as [להשלמה: …].
const MARKER = /(\[להשלמה[^\]]*\])/g
const { t, label, absolute, relative } = useSigningServiceFormat()
const form = reactive({ sent_via: '', reference: '' })
const copied = ref(false)

const bodyParts = computed(() => String(props.incident?.body || '')
  .split(MARKER)
  .filter(Boolean)
  .map(text => ({ text, marker: text.startsWith('[להשלמה') })))
const markerCount = computed(() => bodyParts.value.filter(part => part.marker).length)
const canMark = computed(() => Boolean(props.incident && form.sent_via.trim()))

function copy() {
  if (!import.meta.client || !navigator.clipboard) return
  navigator.clipboard.writeText(props.incident?.body || '').then(() => {
    copied.value = true
    setTimeout(() => { copied.value = false }, 2000)
  }).catch(() => {})
}

function submitMark() {
  if (!canMark.value) return
  return Promise.resolve(props.markSent({ sent_via: form.sent_via.trim(), reference: form.reference.trim() })).then((ok) => {
    if (!ok) return
    form.sent_via = ''
    form.reference = ''
  })
}
</script>
