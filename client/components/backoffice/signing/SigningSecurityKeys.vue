<template>
  <SigningSection
    id="keys"
    :title="label('security_keys.title')"
    :description="label('security_keys.description')"
    data-testid="security-keys-card"
  >
    <ul
      v-if="keys.length"
      class="divide-y divide-neutral-100 rounded-lg border border-neutral-200 dark:divide-neutral-900 dark:border-neutral-800"
    >
      <li
        v-for="key in keys"
        :key="key.id"
        class="flex flex-wrap items-center gap-3 px-3 py-2.5"
      >
        <UIcon
          name="i-heroicons-key"
          class="size-5 shrink-0 text-neutral-400"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {{ key.name }}
          </p>
          <p class="text-xs text-neutral-500">
            <span
              v-if="key.created_at"
              :title="absolute(key.created_at)"
            >{{ label('security_keys.added', { time: absolute(key.created_at, { withTime: false }) }) }}</span>
            <span aria-hidden="true"> · </span>
            <span
              v-if="key.last_used_at"
              :title="absolute(key.last_used_at)"
            >{{ label('security_keys.last_used', { time: relative(key.last_used_at, now) }) }}</span>
            <span v-else>{{ label('security_keys.never_used') }}</span>
          </p>
        </div>
        <UButton
          v-if="canDelete"
          size="xs"
          color="error"
          variant="ghost"
          icon="i-heroicons-trash"
          :loading="pending"
          @click="remove(key)"
        >
          {{ label('security_keys.delete') }}
        </UButton>
      </li>
    </ul>
    <p
      v-else
      class="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-900 dark:bg-red-950/30 dark:text-red-200"
    >
      <UIcon
        name="i-heroicons-exclamation-circle"
        class="mt-0.5 size-4 shrink-0"
        aria-hidden="true"
      />
      {{ label('security_keys.empty') }}
    </p>
    <p
      v-if="keys.length === 1 && canDelete"
      class="text-xs text-neutral-500"
    >
      {{ label('security_keys.emergency_keep') }}
    </p>

    <form
      class="rounded-lg border border-neutral-200 p-3 sm:p-4 dark:border-neutral-800"
      data-testid="security-key-form"
      @submit.prevent="submitKey"
    >
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('security_keys.register_title') }}
      </h3>
      <p class="mt-1 text-sm text-neutral-600 dark:text-neutral-400">
        {{ label('security_keys.two_factor_help') }}
        <button
          type="button"
          class="font-medium text-primary-700 underline underline-offset-2 hover:text-primary-800 focus-visible:outline-2 focus-visible:outline-primary-500 dark:text-primary-400"
          data-testid="open-security-settings"
          @click="openUserSettings('security')"
        >
          {{ label('security_keys.security_link') }}
        </button>
      </p>
      <div class="mt-3 grid gap-4 md:grid-cols-2">
        <UFormField
          :label="label('security_keys.name')"
          :help="label('security_keys.name_help')"
          required
        >
          <UInput
            v-model="form.name"
            :dir="fieldDir(form.name)"
            :maxlength="80"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="label('security_keys.password')"
          required
        >
          <UInput
            v-model="form.password"
            type="password"
            dir="ltr"
            autocomplete="current-password"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="mt-4 flex justify-end">
        <UButton
          icon="i-heroicons-finger-print"
          :disabled="!canRegister"
          :loading="pending"
          @click="submitKey"
        >
          {{ label('security_keys.register') }}
        </UButton>
      </div>
    </form>
  </SigningSection>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import SigningSection from './SigningSection.vue'
import { useAppModals } from '~/composables/useAppModals'

const props = defineProps({
  keys: { type: Array, default: () => [] },
  canDelete: { type: Boolean, default: true },
  pending: { type: Boolean, default: false },
  register: { type: Function, required: true },
  remove: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

const { label, absolute, relative } = useSigningServiceFormat()
const { openUserSettings } = useAppModals()
const form = reactive({ name: '', password: '' })
const canRegister = computed(() => form.name.trim() !== '' && form.password !== '')

function submitKey() {
  if (!canRegister.value) return
  return Promise.resolve(props.register({ name: form.name.trim(), password: form.password })).then((ok) => {
    if (!ok) return
    form.name = ''
    form.password = ''
  })
}
</script>
