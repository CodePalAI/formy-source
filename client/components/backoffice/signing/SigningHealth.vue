<template>
  <SigningSection
    id="health"
    :title="label('health.title')"
    :description="label('health.description')"
    data-testid="signing-health"
  >
    <div>
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ label('health.checks_title') }}
        </h3>
        <p
          v-if="checks.length"
          class="text-xs text-neutral-500"
        >
          {{ label('health.passing', { passed: passedCount, total: checks.length }) }}
        </p>
      </div>
      <template v-if="checks.length">
        <ul
          v-if="failing.length"
          class="mt-2 divide-y divide-neutral-100 rounded-lg border border-red-200 dark:divide-neutral-900 dark:border-red-900"
        >
          <li
            v-for="check in failing"
            :key="check.key"
            class="flex items-start gap-3 px-3 py-2.5"
            :data-testid="`readiness-${check.key}`"
          >
            <UIcon
              name="i-heroicons-x-circle"
              class="mt-0.5 size-5 shrink-0 text-red-600 dark:text-red-400"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                {{ enumLabel('readiness', check.key) }}
              </p>
              <p
                v-if="check.detail"
                class="mt-0.5 text-sm text-neutral-600 dark:text-neutral-400"
              >
                {{ enumLabel('readiness_detail', check.detail) }}
              </p>
            </div>
            <span class="shrink-0 text-xs font-medium text-red-700 dark:text-red-400">
              {{ label('readiness_fail') }}
            </span>
          </li>
        </ul>
        <ul
          v-if="passing.length"
          class="mt-2 flex flex-wrap gap-1.5"
          :aria-label="label('readiness_ok')"
        >
          <li
            v-for="check in passing"
            :key="check.key"
            class="inline-flex items-center gap-1 rounded-md border border-neutral-200 px-2 py-1 text-xs text-neutral-700 dark:border-neutral-800 dark:text-neutral-300"
            :data-testid="`readiness-${check.key}`"
          >
            <UIcon
              name="i-heroicons-check"
              class="size-3.5 text-green-600 dark:text-green-400"
              :aria-label="label('readiness_ok')"
            />
            {{ enumLabel('readiness', check.key) }}
          </li>
        </ul>
      </template>
      <p
        v-else
        class="mt-2 text-sm text-neutral-500"
      >
        {{ label('health.checks_empty') }}
      </p>
    </div>

    <div>
      <h3 class="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
        {{ label('health.plane_keys') }}
      </h3>
      <p
        v-if="isEmergency"
        class="mt-2 text-sm text-neutral-500"
      >
        {{ label('health.plane_keys_hidden') }}
      </p>
      <ul
        v-else-if="keys.length"
        class="mt-2 grid gap-2 md:grid-cols-2"
      >
        <li
          v-for="key in keys"
          :key="key.kid"
          class="rounded-lg border border-neutral-200 px-3 py-2.5 dark:border-neutral-800"
        >
          <div class="flex items-start justify-between gap-2">
            <p class="min-w-0 break-all text-neutral-900 dark:text-neutral-100">
              <span
                class="font-mono text-xs"
                dir="ltr"
              >{{ key.kid }}</span>
            </p>
            <UBadge
              :color="key.status === 'active' ? 'success' : 'neutral'"
              variant="subtle"
              size="sm"
            >
              {{ enumLabel('key_status', key.status) }}
            </UBadge>
          </div>
          <p
            v-if="key.purposes?.length"
            class="mt-1.5 flex flex-wrap gap-1"
          >
            <span
              v-for="purpose in key.purposes"
              :key="purpose"
              class="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600 dark:bg-neutral-900 dark:text-neutral-400"
              dir="ltr"
            >{{ purpose }}</span>
          </p>
        </li>
      </ul>
      <p
        v-else
        class="mt-2 text-sm text-neutral-500"
      >
        {{ label('health.plane_keys_empty') }}
      </p>
    </div>
  </SigningSection>
</template>

<script setup>
import { computed } from 'vue'
import SigningSection from './SigningSection.vue'

const props = defineProps({
  status: { type: Object, default: null },
  isEmergency: { type: Boolean, default: false },
})

const { label, enumLabel } = useSigningServiceFormat()
const checks = computed(() => props.status?.readiness?.checks || [])
const failing = computed(() => checks.value.filter(check => !check.ok))
const passing = computed(() => checks.value.filter(check => check.ok))
const passedCount = computed(() => checks.value.filter(check => check.ok).length)
const keys = computed(() => props.status?.plane?.keys || [])
</script>
