<template>
  <UPopover
    v-if="targets.length && field"
    v-model:open="open"
    :content="{ side: 'bottom', align: 'end' }"
    :ui="{ content: 'z-50 w-80 max-w-[calc(100vw-2rem)]' }"
  >
    <UButton
      type="button"
      color="neutral"
      variant="ghost"
      icon="i-heroicons-arrow-right-end-on-rectangle"
      class="min-h-11 min-w-11 shrink-0"
      :label="compact ? undefined : t('editor.field_options.repeater.move_action')"
      :aria-label="t('editor.field_options.repeater.move_action')"
      :aria-expanded="open"
      data-repeater-move-menu
      @click.stop
    />

    <template #content>
      <section
        :aria-labelledby="titleId"
        class="max-h-[min(32rem,75dvh)] overflow-y-auto p-4 text-start"
        @click.stop
      >
        <h3 :id="titleId" class="break-words text-sm font-semibold text-neutral-900 dark:text-neutral-100">
          {{ t('editor.field_options.repeater.move_action') }}
        </h3>
        <p class="mt-2 break-words text-sm leading-6 text-neutral-600 dark:text-neutral-300">
          {{ t('editor.field_options.repeater.move_help', { name: field.name }) }}
        </p>
        <p class="mt-1 text-xs leading-5 text-neutral-600 dark:text-neutral-300">
          {{ t('editor.field_options.repeater.move_history_help') }}
        </p>

        <div v-if="dependenciesError" class="mt-3" role="alert">
          <p class="text-sm text-red-700 dark:text-red-300">{{ t('editor.field_options.repeater.move_blocked_dependencies') }}</p>
          <UButton
            color="neutral"
            variant="outline"
            class="mt-2 min-h-11"
            :loading="checking"
            :label="t('editor.field_options.repeater.move_retry')"
            @click="retry()"
          />
        </div>

        <ul class="mt-3 divide-y divide-neutral-200 dark:divide-neutral-700">
          <li v-for="target in destinations" :key="target.field.id" class="py-2">
            <UButton
              type="button"
              color="neutral"
              variant="ghost"
              class="min-h-11 w-full justify-start whitespace-normal break-words text-start"
              :disabled="!target.check.ok"
              :aria-describedby="target.check.ok ? undefined : `${titleId}-${target.field.id}`"
              :data-repeater-move-to="target.field.id"
              @click="choose(target.field.id)"
            >
              <Icon name="i-heroicons-queue-list" class="size-5 shrink-0" aria-hidden="true" />
              <bdi class="min-w-0 flex-1">{{ target.field.name || t('editor.field_options.repeater.move_unnamed_list') }}</bdi>
            </UButton>
            <ul
              v-if="!target.check.ok"
              :id="`${titleId}-${target.field.id}`"
              class="space-y-2 px-2 py-1 text-xs leading-5 text-neutral-600 dark:text-neutral-300"
            >
              <li v-for="(issue, index) in target.check.blockers" :key="index" class="break-words">
                <span>{{ message(issue) }}</span>
                <UButton
                  v-if="issue.fieldId"
                  type="button"
                  variant="link"
                  class="min-h-11 whitespace-normal px-0 text-start"
                  :label="t('editor.field_options.repeater.move_fix_field', { name: issue.name })"
                  @click="fix(issue)"
                />
                <UButton
                  v-else-if="issue.location === 'integrations' && store.content?.slug"
                  variant="link"
                  class="min-h-11 whitespace-normal px-0 text-start"
                  :to="{ name: 'forms-slug-show-integrations', params: { slug: store.content.slug } }"
                  :label="t('editor.field_options.repeater.move_fix_integrations')"
                />
                <UButton
                  v-else-if="issue.location === 'settings' && openSettings"
                  type="button"
                  variant="link"
                  class="min-h-11 whitespace-normal px-0 text-start"
                  :label="t('editor.field_options.repeater.move_fix_settings')"
                  @click="fixSettings(issue)"
                />
              </li>
            </ul>
          </li>
        </ul>
      </section>
    </template>
  </UPopover>
</template>

<script setup>
import { useWorkingFormStore } from '~/stores/working_form'
import { useRepeaterFieldMove } from '~/composables/forms/useRepeaterFieldMove'
import { SETTINGS_TAB_FIELDS } from '~/lib/forms/form-settings-tabs'

const props = defineProps({
  fieldId: { type: String, required: true },
  compact: { type: Boolean, default: false },
  surface: { type: String, default: 'list' },
})
const store = useWorkingFormStore()
const { t } = useI18n()
const open = ref(false)
const titleId = useId()
const openSettings = inject('formy:editor:openSettings', null)
const field = computed(() => store.content?.properties?.find(field => field.id === props.fieldId))
const { targets, check, move, message, openBlocker, dependenciesError, checking, retry } = useRepeaterFieldMove(open)
const destinations = computed(() => targets.value
  .filter(target => target.id !== props.fieldId)
  .map(field => ({ field, check: check(props.fieldId, field.id) })))

function choose(repeaterId) {
  if (move(props.fieldId, repeaterId, { origin: props.surface }).ok) open.value = false
}

function fix(issue) {
  open.value = false
  openBlocker(issue)
}

function fixSettings(issue) {
  open.value = false
  const tab = Object.keys(SETTINGS_TAB_FIELDS).find(tab => SETTINGS_TAB_FIELDS[tab].includes(issue.setting))
  openSettings?.(tab || 'general')
}
</script>
