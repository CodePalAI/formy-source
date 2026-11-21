<template>
  <ErrorBoundary
    ref="error_boundary"
    @on-error="handleError"
  >
    <QueryBuilder
      v-model="query"
      :config="config"
      :where-text="$t('form_logic.when')"
      v-bind="$attrs"
      @update:model-value="onChange"
    >
      <template #rule="ruleCtrl">
        <component
          :is="ruleCtrl.ruleComponent"
          :model-value="ruleCtrl.ruleData"
          @update:model-value="ruleCtrl.updateRuleData"
        />
      </template>
    </QueryBuilder>
    <template #error="{ clearError }">
      <UAlert
        color="error"
        variant="subtle"
        :description="$t('editor.field_options.repeater.condition_render_error')"
      />
      <UButton
        color="neutral"
        variant="outline"
        class="mt-2 min-h-11"
        :label="$t('editor.field_options.repeater.condition_retry')"
        @click="clearError"
      />
    </template>
  </ErrorBoundary> 
</template>

<script>
import ErrorBoundary from '~/components/app/ErrorBoundary.vue'
import { defineComponent } from "vue"
import QueryBuilder from "~/components/tools/query-builder/QueryBuilder.vue"
import ColumnCondition from "./ColumnCondition.vue"
import blocksTypes from "~/data/blocks_types.json"
import OpenFilters from "~/data/open_filters.json"

export default {
  components: {
    QueryBuilder,
    ColumnCondition,
    ErrorBoundary,
  },

  props: {
    form: { type: Object, required: true },
    modelValue: { type: Object, required: false },
    customValidation: { type: Boolean, default: false },
    compact: { type: Boolean, default: false },
    preserveOnError: { type: Boolean, default: false },
  },
  emits:  ['update:modelValue'],

  data() {
    return {
      query: this.modelValue,
    }
  },

  computed: {
    rules() {
      const workspaceId = this.form.workspace_id
      const formSlug = this.form.slug
      const customValidation = this.customValidation
      const allFormProperties = this.form.properties || []

      // Form field rules. Only types open_filters.json maps comparators for:
      // a signature or repeater row has no operators, so ColumnCondition threw
      // on it and handleError() then cleared every condition already written.
      // The server refuses those types anyway (LogicPropertyValidator).
      const fieldRules = allFormProperties
        .filter((property) => {
          return property.type && typeof property.type === 'string' && !property.type.startsWith("nf-")
            && Boolean(OpenFilters[property.type]?.comparators)
        })
        .map((property) => {
          return {
            identifier: property.id,
            name: property.name,
            group: property.condition_group,
            // The field picker is the row an author scans first. Reusing the
            // palette's own type icon makes "which field is this?" answerable
            // without reading, and the picker already renders `icon` — upstream
            // simply never populates it.
            icon: blocksTypes[property.type]?.icon,
            component: (function () {
              return defineComponent({
                extends: ColumnCondition,
                // Vue's extends does not inherit setup.
                setup: ColumnCondition.setup,
                props: {
                  customValidation: {
                    type: Boolean,
                    default: customValidation
                  }
                },
                computed: {
                  property() {
                    return property
                  },
                  formProperties() {
                    return allFormProperties
                  },
                  viewContext() {
                    return {
                      form_slug: formSlug,
                      workspace_id: workspaceId,
                    }
                  },
                },
              })
            })(),
          }
        })

      return fieldRules
    },

    config() {
      return {
        compact: this.compact,
        operators: [
          {
            name: this.$t('form_logic.operators.and'),
            identifier: "and",
          },
          {
            name: this.$t('form_logic.operators.or'),
            identifier: "or",
          },
        ],
        rules: this.rules,
        colors: [
          "#ef4444",
          "#22c55e",
          "#f97316",
          "#0ea5e9",
          "#8b5cf6",
          "#ec4899",
        ],
      }
    },
  },

  watch: {
    modelValue() {
      this.query = this.modelValue
    },
  },

  methods: {
    onChange() {
      this.$emit("update:modelValue", this.query)
    },
    // If there was some changes to the structure, causing an issue, we clear the condition
    handleError (error) {
      if (this.preserveOnError) {
        console.error('Unable to render condition; preserving the saved value', error)
        return
      }
      this.$nextTick(() => {
        console.error('Error with condition - clearing previous value', error)
        this.query = null
        this.onChange()
        this.$refs['error_boundary'].clearError()
      })
    }
  }
}
</script>
