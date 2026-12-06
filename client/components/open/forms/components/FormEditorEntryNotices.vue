<template>
  <!--
    The editor's one-time notices, read on arrival and closed.

    It is mounted beside the editor's other modals rather than inside the
    editor column, and that placement is the entire point. The column is a flex
    stack, so a notice rendered in it takes height from the editing pane, the
    preview and the field rail; and because these notices settle after the
    editor has painted, one appearing there shoved the whole creator downwards
    under the author's cursor. A modal can arrive whenever it arrives without
    moving anything.

    Closing is the only action, because none of this is a decision: it reports
    what already happened and the author's answer is always "yes, I read it".
    Dismissible on purpose — Escape and the backdrop close it like any other
    read-and-close notice, and trapping someone in an FYI would be worse than
    the banner was.
  -->
  <UModal
    v-model:open="open"
    :title="title"
    :description="description ?? undefined"
    :ui="{ content: 'sm:max-w-lg' }"
    data-testid="editor-entry-notices"
    @update:open="onOpenChange"
  >
    <template #body>
      <div class="space-y-5">
        <div
          v-for="notice in notices"
          :key="notice.id"
          class="flex items-start gap-3"
          :data-testid="`editor-entry-notice-${notice.id}`"
        >
          <!--
            The icon only appears once the modal header has stopped speaking for
            a single notice: with one notice its title is the modal's title, and
            repeating the mark next to an empty body would decorate nothing.
          -->
          <span
            v-if="showPerNoticeHeadings || notice.severity !== 'info'"
            class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
            :class="severityClasses[notice.severity]"
            aria-hidden="true"
          >
            <UIcon :name="severityIcons[notice.severity]" class="h-4 w-4" />
          </span>

          <div class="min-w-0 flex-1 space-y-2">
            <div v-if="showPerNoticeHeadings && (notice.title || notice.description)">
              <p v-if="notice.title" class="text-sm font-semibold text-ink-900">
                {{ notice.title }}
              </p>
              <p v-if="notice.description" class="mt-0.5 text-xs leading-5 text-ink-600">
                {{ notice.description }}
              </p>
            </div>

            <component
              :is="notice.component"
              v-if="notice.component"
              v-bind="notice.props ?? {}"
            />
          </div>
        </div>
      </div>
    </template>

    <template #footer>
      <div class="flex w-full justify-end">
        <UButton
          color="primary"
          :label="t('editor.entry_notices.dismiss')"
          data-testid="editor-entry-notices-dismiss"
          @click="dismissAll"
        />
      </div>
    </template>
  </UModal>
</template>

<script setup>
/**
 * Reads the queue rather than taking props: the things that raise notices (the
 * working-form store, the create flow) sit nowhere near the editor shell, and
 * threading a payload down to here would mean every layer in between knowing
 * about a list none of them use.
 */
import { useEditorEntryNotices } from '~/composables/forms/useEditorEntryNotices'

const { t } = useI18n()
const { notices, hasNotices, dismissAll, clear } = useEditorEntryNotices()

const severityIcons = {
  info: 'i-heroicons-information-circle',
  warning: 'i-heroicons-exclamation-triangle',
  error: 'i-heroicons-exclamation-circle',
}

const severityClasses = {
  info: 'bg-brand-50 text-brand-600',
  warning: 'bg-amber-50 text-amber-600',
  error: 'bg-error-50 text-error-600',
}

/**
 * One notice speaks for itself: its own title becomes the modal's, so the
 * author does not read a generic heading followed immediately by the real one.
 * Two or more need the generic heading, and then each gets its own.
 */
const showPerNoticeHeadings = computed(() => notices.value.length > 1)

const title = computed(() => (
  showPerNoticeHeadings.value
    ? t('editor.entry_notices.title')
    : notices.value[0]?.title ?? t('editor.entry_notices.title')
))

const description = computed(() => (
  showPerNoticeHeadings.value ? null : notices.value[0]?.description ?? null
))

const open = computed({
  get: () => hasNotices.value,
  set: value => {
    if (!value) dismissAll()
  },
})

// Escape and the backdrop route through here rather than only through the
// button, so every way out of the modal settles the notices it was showing.
const onOpenChange = value => {
  if (!value) dismissAll()
}

/**
 * Leaving the editor drops anything still queued *without* running its side
 * effect: a notice the author never saw has not been read, and recording it as
 * read would mean they never see it.
 */
onBeforeUnmount(clear)
</script>
