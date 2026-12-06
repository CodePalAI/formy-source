<template>
  <div class="py-2 px-4">
    <div class="flex flex-wrap gap-1 border-b pb-2">
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-arrow-down-on-square"
        class="text-ink-500"
        @click="showCopyFormModal = true"
      >
        {{ $t('editor.validation.copy_from') }}
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-arrow-up-on-square"
        class="text-ink-500"
        @click="showCopyToModal = true"
      >
        {{ $t('editor.validation.copy_to') }}
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-opnform-mdi-clear-outline"
        class="text-ink-500"
        @click="clearAll"
      >
        {{ $t('editor.validation.clear') }}
      </UButton>
      <UButton
        v-if="crisp.isEnabled"
        color="neutral"
        variant="ghost"
        class="text-ink-500"
        size="xs"
        icon="i-heroicons-question-mark-circle"
        :aria-label="$t('common.help')"
        @click="openHelpArticle"
      />
    </div>

    <!-- Validation Rules Card -->
    <div class="mt-4">
      <p class="text-xs font-medium text-ink-600 mb-2">{{ $t('editor.validation.when_valid_title') }}</p>
      <p class="text-ink-500 text-xs mb-3">
        {{ $t('editor.validation.when_valid_desc_prefix') }}<span class="font-semibold">{{ $t('editor.validation.when_valid_desc_strong') }}</span>{{ $t('editor.validation.when_valid_desc_suffix') }}
      </p>
      <!--
        The summary card is this section's box; wrapping it in a second one drew
        a border inside a border. See `useConditionPopoverSide` for the side.
      -->
      <div>
        <UPopover
          :content="{
            align: 'start',
            side: popoverSide,
            sideOffset: 8,
            collisionPadding: 8
          }"
          :ui="{
            content: 'w-[650px] max-w-[calc(100vw-2rem)] overflow-hidden'
          }"
          arrow
        >
          <!--
            Same reasoning as the logic editor: a bare count says how much is
            configured and nothing about what, so the conditions are spelled out
            where the author leaves them.
          -->
          <button
            type="button"
            class="w-full rounded-lg border p-3 text-start text-sm t-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60"
            :class="hasConditions
              ? 'border-brand-200 bg-brand-50/70 hover:bg-brand-50'
              : 'border-dashed border-ink-300 bg-ink-50/60 text-ink-600 hover:border-brand-300 hover:bg-white hover:text-brand-700'"
            :aria-label="triggerAriaLabel"
            :title="hasConditions ? conditionSummaryTitle : undefined"
          >
            <span
              v-if="!hasConditions"
              class="flex items-center gap-2 font-medium"
            >
              <UIcon
                name="i-heroicons-plus"
                class="size-4 shrink-0"
              />
              {{ $t('editor.validation.add_rule') }}
            </span>

            <span
              v-else
              class="flex items-start gap-2"
            >
              <UIcon
                name="i-heroicons-cog-8-tooth-16-solid"
                class="mt-0.5 size-4 shrink-0 text-brand-600"
              />
              <span class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 leading-6">
                <template
                  v-for="(part, index) in conditionSummary.parts"
                  :key="index"
                >
                  <span
                    v-if="part.kind === 'joiner'"
                    class="text-xs font-semibold uppercase text-ink-500"
                  >{{ part.text }}</span>
                  <span
                    v-else-if="part.kind === 'group-start'"
                    class="text-ink-500"
                  >(</span>
                  <span
                    v-else-if="part.kind === 'group-end'"
                    class="text-ink-500"
                  >)</span>
                  <span
                    v-else
                    class="inline-flex max-w-full items-center gap-1 truncate"
                  >
                    <!--
                      Author content of unknown language; see
                      `FormBlockLogicEditor` for why `dir="auto"` is required.
                    -->
                    <span
                      dir="auto"
                      class="max-w-[9rem] truncate rounded bg-white px-1.5 py-0.5 text-xs font-medium ring-1 ring-inset"
                      :class="part.fieldMissing ? 'text-red-600 ring-red-200' : 'text-ink-800 ring-ink-200'"
                    >{{ part.fieldName }}</span>
                    <span
                      v-if="part.operator"
                      class="text-xs text-ink-600"
                    >{{ part.operator }}</span>
                    <span
                      v-if="part.value"
                      dir="auto"
                      class="max-w-[9rem] truncate text-xs font-medium text-ink-800"
                    >{{ part.value }}</span>
                  </span>
                </template>
                <span
                  v-if="conditionSummary.truncated"
                  class="text-xs text-ink-500"
                >{{ $t('form_logic.summary.more', { count: conditionSummary.total - conditionSummary.shown }) }}</span>
              </span>
            </span>
          </button>

          <template #content>
            <ScrollableContainer
              ref="scrollableContainer"
              direction="both"
              max-width-class="max-w-[650px]"
              max-height-class="max-h-96"
              :fade-class="'from-white via-white/80 to-transparent'"
              left-fade-width="w-4"
              right-fade-width="w-4"
              top-fade-height="h-4"
              bottom-fade-height="h-4"
              :scroll-tolerance="5"
            >
              <condition-editor
                class="w-full p-4"
                ref="filter-editor"
                v-model="validation.conditions"
                :form="form"
                :custom-validation="true"
              />
            </ScrollableContainer>
          </template>
        </UPopover>
        <!--
          The condition editor lives inside the popover above, so the inline
          per-row hint is invisible once it is closed. Repeat the warning here,
          where the author leaves the rule sitting.
        -->
        <p
          v-if="hasIncompleteRule"
          class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
        >
          <UIcon
            name="i-heroicons-exclamation-triangle-20-solid"
            class="mt-0.5 size-4 shrink-0"
          />
          <span>{{ $t('editor.validation.incomplete_rule_warning') }}</span>
        </p>
      </div>
    </div>

    <!-- Divider Line -->
    <div class="my-5">
      <div class="h-px bg-gradient-to-r from-transparent via-ink-300 to-transparent"></div>
    </div>

    <!-- Error Message Card -->
    <div>
      <p class="text-xs font-medium text-ink-600 mb-2">{{ $t('editor.validation.error_msg_title') }}</p>
      <p class="text-ink-500 text-xs mb-3">
        {{ $t('editor.validation.error_msg_desc_prefix') }}<span class="font-semibold">{{ $t('editor.validation.error_msg_desc_strong') }}</span>{{ $t('editor.validation.error_msg_desc_suffix') }}
      </p>
      <div class="p-3 border border-ink-200 rounded-lg bg-ink-50/60">
        <text-input
          name="error_message"
          :form="field.validation"
          :label="$t('editor.validation.error_message_label')"
        />
      </div>
    </div>

    <UAlert
      icon="i-heroicons-information-circle"
      color="warning"
      variant="subtle"
      size="sm"
      class="mt-4"
      :description="$t('editor.validation.save_to_apply')"
    />

    <UModal
      v-model:open="showCopyFormModal"
      :title="$t('editor.validation.copy_modal_title')"
      :description="$t('editor.validation.copy_modal_desc', { name: field.name })"
    >
      <template #body>
        <USelectMenu
          v-model="copyFrom"
          :items="copyFromOptions"
          value-key="value"
          :placeholder="$t('editor.validation.choose_field')"
          searchable
        />
      </template>

      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('editor.validation.close')"
          @click="showCopyFormModal = false"
        />
        <UButton
          color="primary"
          @click="copyValidation"
          :label="$t('editor.validation.confirm_copy')"
        />
      </template>
    </UModal>

    <UModal
      v-model:open="showCopyToModal"
      :title="$t('editor.validation.copy_to_modal_title')"
      :description="$t('editor.validation.copy_to_modal_desc', { name: field.name })"
    >
      <template #body>
        <USelectMenu
          v-model="copyTo"
          :items="copyToOptions"
          value-key="value"
          :placeholder="$t('editor.validation.choose_fields')"
          :multiple="true"
          searchable
        />
      </template>

      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('editor.validation.close')"
          @click="showCopyToModal = false"
        />
        <UButton
          color="primary"
          @click="copyValidationToFields"
          :label="$t('editor.validation.confirm_copy')"
        />
      </template>
    </UModal>
  </div>
