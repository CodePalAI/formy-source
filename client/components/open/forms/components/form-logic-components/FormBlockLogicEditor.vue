<template>
  <div
    v-if="logic"
    :key="resetKey"
  >
    <div class="flex flex-wrap gap-1 border-b pb-2">
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-arrow-down-on-square"
        class="text-ink-500"
        @click="showCopyFormModal = true"
      >
        {{ $t('editor.logic.copy_from') }}
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-heroicons-arrow-up-on-square"
        class="text-ink-500"
        @click="showCopyToModal = true"
      >
        {{ $t('editor.logic.copy_to') }}
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-opnform-mdi-clear-outline"
        class="text-ink-500"
        @click="clearAll"
      >
        {{ $t('editor.logic.clear') }}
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

    <!-- Conditions Card -->
    <div class="mt-4">
      <p class="text-xs font-medium text-ink-600 mb-2">{{ $t('editor.logic.when_true') }}</p>
      <ConditionSummaryButton
        v-model="logic.conditions"
        :form="form"
      />
    </div>

    <!-- Divider Line -->
    <div class="flex items-center my-5">
      <div class="flex-1 border-b border-ink-200"></div>
      <span class="px-4 py-1 text-xs font-medium text-ink-600 bg-white border border-ink-200 rounded-full">{{ $t('editor.logic.then') }}</span>
      <div class="flex-1 border-b border-ink-200"></div>
    </div>

    <div>
      <p class="text-xs font-medium text-ink-600 mb-2">{{ $t('editor.logic.actions_title') }}</p>
      <div class="p-3 border border-ink-200 rounded-lg bg-ink-50/60">
        <flat-select-input
          :key="resetKey"
          v-model="logic.actions"
          name="actions"
          :multiple="true"
          :placeholder="$t('editor.logic.select_actions')"
          :options="actionOptions"
          :disable-options="unavailableActions"
          :disable-options-tooltip="$t('editor.logic.require_needs_show')"
          @update:model-value="onActionInput"
          clearable
        />

        <!--
          The destination sits inside the action's own box rather than beside
          it: it is not a second thing to configure, it is the other half of
          "jump" — an action that means nothing until it has somewhere to land.
          A separator rather than a nested card, because a border inside a
          border reads as two unrelated controls.
        -->
        <div
          v-if="showsSkipTarget"
          class="mt-3 pt-3 border-t border-ink-200"
        >
          <p class="text-xs font-medium text-ink-600 mb-2">{{ $t('editor.logic.skip_to_label') }}</p>
          <USelectMenu
            v-model="logic.skipTo"
            :items="skipTargetOptions"
            value-key="value"
            :placeholder="$t('editor.logic.skip_to_placeholder')"
            :disabled="skipTargetOptions.length === 0"
            class="w-full"
          />
          <p
            v-if="skipTargetOptions.length"
            class="mt-2 text-xs text-ink-500"
          >
            {{ $t('editor.logic.skip_forward_only') }}
          </p>
        </div>

        <!--
          Where the value comes from and what it is, read as one sentence
          rather than two settings: "a fixed value / this text". Split across
          separate labelled rows it became a small form of its own inside a
          rule that is already a form.
        -->
        <div
          v-if="showsSetValue"
          class="mt-3 pt-3 border-t border-ink-200"
        >
          <p class="text-xs font-medium text-ink-600 mb-2">{{ $t('editor.logic.set_value_label') }}</p>
          <div class="flex flex-col sm:flex-row gap-2">
            <USelectMenu
              v-model="setValueSource"
              :items="setValueSourceOptions"
              value-key="value"
              class="sm:w-40 shrink-0"
            />
            <USelectMenu
              v-if="setValueSource === 'field'"
              v-model="setValueFieldId"
              :items="setValueFieldOptions"
              value-key="value"
              :placeholder="$t('editor.logic.set_value_field_placeholder')"
              :disabled="setValueFieldOptions.length === 0"
              class="flex-1 min-w-0"
            />
            <USelectMenu
              v-else-if="setValueChoices"
              v-model="setValueLiteral"
              :items="setValueChoices"
              value-key="value"
              :placeholder="$t('editor.logic.set_value_choice_placeholder')"
              class="flex-1 min-w-0"
            />
            <UInput
              v-else
              v-model="setValueLiteral"
              :type="setValueInputType"
              :dir="setValueInputType === 'text' ? fieldDir(setValueLiteral) : 'ltr'"
              :placeholder="$t('editor.logic.set_value_placeholder')"
              class="flex-1 min-w-0"
            />
          </div>
          <p class="mt-2 text-xs text-ink-500">
            {{ field.hidden ? $t('editor.logic.set_value_hidden_hint') : $t('editor.logic.set_value_lock_hint') }}
          </p>
        </div>
      </div>

      <!--
        Three ways a filled-in value can be saved and quietly do the wrong
        thing. Stated as what the respondent will end up with, because an
        author who has never written logic cannot act on "unresolved forward
        reference".
      -->
      <p
        v-for="warning in setValueWarnings"
        :key="warning"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle"
          class="size-4 shrink-0 mt-px"
        />
        <span>{{ warning }}</span>
      </p>
      <!--
        Four ways a jump can be saved and never fire. All stated in the
        author's own terms — what the respondent will see instead — because
        "invalid skip target" tells someone who has never written logic
        nothing at all about what they did or how to undo it.
      -->
      <p
        v-for="warning in skipWarnings"
        :key="warning"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t(warning) }}</span>
      </p>
      <!--
        The two actions are swapped for each other silently, which reads as the
        editor refusing what the author asked for. What they almost always want
        — appears on a condition, required once it does — is reachable, but only
        by inverting the field's own state first, and nothing said so.
      -->
      <p
        v-if="actionsCollided"
        class="mt-2 flex items-start gap-1.5 text-xs text-ink-500"
      >
        <UIcon
          name="i-heroicons-information-circle-20-solid"
          class="mt-0.5 size-4 shrink-0 text-ink-400"
        />
        <span>{{ $t('editor.logic.actions_conflict') }}</span>
      </p>
      <!--
        The same rule as `unavailableActions`, for a form that was saved before
        it existed. Warned rather than corrected: the author chose these, and
        nothing here should quietly rewrite a live rule.
      -->
      <p
        v-if="requireWithoutShow"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t('editor.logic.require_without_show') }}</span>
      </p>
      <p
        v-if="requireOnLockedField"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t('editor.logic.require_on_locked') }}</span>
      </p>
      <!--
        Half-configured logic is silently dropped at save time by
        `useFormLogic().getLogicErrors`, which only surfaces in a modal after
        the author has moved on. Both halves are stated here, where they can
        still be fixed in one click.
      -->
      <p
        v-if="hasConditions && !hasActions"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t('editor.logic.missing_actions') }}</span>
      </p>
      <p
        v-else-if="!hasConditions && hasActions"
        class="mt-2 flex items-start gap-1.5 text-xs text-amber-700"
      >
        <UIcon
          name="i-heroicons-exclamation-triangle-20-solid"
          class="mt-0.5 size-4 shrink-0"
        />
        <span>{{ $t('editor.logic.missing_conditions') }}</span>
      </p>
    </div>

    <p class="text-ink-500 text-xs mt-2">
      {{ $t('editor.logic.hidden_not_required') }}
    </p>

    <UModal
      v-model:open="showCopyFormModal"
      :title="$t('editor.logic.copy_modal_title')"
      :description="$t('editor.logic.copy_modal_desc', { name: field.name })"
    >
      <template #body>
        <USelectMenu
          v-model="copyFrom"
          :items="copyFromOptions"
          value-key="value"
          :placeholder="$t('editor.logic.choose_field_block')"
          searchable
        />
      </template>

      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('editor.logic.close')"
          @click="showCopyFormModal = false"
        />
        <UButton
          color="primary"
          @click="copyLogic"
          :label="$t('editor.logic.confirm_copy')"
        />
      </template>
    </UModal>

    <UModal
      v-model:open="showCopyToModal"
      :title="$t('editor.logic.copy_to_modal_title')"
      :description="$t('editor.logic.copy_to_modal_desc', { name: field.name })"
    >
      <template #body>
        <USelectMenu
          v-if="copyToOptions.length"
          v-model="copyTo"
          :items="copyToOptions"
          value-key="value"
          :placeholder="$t('editor.logic.choose_fields')"
          :multiple="true"
          searchable
        />
        <p
          v-else
          class="text-sm text-ink-500"
        >
          {{ $t('editor.logic.copy_to_none') }}
        </p>
      </template>

      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          :label="$t('editor.logic.close')"
          @click="showCopyToModal = false"
        />
        <UButton
          v-if="copyToOptions.length"
          color="primary"
          @click="copyLogicToFields"
          :label="$t('editor.logic.confirm_copy')"
        />
      </template>
    </UModal>
  </div>
