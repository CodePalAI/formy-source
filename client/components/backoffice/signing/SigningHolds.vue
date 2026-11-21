<template>
  <SigningSection
    id="holds"
    :title="label('holds.title')"
    :description="label('holds.description')"
    data-testid="signing-holds"
  >
    <form
      class="rounded-lg border border-neutral-200 p-3 sm:p-4 dark:border-neutral-800"
      @submit.prevent="submitHold"
    >
      <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <UFormField
          :label="label('holds.scope_type')"
          required
        >
          <USelect
            v-model="form.scope_type"
            :items="scopeOptions"
            class="w-full"
          />
        </UFormField>
        <UFormField
          :label="label('holds.scope_ref')"
          :help="label('holds.scope_ref_help')"
          required
        >
          <UInput
            v-model="form.scope_ref"
            dir="ltr"
            class="w-full"
            autocomplete="off"
          />
        </UFormField>
        <UFormField
          :label="label('holds.reason')"
          required
        >
          <USelect
            v-model="form.reason_code"
          :placeholder="label('choose')"
            :items="reasonOptions"
            class="w-full"
          />
        </UFormField>
        <UFormField :label="label('holds.note')">
          <UInput
            v-model="form.note"
            :dir="fieldDir(form.note)"
            :maxlength="2000"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="mt-4 flex flex-wrap items-center justify-end gap-3">
        <SigningProtectedHint />
        <UButton
          icon="i-heroicons-lock-closed"
          :disabled="!canPlace"
          :loading="pending"
          @click="submitHold"
        >
          {{ label('holds.place') }}
        </UButton>
      </div>
    </form>

    <SigningTable
      :columns="columns"
      :rows="holds"
      :caption="label('holds.title')"
      :empty-text="label('holds.empty')"
    >
      <template #scope_type="{ row }">
        {{ enumLabel('hold_scope', row.scope_type) }}
      </template>
      <template #scope_ref="{ row }">
        <span
          class="break-all font-mono text-xs"
          dir="ltr"
        >{{ row.scope_ref }}</span>
      </template>
      <template #reason_code="{ row }">
        {{ enumLabel('hold_reason', row.reason_code) }}
        <p
          v-if="row.note"
          class="mt-0.5 text-xs text-neutral-500"
        >
          {{ row.note }}
        </p>
      </template>
      <template #placed_at="{ row }">
        <span :title="absolute(row.placed_at)">{{ relative(row.placed_at, now) }}</span>
        <p
          v-if="placedBy(row)"
          class="mt-0.5 text-xs text-neutral-500"
        >
          {{ label('holds.placed_by', { id: placedBy(row) }) }}
        </p>
      </template>
      <template #state="{ row }">
        <template v-if="!row.released_at">
          <UBadge
            color="warning"
            variant="subtle"
            size="sm"
          >
            {{ label('holds.active') }}
          </UBadge>
          <p
            class="mt-1 select-all break-all font-mono text-xs text-neutral-500"
            dir="ltr"
            :title="label('holds.id')"
          >
            {{ row.id }}
          </p>
        </template>
        <span
          v-else
          class="text-xs text-neutral-500"
          :title="absolute(row.released_at)"
        >{{ label('holds.released', { time: relative(row.released_at, now) }) }}</span>
      </template>
    </SigningTable>

    <p
      v-if="hasActiveHold"
      class="text-xs text-neutral-500"
      data-testid="hold-release-hint"
    >
      {{ label('holds.release_hint') }}
      <code
        dir="ltr"
        class="select-all whitespace-nowrap font-mono"
      >{{ releaseCommand }}</code>
    </p>
  </SigningSection>
</template>

<script setup>
import { computed, reactive } from 'vue'
import { fieldDir } from '~/lib/bidi.js'
import SigningProtectedHint from './SigningProtectedHint.vue'
import SigningSection from './SigningSection.vue'
import SigningTable from './SigningTable.vue'
import { activeHolds, operatorCommand } from '~/lib/signing/admin-signing-service.js'

const props = defineProps({
  holds: { type: Array, default: () => [] },
  environment: { type: String, default: null },
  pending: { type: Boolean, default: false },
  place: { type: Function, required: true },
  now: { type: Number, default: () => Date.now() },
})

const HOLD_REASONS = ['litigation', 'regulator', 'incident', 'customer_request', 'other']
const HOLD_SCOPES = ['workspace', 'request']
const { label, enumLabel, absolute, relative } = useSigningServiceFormat()

const form = reactive({ scope_type: 'workspace', scope_ref: '', reason_code: null, note: '' })
const scopeOptions = computed(() => HOLD_SCOPES.map(value => ({ label: enumLabel('hold_scope', value), value })))
const reasonOptions = computed(() => HOLD_REASONS.map(value => ({ label: enumLabel('hold_reason', value), value })))
const canPlace = computed(() => Boolean(form.scope_type && form.scope_ref.trim() && form.reason_code))
const hasActiveHold = computed(() => activeHolds(props.holds).length > 0)
const releaseCommand = computed(() => operatorCommand({ environment: props.environment }, 'release-hold', '<hold-id>'))

const columns = computed(() => [
  { key: 'scope_type', label: label('columns.scope_type') },
  { key: 'scope_ref', label: label('columns.scope_ref') },
  { key: 'reason_code', label: label('columns.reason_code') },
  { key: 'placed_at', label: label('columns.placed_at') },
  { key: 'state', label: label('columns.state') },
])

function placedBy(row) {
  const actor = row.placed_by
  if (!actor) return ''
  if (typeof actor === 'object') return actor.display || actor.id || ''
  return String(actor)
}

function submitHold() {
  if (!canPlace.value) return
  const payload = { scope_type: form.scope_type, scope_ref: form.scope_ref.trim(), reason_code: form.reason_code, note: form.note.trim() }
  return Promise.resolve(props.place(payload)).then((ok) => {
    if (!ok) return
    form.scope_ref = ''
    form.reason_code = null
    form.note = ''
  })
}
</script>