</template>

<script>
import { default as _has } from "lodash/has"
import ConditionEditor from "./form-logic-components/ConditionEditor.client.vue"
import ScrollableContainer from "~/components/dashboard/ScrollableContainer.vue"
import { hasIncompleteConditions } from "~/lib/forms/FormLogicConditionChecker.js"
import { buildConditionSummary, conditionSummaryText } from "~/lib/forms/conditionSummary.js"
import clonedeep from "~/lib/cloneDeep"
import { retargetConditionField } from "~/lib/forms/condition-references.js"

export default {
    name: 'FormValidation',
    components: { ConditionEditor, ScrollableContainer },
    props: {
        field: {
            type: Object,
            required: false
        },
        form: {
            type: Object,
            required: false
        }
    },

    setup() {
        const crisp = useCrisp()
        return {
            crisp,
            popoverSide: useConditionPopoverSide()
        }
    },

    data() {
        return {
            show: false,
            validation: this.field.validation?.error_conditions || {
                conditions: null,
                actions: [],
            },
            error_message: this.field.validation?.error_message || '',
            showCopyFormModal: false,
            copyFrom: null,
            showCopyToModal: false,
            copyTo: []
        }
    },

    computed: {
        conditionSummary() {
            return buildConditionSummary(this.validation.conditions, {
                properties: this.form?.properties || [],
                translate: (key, named) => this.$t(key, named ?? {}),
                limit: 3
            })
        },
        conditionSummaryTitle() {
            return conditionSummaryText(this.conditionSummary, (key, named) => this.$t(key, named ?? {}))
        },
        /**
         * `aria-label` replaces the button's content for assistive tech, so it
         * has to carry the summary rather than hide it. See
         * `FormBlockLogicEditor`.
         */
        triggerAriaLabel() {
            if (!this.hasConditions) return this.$t('editor.validation.add_rule')

            const count = this.conditionsCount === 1
                ? this.$t('editor.validation.rule_singular')
                : this.$t('editor.validation.rule_plural', { count: this.conditionsCount })

            return `${this.$t('form_logic.summary.edit')} — ${count}: ${this.conditionSummaryTitle}`
        },
        conditionsCount() {
            return this.conditionSummary.total
        },
        hasConditions() {
            return this.conditionsCount > 0
        },
        hasIncompleteRule() {
            return this.hasConditions && hasIncompleteConditions(this.validation.conditions)
        },
        copyFromOptions() {
            return this.form.properties
                .filter((field) => {
                    return (
                        field.id !== this.field.id &&
                        _has(field, "validation") &&
                        field.validation?.error_conditions &&
                        Object.keys(field.validation.error_conditions || {}).length > 0
                    )
                })
                .map((field) => {
                    return { label: field.name, value: field.id }
                })
        },
        copyToOptions() {
            return this.form.properties
                .filter((field) => {
                    return field.id !== this.field.id
                })
                .map((field) => {
                    return { label: field.name, value: field.id }
                })
        }
    },

    watch: {
        validation: {
            handler() {
                if (!this.field) return
                if (!this.field.validation) {
                    this.field.validation = {
                        error_conditions: this.validation,
                        error_message: this.error_message || '',
                    }
                    return
                }
                this.field.validation.error_conditions = this.validation
            },
            deep: true,
        },
        "field.id": {
            handler() {
                // On field change, reset validation
                this.validation = this.field?.validation?.error_conditions || {
                    conditions: null,
                    actions: [],
                }
                this.error_message = this.field?.validation?.error_message || ''
                if (this.field && !this.field.validation) {
                    this.field.validation = {
                        error_conditions: this.validation,
                        error_message: this.error_message,
                    }
                }
            },
        },
    },
    mounted() {
        if (!_has(this.field, "validation") || !this.field.validation) {
            this.field.validation = {
                error_conditions: this.validation,
                error_message: this.error_message 
            }
        }
    },
    methods: {
        openHelpArticle() {
            this.crisp.openHelpdeskArticle('how-to-add-custom-validation-to-a-field-elzuxy')
        },
        clearAll() {
            this.validation.conditions = null
            if (this.field.validation) {
                this.field.validation.error_message = ''
            }
        },
        copyValidation() {
            if (this.copyFrom) {
                const sourceField = this.form.properties.find((property) => {
                    return property.id === this.copyFrom
                })
                if (sourceField && sourceField.validation?.error_conditions) {
                    // The rule checks this field's answer now, not the source's.
                    const copied = clonedeep(sourceField.validation.error_conditions)
                    this.validation = {
                        ...copied,
                        conditions: retargetConditionField(copied.conditions, sourceField.id, this.field.id),
                    }
                    if (sourceField.validation.error_message) {
                        if (!this.field.validation) {
                            this.field.validation = {
                                error_conditions: this.validation,
                                error_message: '',
                            }
                        }
                        this.field.validation.error_message = sourceField.validation.error_message
                    }
                }
            }
            this.showCopyFormModal = false
        },
        copyValidationToFields() {
            if (this.copyTo.length) {
                this.copyTo.forEach((fieldId) => {
                    const targetField = this.form.properties.find(
                        (property) => property.id === fieldId
                    )
                    if (targetField) {
                        if (!targetField.validation) {
                            targetField.validation = {}
                        }
                        const copied = clonedeep(this.validation)
                        targetField.validation.error_conditions = {
                            ...copied,
                            conditions: retargetConditionField(copied.conditions, this.field.id, targetField.id),
                        }
                        if (this.field.validation?.error_message) {
                            targetField.validation.error_message = this.field.validation.error_message
                        }
                    }
                })
            }
            this.showCopyToModal = false
            this.copyTo = []
        }
    }
}
</script>