</template>

<script>
import ConditionSummaryButton from "./ConditionSummaryButton.vue"
import clonedeep from "~/lib/cloneDeep"
import { default as _has } from "lodash/has"
import { buildConditionSummary } from "~/lib/forms/conditionSummary.js"
import { formPages, pageIndexForBreakId } from "~/lib/forms/pageBreaks.js"
import { SET_VALUE_TARGET_TYPES } from "~/lib/forms/logicValues.js"
import { fieldDir } from "~/lib/bidi.js"
import FormPropertyLogicRule from "~/lib/forms/FormPropertyLogicRule.js"

export default {
  name: "FormBlockLogicEditor",
  components: { ConditionSummaryButton },
  props: {
    field: {
      type: Object,
      required: false,
    },
    form: {
      type: Object,
      required: false,
    },
  },

  setup() {
    return {
      crisp: useCrisp(),
      fieldDir,
    }
  },

  data() {
    return {
      resetKey: 0,
      // Set when the editor swaps one action for the other, so the reason can
      // be shown at the moment it happens rather than as standing advice.
      actionsCollided: false,
      logic: this.field.logic || {
        conditions: null,
        actions: [],
      },
      showCopyFormModal: false,
      copyFrom: null,
      showCopyToModal: false,
      copyTo: [],
    }
  },

  computed: {
    conditionSummary() {
      return buildConditionSummary(this.logic.conditions, {
        properties: this.form?.properties || [],
        translate: (key, named) => this.$t(key, named ?? {}),
        limit: 3,
      })
    },
    conditionsCount() {
      return this.conditionSummary.total
    },
    hasConditions() {
      return this.conditionsCount > 0
    },
    hasActions() {
      return Array.isArray(this.logic.actions) && this.logic.actions.length > 0
    },
    copyFromOptions() {
      return this.form.properties
        .filter((field) => {
          return (
            field.id !== this.field.id &&
            _has(field, "logic") &&
            field.logic !== null &&
            Object.keys(field.logic || {}).length > 0
          )
        })
        .map((field) => {
          return { label: field.name, value: field.id }
        })
    },
    /**
     * Only the fields that can actually run this rule.
     *
     * Copying is a whole-blob clone, so it carries the actions across as well
     * as the conditions — and not every action fits every block. "Jump to
     * page" only means something on a page break; "fill in a value" needs a
     * field with somewhere to put one; a divider can only be shown or hidden.
     *
     * Offering those fields anyway did not produce a rule that quietly does
     * nothing. It produced a *save error*, raised by the server against a
     * field the author never opened, phrased as an invalid action. The copy
     * appeared to work, and the form then refused to save for reasons that
     * pointed somewhere else entirely.
     *
     * So the check is the same validator the save path runs, asked in advance:
     * would this rule be legal on that block? Anything it rejects is left out
     * of the list rather than explained, because the author has nothing to act
     * on — the rule is not wrong, the pairing is.
     */
    copyToOptions() {
      return this.form.properties
        .filter((field) => {
          if (field.id === this.field.id) return false
          return new FormPropertyLogicRule({ ...field, logic: this.logic }).isValid()
        })
        .map((field) => {
          return { label: field.name, value: field.id }
        })
    },
    /**
     * Requiring an answer to a field nobody is shown does nothing.
     *
     * `FormLogicPropertyResolver::shouldBeHidden()` only reveals a hidden field
     * for `show-block`, and the validator drops the requirement for anything
     * hidden — so "make required" on its own is a switch that reads as set and
     * has no effect anywhere. Closed off rather than explained, because the
     * author has no way to observe the difference.
     *
     * Left selectable when it is already chosen: disabling an option also
     * disables *un*choosing it, and a form saved this way before would have no
     * way out.
     */
    unavailableActions() {
      const chosen = this.logic.actions || []

      if (this.field.hidden
        && !chosen.includes('show-block')
        && !chosen.includes('require-answer')) {
        return ['require-answer']
      }

      return []
    },

    /** An older rule that was saved in exactly the state above. */
    requireWithoutShow() {
      const chosen = this.logic.actions || []

      return Boolean(this.field.hidden
        && chosen.includes('require-answer')
        && !chosen.includes('show-block'))
    },

    /**
     * The same shape one field-state along, and worse.
     *
     * A locked field is *shown*, so the validator does apply the requirement —
     * and the respondent cannot type into it. Prefilled through the link it is
     * fine, which is what a locked field is for, so this is a warning rather
     * than a closed door: arriving empty, it is a form nobody can submit and
     * nobody can fix.
     */
    requireOnLockedField() {
      const chosen = this.logic.actions || []

      return Boolean(this.field.disabled
        && chosen.includes('require-answer')
        && !chosen.includes('enable-block'))
    },

    /**
     * The page this break opens — where a respondent lands by pressing Next
     * without any branch. Null when the break opens no page at all: it is the
     * last block in the form, or the run before it holds nothing to show.
     */
    skipFromPageIndex() {
      return pageIndexForBreakId(this.form?.properties || [], this.field.id)
    },

    showsSetValue() {
      return (this.logic.actions || []).includes("set-value")
    },

    /**
     * The rule's payload, created on read.
     *
     * The action and its value are picked in that order, so between the two
     * clicks there is an action with nothing under it. Materialising the
     * object here means the controls below always have something to bind to;
     * `setValueDefinition` treats an empty one as unfinished, so nothing
     * fires and nothing saves until a value is actually chosen.
     */
    setValueDefinition() {
      if (!this.logic.setValue || typeof this.logic.setValue !== "object") {
        this.logic.setValue = { source: "literal", value: null, fieldId: null }
      }

      return this.logic.setValue
    },

    setValueSource: {
      get() {
        return this.setValueDefinition.source || "literal"
      },
      set(source) {
        // The two sources hold incompatible things — an id and a typed value —
        // so switching drops the other rather than leaving a stale id behind
        // that reappears if the author switches back and forgets they did.
        this.logic.setValue = {
          source,
          value: null,
          fieldId: null,
        }
      },
    },

    setValueLiteral: {
      get() {
        const value = this.setValueDefinition.value
        return value === null || value === undefined ? "" : value
      },
      set(value) {
        this.setValueDefinition.value = value === "" ? null : value
      },
    },

    setValueFieldId: {
      get() {
        return this.setValueDefinition.fieldId || null
      },
      set(fieldId) {
        this.setValueDefinition.fieldId = fieldId || null
      },
    },

    setValueSourceOptions() {
      return [
        { label: this.$t("editor.logic.set_value_source_literal"), value: "literal" },
        { label: this.$t("editor.logic.set_value_source_field"), value: "field" },
      ]
    },

    /**
     * Answers this field could be copied from.
     *
     * Itself excluded: a field copying its own value is a rule that either
     * does nothing or never settles, and neither is what the author meant.
     */
    setValueFieldOptions() {
      return (this.form?.properties || [])
        .filter((field) => field.id !== this.field.id && !field.type.startsWith("nf-"))
        .map((field) => ({ label: field.name, value: field.id }))
    },

    /**
     * A choice field can only be filled with one of its own options, so the
     * author picks rather than types. Typing was the faster way to write a
     * value the field would reject on submit and no one would see fail.
     */
    setValueChoices() {
      const options = this.field?.[this.field.type]?.options

      if (!Array.isArray(options) || options.length === 0) return null

      return options.map((option) => ({
        label: String(option.name ?? option),
        value: option.name ?? option,
      }))
    },

    setValueInputType() {
      if (["number", "rating", "scale", "slider"].includes(this.field.type)) return "number"
      if (this.field.type === "date") return "date"
      return "text"
    },

    setValueWarnings() {
      if (!this.showsSetValue) return []

      const warnings = []
      const definition = this.setValueDefinition

      if (!SET_VALUE_TARGET_TYPES.includes(this.field.type)) {
        warnings.push(this.$t("editor.logic.set_value_unsupported_type"))
        return warnings
      }

      if (definition.source === "field" && definition.fieldId) {
        const properties = this.form?.properties || []
        const sourceIndex = properties.findIndex((field) => field.id === definition.fieldId)
        const targetIndex = properties.findIndex((field) => field.id === this.field.id)

        // Copied from a question that comes later, the field fills in with
        // nothing: at the moment this one is on screen the source has not been
        // answered yet.
        if (sourceIndex > targetIndex) {
          warnings.push(this.$t("editor.logic.set_value_source_after"))
        }

        // A choice field accepts only its own options, and the server means
        // it. Copied text that is not one of them fails validation on submit —
        // on a field the respondent cannot edit, which leaves them stuck on a
        // form they have no way to fix.
        if (this.setValueChoices) {
          warnings.push(this.$t("editor.logic.set_value_copy_into_choice"))
        }

        // The field is locked while the rule applies, so `required` has
        // stopped asking the respondent for anything — the submit path drops
        // it rather than block a form on a value nobody can supply. Where the
        // author wanted a guarantee, it now belongs on the source.
        const source = properties[sourceIndex]
        if (this.field.required && source && !source.required) {
          warnings.push(this.$t("editor.logic.set_value_required_moot"))
        }
      }

      // A rule whose condition reads the very field it writes decides its own
      // trigger. It settles at whatever the first pass produced and then looks,
      // to the author, like a condition that is being ignored.
      if (this.conditionFieldIds.includes(this.field.id)) {
        warnings.push(this.$t("editor.logic.set_value_self_reference"))
      }

      return warnings
    },

    /** Every field mentioned anywhere in this rule's conditions. */
    conditionFieldIds() {
      const ids = []

      const walk = (node) => {
        if (!node || typeof node !== "object") return
        if (Array.isArray(node.children)) {
          node.children.forEach(walk)
          return
        }
        if (node.identifier) ids.push(node.identifier)
      }

      walk(this.logic.conditions)

      return ids
    },

    showsSkipTarget() {
      return this.field?.type === "nf-page-break"
        && (this.logic.actions || []).includes("skip-to-page")
    },

    /**
     * Only pages further on than the one this break already opens.
     *
     * The next page is left out because jumping to it *is* pressing Next —
     * offering it would put a choice in front of the author that changes
     * nothing. Everything before it is left out because a backward jump the
     * respondent cannot escape looks identical to a frozen form, and the
     * engine refuses those anyway; an option that silently does nothing when
     * picked is worse than an option that was never there.
     *
     * Pages are addressed by the break that opens them, not by their number,
     * because a number moves the moment a block is dragged.
     */
    skipTargetOptions() {
      const from = this.skipFromPageIndex
      if (from === null) return []

      return formPages(this.form?.properties || [])
        .filter((page) => page.index > from && page.openedBy)
        .map((page) => ({
          label: page.name
            ? this.$t("editor.logic.skip_target_named", {
              number: page.index + 1,
              name: page.name,
            })
            : this.$t("editor.logic.skip_target", { number: page.index + 1 }),
          value: page.openedBy,
        }))
    },

    /**
     * Every way this jump is saved but will never fire, in the order the
     * author can act on them. Warnings rather than blocks: each one describes
     * a form that still works, just not the way it reads.
     */
    skipWarnings() {
      if (!this.showsSkipTarget) return []

      const warnings = []
      const chosen = this.logic.actions || []

      if (chosen.includes("hide-block")) {
        warnings.push("editor.logic.skip_with_hide")
      } else if (this.field.hidden && !chosen.includes("show-block")) {
        warnings.push("editor.logic.skip_on_hidden_break")
      }

      if (this.skipFromPageIndex === null) {
        warnings.push("editor.logic.skip_break_inert")
      } else if (this.skipTargetOptions.length === 0) {
        warnings.push("editor.logic.skip_no_targets")
      } else if (!this.logic.skipTo) {
        warnings.push("editor.logic.skip_without_target")
      } else if (!this.skipTargetOptions.some((option) => option.value === this.logic.skipTo)) {
        warnings.push("editor.logic.skip_target_missing")
      }

      return warnings
    },

    actionOptions() {
      if (this.field.type === "nf-page-break") {
        return [
          this.field.hidden
            ? this.actionOption("show-block")
            : this.actionOption("hide-block"),
          this.actionOption("skip-to-page"),
        ]
      }

      if (
        [
          "nf-text",
          "nf-code",
          "nf-divider",
          "nf-image",
          "nf-video",
          "nf-audio",
        ].includes(this.field.type)
      ) {
        if (this.field.hidden) {
          return [this.actionOption("show-block")]
        } else {
          return [this.actionOption("hide-block")]
        }
      }

      const stateActions = this.field.hidden
        ? [
            this.actionOption("show-block"),
            this.actionOption("require-answer"),
          ]
        : this.field.disabled
          ? [
              this.actionOption("enable-block"),
              this.field.required
                ? this.actionOption("make-it-optional")
                : this.actionOption("require-answer"),
            ]
          : [
              this.actionOption("hide-block"),
              this.actionOption("disable-block"),
              this.field.required
                ? this.actionOption("make-it-optional")
                : this.actionOption("require-answer"),
            ]

      // Last, and offered in every field state above. The others change
      // whether the field is *seen*; this one changes what is *in* it, which
      // is why a hidden field — the whole reason most authors reach for it, to
      // tag a submission without asking the respondent anything — still gets
      // the option that its own state would otherwise rule out.
      if (SET_VALUE_TARGET_TYPES.includes(this.field.type)) {
        stateActions.push(this.actionOption("set-value"))
      }

      return stateActions
    },
  },

  watch: {
    logic: {
      handler() {
        this.field.logic = this.logic
      },
      deep: true,
    },
    "field.id": {
      handler() {
        // On field change, reset logic
        this.logic = this.field.logic || {
          conditions: null,
          actions: [],
        }
        // The collision belonged to the field that caused it. Left set, the
        // explanation follows the author to the next field and describes
        // something that never happened there.
        this.actionsCollided = false
      },
    },
    "field.required": "cleanConditions",
    "field.disabled": "cleanConditions",
    "field.hidden": "cleanConditions",
  },

  mounted() {
    if (!_has(this.field, "logic")) {
      this.field.logic = this.logic
    }
  },

  methods: {
    actionOption(value) {
      return {
        name: this.actionLabel(value),
        value,
      }
    },
    actionLabel(value) {
      const keyMap = {
        "show-block": "show_block",
        "hide-block": "hide_block",
        "require-answer": "require_answer",
        "enable-block": "enable_block",
        "disable-block": "disable_block",
        "make-it-optional": "make_it_optional",
        "skip-to-page": "skip_to_page",
        "set-value": "set_value",
      }
      const translationKey = keyMap[value]

      if (!translationKey) {
        return value
      }

      return this.$t(`form_logic.actions.${translationKey}`)
    },
    clearAll() {
      this.logic.conditions = null
      this.logic.actions = []
      delete this.logic.skipTo
      delete this.logic.setValue
      this.actionsCollided = false
      this.refreshActions()
    },
    onActionInput() {
      // A destination outlives the action that used it, and a rule saved with
      // a stale `skipTo` reads as a jump that was configured and then ignored
      // the next time anyone opens it.
      if (!(this.logic.actions || []).includes("skip-to-page")) {
        delete this.logic.skipTo
      }

      if (!(this.logic.actions || []).includes("set-value")) {
        delete this.logic.setValue
      }

      // Cleared first and re-set only where the swap really happens. Left to
      // the else branch, the hint survived every later edit — including the
      // show+require pairing it was telling the author to build, where it
      // reads "the previous action was replaced" about nothing at all.
      this.actionsCollided = false

      // Hiding a field and demanding an answer to it cancel out. The one
      // chosen most recently is the one the author just asked for, so it is
      // the one that survives.
      //
      // Read by position rather than by index: `set-value` can now sit
      // alongside these, and the pair is no longer guaranteed to be the first
      // two things in the list.
      const chosen = this.logic.actions || []
      const hideAt = chosen.indexOf("hide-block")
      const requireAt = chosen.indexOf("require-answer")

      if (hideAt !== -1 && requireAt !== -1) {
        const dropped = hideAt > requireAt ? "require-answer" : "hide-block"
        this.logic.actions = chosen.filter((action) => action !== dropped)
        this.actionsCollided = true
      }

      if (this.logic.actions.length >= 2) {
        this.refreshActions()
      }
    },
    cleanConditions() {
      const availableActions = this.actionOptions.map(function (op) {
        return op.value
      })
      this.logic.actions = availableActions.filter((value) =>
        this.logic.actions.includes(value),
      )
      // This runs when the field's own state changes, which is precisely the
      // step the hint asks for. Keeping it up past that point would explain a
      // swap to someone who has already acted on the explanation.
      this.actionsCollided = false
      this.refreshActions()
    },
    refreshActions() {
      this.resetKey++
    },
    openHelpArticle() {
      this.crisp.openHelpdeskArticle('how-do-i-add-logic-to-my-form-1lmguq5')
    },
    copyLogic() {
      if (this.copyFrom) {
        const property = this.form.properties.find((property) => {
          return property.id === this.copyFrom
        })
        if (property && property.logic) {
          this.logic = clonedeep(property.logic)
          this.cleanConditions()
        }
      }
      this.showCopyFormModal = false
    },
    copyLogicToFields() {
      if (this.copyTo.length) {
        this.copyTo.forEach((fieldId) => {
          const targetField = this.form.properties.find(
            (property) => property.id === fieldId
          )
          if (targetField) {
            targetField.logic = clonedeep(this.logic)
          }
        })
      }
      this.showCopyToModal = false
      this.copyTo = []
    },
  },
}
</script>
