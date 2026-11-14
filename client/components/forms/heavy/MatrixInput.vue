<template>
  <input-wrapper v-bind="inputWrapperProps">
    <template #label>
      <slot name="label" />
    </template>
    <!--
      The label above points here, so this has to be something a name can
      belong to. A matrix is one question answered across several rows, which
      is what `group` describes; without it the label referenced a plain div
      and the required state had nowhere to live but the individual rows.
    -->
    <div
      :id="inputId"
      role="group"
      :aria-labelledby="label ? labelId : undefined"
      :class="ui.container({ class: props.ui?.slots?.container })"
      :tabindex="disabled ? 0 : undefined"
    >
      <table class="w-full table-auto">
        <thead class="">
          <tr>
            <!--
              The corner cell above the row labels heads nothing, and an empty
              `th` is an unnamed header (axe: `empty-table-header`). Every other
              header in this table is already a `td`, so this one follows.
            -->
            <td
              class="text-start w-auto max-w-xs z-20"
              :class="[ui.headerCell({ class: props.ui?.slots?.headerCell }), ui.stickyCell({ class: props.ui?.slots?.stickyCell })]"
            />
            <td
              v-for="column in columns"
              :key="column"
              :class="[
                ['minimal', 'transparent'].includes(resolvedTheme) ? '' : 'border-s',
                'max-w-24 overflow-hidden',
                ui.cell({ class: props.ui?.slots?.cell })
              ]"
            >
              <div :class="ui.headerCell({ class: props.ui?.slots?.headerCell })">
                {{ column }}
              </div>
            </td>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(row, rowIndex) in rows"
            :key="rowIndex"
            class="border-t border-neutral-300 dark:border-neutral-600"
            role="radiogroup"
            :aria-label="fieldAriaLabel($t('forms.matrixInput.row_options_aria', { row }))"
            :aria-required="ariaRequired"
            :aria-invalid="ariaInvalid"
            :aria-describedby="ariaDescribedBy"
          >
            <td
              class="text-start w-auto max-w-24 overflow-hidden"
              :class="ui.stickyCell({ class: props.ui?.slots?.stickyCell })"
            >
              <div :class="ui.rowCell({ class: props.ui?.slots?.rowCell })">
                {{ row }}
              </div>
            </td>
            <td
              v-for="(column, columnIndex) in columns"
              :key="row + column"
              role="radio"
              :aria-label="column"
              :data-matrix-cell="`${rowIndex}-${columnIndex}`"
              :tabindex="cellTabIndex(row, column)"
              :aria-checked="compVal && compVal[row] === column"
              :class="[
                ['minimal', 'transparent'].includes(resolvedTheme) ? '' : 'border-s',
                ui.cell({ class: props.ui?.slots?.cell }),
                ui.cellHover({ class: props.ui?.slots?.cellHover }),
                ui.option({ class: props.ui?.slots?.option })
              ]"
              @click="onSelect(row, column)"
              @keydown="onKeyDown($event, row, column, rowIndex, columnIndex)"
            >
              <div :class="ui.iconWrapper({ class: props.ui?.slots?.iconWrapper })">
                <RadioButtonIcon
                  v-if="compVal"
                  :key="row+column"
                  :is-checked="compVal[row] === column"
                  :color="color"
                  :theme="resolvedTheme"
                />
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <template #help>
      <slot name="help" />
    </template>
    <template #error>
      <slot name="error" />
    </template>
  </input-wrapper>
</template>
<script setup>
import { watch } from "vue"
import { inputProps, useFormInput } from "../useFormInput.js"
import RadioButtonIcon from "../core/components/RadioButtonIcon.vue"
import { matrixInputTheme } from '~/lib/forms/themes/matrix-input.theme.js'

const props = defineProps({
  ...inputProps,
  rows: { type: Array, required: true },
  columns: { type: Array, required: true },
})

const emit = defineEmits(['update:modelValue', 'focus', 'blur'])

const { compVal, inputWrapperProps, ui, resolvedTheme, ariaInvalid, ariaDescribedBy, ariaRequired, inputId, labelId, fieldAriaLabel } = useFormInput(props, { emit }, {
  variants: matrixInputTheme
})

const clamp = (index, max) => Math.min(Math.max(index, 0), max)

const isRtl = (el) => {
  const dir = el?.closest?.('[dir]')?.getAttribute('dir')
    || (typeof document !== 'undefined' ? document.documentElement.getAttribute('dir') : null)
  return String(dir || '').toLowerCase() === 'rtl'
}

const focusCell = (fromEl, rowIndex, columnIndex) => {
  const table = fromEl?.closest?.('table')
  table?.querySelector(`[data-matrix-cell="${rowIndex}-${columnIndex}"]`)?.focus()
}

/**
 * Roving tabindex, matching ScaleInput and RatingInput. Each row is its own
 * radiogroup, so exactly one cell per row is tabbable — the chosen answer, or
 * the first option when the row is still unanswered. Without this a 5x5 matrix
 * costs a keyboard user 25 tab stops to cross instead of 5.
 */
const cellTabIndex = (row, column) => {
  if (props.disabled) {
    return -1
  }

  const selected = compVal.value?.[row]
  const active = props.columns.includes(selected) ? selected : props.columns[0]
  return column === active ? 0 : -1
}

const onSelect = (row, column) => {
  if (props.disabled) {
    return
  }

  // Create a new object to ensure reactivity is triggered correctly.
  const newValue = { ...(compVal.value || {}) }

  if (newValue[row] === column && !props.required) {
    // Unset the value if it's already selected and not required
    newValue[row] = null
  } else {
    newValue[row] = column
  }
  
  // Assigning a new object to compVal.value will trigger the setter in useFormInput
  compVal.value = newValue
}

const onKeyDown = (event, row, column, rowIndex, columnIndex) => {
  if (props.disabled) {
    return
  }

  const lastColumn = props.columns.length - 1
  const lastRow = props.rows.length - 1
  let nextRow = rowIndex
  let nextColumn = columnIndex

  // The product is Hebrew-first, so the columns paint right-to-left and a
  // logical "next column" sits to the *left*. Resolve against the rendered
  // direction so the arrow keys follow the eye rather than the array index.
  const rtl = isRtl(event.currentTarget)
  const forward = rtl ? -1 : 1

  switch (event.key) {
    case 'ArrowRight':
      nextColumn = clamp(columnIndex + forward, lastColumn)
      break
    case 'ArrowLeft':
      nextColumn = clamp(columnIndex - forward, lastColumn)
      break
    case 'ArrowDown':
      nextRow = clamp(rowIndex + 1, lastRow)
      break
    case 'ArrowUp':
      nextRow = clamp(rowIndex - 1, lastRow)
      break
    case 'Home':
      nextColumn = 0
      break
    case 'End':
      nextColumn = lastColumn
      break
    case 'Enter':
    case ' ':
      event.preventDefault()
      onSelect(row, column)
      return
    default:
      return
  }

  event.preventDefault()

  if (nextRow !== rowIndex || nextColumn !== columnIndex) {
    focusCell(event.currentTarget, nextRow, nextColumn)
  }
}

watch(compVal, (val) => {
  if (!val || typeof val !== 'object') {
    compVal.value = {}
  }
}, { immediate: true, deep: true })
</script>
