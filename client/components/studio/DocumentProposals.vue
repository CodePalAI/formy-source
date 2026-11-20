<template>
  <div class="border-t border-ink-100 px-4 py-3 sm:px-5" data-testid="studio-doc-proposals">
    <h3 class="text-sm font-semibold text-ink-900">{{ t('studio.document.proposals_title') }}</h3>
    <p class="mt-0.5 text-xs leading-5 text-ink-600 text-pretty">{{ t('studio.document.proposals_hint') }}</p>
    <ul class="mt-2 flex flex-col gap-3">
      <li v-for="proposal in proposals" :key="proposal.id" class="flex gap-3" :data-testid="`studio-doc-proposal-${proposal.id}`">
        <span class="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-ink-300 bg-white text-ink-400" aria-hidden="true">
          <UIcon name="i-heroicons-sparkles" class="h-3.5 w-3.5" />
        </span>
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span class="text-sm font-medium text-ink-800">{{ proposal.label || t(`studio.document.proposal_state.${proposal.state === 'pending' ? 'pending' : 'not_approved'}`) }}</span>
          </p>
          <p v-if="proposal.run?.id" class="mt-0.5 text-xs leading-5 text-ink-600" dir="auto">
            <NuxtLink
              :to="{ name: 'studio-runs-id', params: { id: proposal.run.id } }"
              class="underline-offset-2 hover:text-brand-700 hover:underline"
            >{{ t('studio.document.from_run', { instruction: oneLine(proposal.run.instruction) }) }}</NuxtLink>
          </p>
          <p v-if="proposal.created_at" class="mt-0.5 text-xs text-ink-500">
            <time :datetime="proposal.created_at">{{ when(proposal.created_at) }}</time>
          </p>
          <!-- A proposal can be looked at and downloaded («… (הצעה)»), never made the form's version from here -->
          <div class="mt-2 flex flex-wrap items-center gap-1">
            <UButton
              color="neutral"
              :variant="viewedId === proposal.id ? 'soft' : 'ghost'"
              size="xs"
              icon="i-heroicons-eye"
              :aria-pressed="viewedId === proposal.id"
              :aria-label="t('studio.document.view_proposal')"
              :data-testid="`studio-doc-proposal-view-${proposal.id}`"
              @click="emit('view', proposal)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              icon="i-heroicons-arrow-down-tray"
              :loading="downloading === proposal.id"
              :aria-label="t('studio.document.download_proposal')"
              :data-testid="`studio-doc-proposal-download-${proposal.id}`"
              @click="emit('download', proposal)"
            />
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>

<script setup>
/**
 * A form's proposals (C's B-P03): a run's result nobody approved, waiting or
 * not approved. They are not versions (no number) and never reach the form
 * from here: the page shows them, and downloads them as «… (הצעה)».
 */
defineProps({
  proposals: { type: Array, default: () => [] },
  viewedId: { type: String, default: null },
  downloading: { type: String, default: null },
  when: { type: Function, required: true },
})

const emit = defineEmits(['view', 'download'])

const { t } = useI18n()

function oneLine(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim()
}
</script>
