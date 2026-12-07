<template>
  <transition name="fade">
    <div
      v-if="errorMessage"
      :id="id"
      :class="errorClasses"
      role="alert"
      aria-live="polite"
      v-html="errorMessage"
    />
  </transition>
</template>

<script>
import { escapeHtml } from '~/lib/utils'

export default {
  name: 'HasError',
  props: {
    id: {
      type: String,
      required: false,
      default: null,
    },
    form: {
      type: Object,
      required: false,
      default: null,
    },
    fieldId: {
      type: String,
      required: true,
    },
    fieldName: {
      type: String,
      required: false,
    },
    errorClasses: {
      type: String,
      default: 'has-error text-xs text-red-700 dark:text-red-300 break-words whitespace-break-spaces',
    },
  },
  computed: {
    errorMessage() {
      if (!this.form || !this.form.errors || !this.form.errors.any())
        return null
      // A sub-error key is always `{fieldId}.{index}` — the server registers
      // per-item rules as `{propertyId}.*`. Matching on the bare prefix meant
      // a short field id swallowed a longer one's errors: a field called
      // `sig` displayed the error belonging to `signer` under its own label.
      // Field ids are uuids when Formy creates them, but an imported or
      // API-created form can carry anything.
      const subErrorsKeys = Object.keys(this.form.errors.all()).filter(
        (key) => {
          return key.startsWith(`${this.fieldId}.`)
        },
      )
      let baseError
        = this.form.errors.get(this.fieldId)
        ?? (subErrorsKeys.length ? this.$t('forms.multiple_field_errors') : null)
      // If no error and no sub errors, return
      if (!baseError)
        return null

      // Check if baseError starts with "The {field.name} field" and replace if necessary
      if (baseError.startsWith(`The ${this.fieldName} field`)) {
        baseError = baseError.replace(`The ${this.fieldName} field`, 'This field')
      }

      const escapedBaseError = escapeHtml(baseError)
      const coreError = `<p>${escapedBaseError}</p>`
      if (subErrorsKeys.length) {
        // join('') matters: interpolating the array itself would put a
        // literal comma between every bullet.
        const items = subErrorsKeys
          .map(key => `<li>${this.getSubError(key)}</li>`)
          .join('')
        return coreError + `<ul class='list-disc list-inside'>${items}</ul>`
      }

      return coreError
    },
  },
  methods: {
    getSubError(subErrorKey) {
      return escapeHtml(
        this.form.errors.get(subErrorKey).replace(subErrorKey, this.subErrorLabel(subErrorKey)),
      )
    },
    /**
     * Server errors on a repeated answer arrive as `{fieldId}.{index}` — one
     * per uploaded file, per selected option, per end of a date range. The
     * raw key is meaningless to a respondent, but the index is not: it says
     * which file, or which end of the range, is the problem. Two errors both
     * reading "item" is no more useful than the UUID was.
     */
    subErrorLabel(subErrorKey) {
      const index = /\.(\d+)$/.exec(subErrorKey)
      return index
        ? this.$t('forms.error_item_numbered', { index: Number(index[1]) + 1 })
        : this.$t('forms.error_item')
    },
  },
}
</script>
