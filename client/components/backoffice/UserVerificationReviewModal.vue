<template>
  <UModal
    class="user-inspector"
    :open="open"
    :title="t('admin.backoffice.users.bulk_review_title')"
    :description="t(retry ? 'admin.backoffice.users.bulk_retry_hint' : 'admin.backoffice.users.bulk_review_hint')"
    :close="{ 'aria-label': t('admin.backoffice.users.close') }"
    :dismissible="!busy"
    :ui="{ content: 'sm:max-w-2xl', footer: 'justify-between gap-3' }"
    @update:open="$emit('update:open', $event)"
  >
    <template #body>
      <div class="space-y-3" data-testid="users-verification-review">
        <p class="text-sm font-medium text-neutral-900 dark:text-neutral-100" role="status">
          {{ t('admin.backoffice.users.bulk_review_count', { eligible: eligibleCount, total: users.length }) }}
        </p>
        <ul
          class="max-h-[50dvh] divide-y divide-neutral-200 overflow-y-auto border-y border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800"
          :aria-label="t('admin.backoffice.users.selection_label')"
        >
          <li
            v-for="user in users"
            :key="user.id"
            class="flex items-start gap-3 py-3"
            :data-testid="`users-review-target-${user.id}`"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                <bdi class="break-words text-sm font-semibold text-neutral-900 dark:text-neutral-100">{{ user.name || t('admin.backoffice.users.no_name') }}</bdi>
                <bdi dir="ltr" class="font-mono text-xs text-neutral-600 dark:text-neutral-300">#{{ user.id }}</bdi>
                <span v-if="!currentIds.includes(user.id)" class="text-xs text-neutral-600 dark:text-neutral-300">
                  {{ t('admin.backoffice.users.inspector_outside_results') }}
                </span>
              </div>
              <bdi dir="ltr" class="block break-all text-xs text-neutral-700 dark:text-neutral-200">{{ user.email }}</bdi>
              <p
                v-if="verificationExclusion(user)"
                class="text-xs text-amber-800 dark:text-amber-300"
              >{{ t(`admin.backoffice.users.bulk_excluded_${verificationExclusion(user)}`) }}</p>
            </div>
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-heroicons-x-mark"
              class="size-10 shrink-0 justify-center"
              :disabled="busy"
              :aria-label="t('admin.backoffice.users.remove_selected_account', { email: user.email, id: user.id })"
              :data-testid="`users-review-remove-${user.id}`"
              @click="$emit('remove', user.id)"
            />
          </li>
        </ul>
        <p v-if="eligibleCount" class="text-sm text-neutral-700 dark:text-neutral-200">
          {{ t('admin.backoffice.users.bulk_verify_confirm', { count: eligibleCount }, eligibleCount) }}
        </p>
        <p v-else class="text-sm text-neutral-600 dark:text-neutral-300">
          {{ t('admin.backoffice.users.bulk_review_empty') }}
        </p>
      </div>
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="outline"
        :disabled="busy"
        @click="$emit('update:open', false)"
      >{{ t('admin.backoffice.users.close') }}</UButton>
      <UButton
        color="primary"
        :disabled="busy || !eligibleCount"
        :loading="busy"
        data-testid="users-review-confirm"
        @click="$emit('confirm')"
      >{{ t('admin.backoffice.users.verify_email_confirm_action') }}</UButton>
    </template>
  </UModal>
</template>

<script setup>
import { verificationExclusion } from '~/lib/backoffice/user-directory.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  users: { type: Array, default: () => [] },
  currentIds: { type: Array, default: () => [] },
  retry: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
defineEmits(['update:open', 'remove', 'confirm'])

const { t } = useI18n()
const eligibleCount = computed(() => props.users.filter((user) => !verificationExclusion(user)).length)
</script>
