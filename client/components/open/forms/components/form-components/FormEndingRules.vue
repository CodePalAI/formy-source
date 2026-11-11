<template>
  <div>
    <!--
      Order is the whole rule here, so it is stated before the list rather than
      explained after it — an author who reads this first writes the narrow
      case at the top without being told twice.
    -->
    <p class="text-sm text-ink-500">
      {{ $t('editor.form_settings.submission.endings_intro') }}
    </p>

    <ul
      v-if="rules.length"
      class="mt-4 space-y-3"
    >
      <li
        v-for="(rule, index) in rules"
        :key="rule._key"
        class="rounded-xl border border-ink-200 bg-white p-4 shadow-xs"
      >
        <div class="flex items-center gap-2">
          <span
            class="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-700"
            aria-hidden="true"
          >{{ index + 1 }}</span>
          <p class="min-w-0 flex-1 text-sm font-medium text-ink-700">
            {{ $t('editor.form_settings.submission.ending_rule_title', { number: index + 1 }) }}
          </p>

          <!--
            Vertical arrows rather than horizontal ones: the list reads top to
            bottom in every language, so "up" needs no mirroring and cannot
            point the wrong way in Hebrew.
          -->
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-arrow-up"
            :disabled="index === 0"
            :aria-label="$t('editor.form_settings.submission.ending_move_up')"
            @click="move(index, -1)"
          />
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-heroicons-arrow-down"
            :disabled="index === rules.length - 1"
            :aria-label="$t('editor.form_settings.submission.ending_move_down')"
            @click="move(index, 1)"
          />
          <UButton
            color="error"
            variant="ghost"
            size="xs"
            icon="i-heroicons-trash"
            :aria-label="$t('editor.form_settings.submission.ending_remove', { number: index + 1 })"
            @click="remove(index)"
          />
        </div>

        <div class="mt-3">
          <p class="mb-2 text-xs font-medium text-ink-600">
            {{ $t('editor.logic.when_true') }}
          </p>
          <ConditionSummaryButton
            v-model="rule.conditions"
            :form="form"
            :add-label="$t('editor.form_settings.submission.ending_add_conditions')"
          />
          <p
            v-if="!hasConditions(rule)"
            class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle-20-solid"
              class="mt-0.5 size-4 shrink-0"
            />
            <span>{{ $t('editor.form_settings.submission.ending_needs_conditions') }}</span>
          </p>
        </div>

        <div class="my-4 flex items-center">
          <div class="flex-1 border-b border-ink-200" />
          <span class="rounded-full border border-ink-200 bg-white px-4 py-1 text-xs font-medium text-ink-600">{{ $t('editor.logic.then') }}</span>
          <div class="flex-1 border-b border-ink-200" />
        </div>

        <OptionSelectorInput
          :form="form"
          :name="`ending_rules.${index}.action`"
          :options="actionOptions"
          option-key="name"
          :columns="2"
          class="max-w-xs"
          wrapper-class="mb-0"
        >
          <template #icon="{ option }">
            <ProTag
              v-if="option.name === 'redirect'"
              feature="redirect_url"
              scenario="redirect_url"
              :allowed="canRedirect"
              :interactive="false"
              :upgrade-modal-title="$t('editor.form_settings.submission.redirect_upgrade')"
              :upgrade-modal-description="$t('editor.form_settings.submission.redirect_upgrade_desc')"
            />
          </template>
        </OptionSelectorInput>

        <div class="mt-4">
          <MentionInput
            v-if="rule.action === 'redirect'"
            :name="`ending_rules.${index}.redirect_url`"
            :form="form"
            :mentions="form.properties"
            dir="ltr"
            class="w-full max-w-md"
            :label="$t('editor.form_settings.submission.redirect_url')"
            :placeholder="$t('editor.form_settings.submission.redirect_url_placeholder')"
            wrapper-class="mb-0"
          />
          <RichTextAreaInput
            v-else
            enable-mentions
            :mentions="form.properties"
            :allow-fullscreen="true"
            :name="`ending_rules.${index}.submitted_text`"
            class="w-full"
            :form="form"
            :label="$t('editor.form_settings.submission.success_page_text')"
            :required="false"
            :max-char-limit="10000"
            :show-char-limit="true"
          />
          <p
            v-if="!hasOutcome(rule)"
            class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
          >
            <UIcon
              name="i-heroicons-exclamation-triangle-20-solid"
              class="mt-0.5 size-4 shrink-0"
            />
            <span>{{ $t('editor.form_settings.submission.ending_needs_outcome') }}</span>
          </p>
        </div>
      </li>
    </ul>

    <div class="mt-4 flex flex-wrap items-center gap-3">
      <UButton
        color="neutral"
        variant="outline"
        icon="i-heroicons-plus"
        :disabled="rules.length >= MAX_RULES"
        @click="add"
      >
        {{ $t('editor.form_settings.submission.ending_add') }}
      </UButton>
      <p
        v-if="rules.length >= MAX_RULES"
        class="text-xs text-ink-500"
      >
        {{ $t('editor.form_settings.submission.ending_limit', { count: MAX_RULES }) }}
      </p>
    </div>
  </div>
</template>

<script setup>
import ConditionSummaryButton from '~/components/open/forms/components/form-logic-components/ConditionSummaryButton.vue'
import { hasCompleteConditions } from '~/lib/forms/FormLogicConditionChecker.js'

/**
 * Endings that depend on the answer.
 *
 * The form already has one ending, configured just above this; these are the
 * exceptions to it. They are read top to bottom and the first match wins,
 * which is the only ordering an author can reason about without holding the
 * whole set in their head — so the list is numbered, reorderable, and says so
 * before the first rule rather than in a footnote after the last.
 *
 * Nothing here is a silent catch-all: a rule with no conditions is refused by
 * the server rather than matched, because an author mid-edit would otherwise
 * hand every respondent an ending meant for a handful, and only find out in
 * production.
 */
const props = defineProps({
  form: { type: Object, required: true },
  canRedirect: { type: Boolean, default: false },
})

const { t } = useI18n()

const MAX_RULES = 10

/**
 * A row's identity, not its position.
 *
 * Keying this list by index let Vue reuse a rich-text editor across a reorder
 * or a delete: the row moved, the editor did not, and the author watched their
 * copy jump to the wrong rule. The key is generated here and stripped by the
 * server before the rule is stored, so it never becomes part of the form.
 */
let keySeed = 0
const nextKey = () => `ending-${++keySeed}`

const rules = computed(() => Array.isArray(props.form.ending_rules) ? props.form.ending_rules : [])

// Rules loaded from the server arrive without one. Watched on the array itself
// rather than backfilled while rendering, so reading the list never writes to
// it.
watch(() => props.form.ending_rules, (list) => {
  if (!Array.isArray(list)) return
  list.forEach((rule) => {
    if (rule && !rule._key) rule._key = nextKey()
  })
}, { immediate: true, deep: false })

const actionOptions = computed(() => [
  { name: 'message', label: t('editor.form_settings.submission.ending_action_message') },
  { name: 'redirect', label: t('editor.form_settings.submission.ending_action_redirect') },
])

const hasConditions = (rule) => hasCompleteConditions(rule?.conditions ?? null)

const hasOutcome = (rule) => {
  if (rule?.action === 'redirect') return Boolean((rule.redirect_url || '').trim())

  // Rich text arrives as markup, so "empty" is `<p></p>` rather than "". An
  // image alone is legitimate content and has no text to strip to.
  const text = rule?.submitted_text || ''
  return text.includes('<img') || text.replace(/<[^>]*>/g, '').trim().length > 0
}

const add = () => {
  if (!Array.isArray(props.form.ending_rules)) props.form.ending_rules = []
  if (props.form.ending_rules.length >= MAX_RULES) return

  props.form.ending_rules.push({
    _key: nextKey(),
    action: 'message',
    conditions: null,
    submitted_text: null,
    redirect_url: null,
  })
}

const remove = (index) => {
  props.form.ending_rules.splice(index, 1)
}

const move = (index, delta) => {
  const target = index + delta
  if (target < 0 || target >= props.form.ending_rules.length) return

  const list = props.form.ending_rules
  const [moved] = list.splice(index, 1)
  list.splice(target, 0, moved)
}
</script>
