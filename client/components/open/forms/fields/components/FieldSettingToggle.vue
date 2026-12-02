<template>
  <div
    class="field-setting-toggle"
    :data-setting="name || undefined"
  >
    <!--
      Not dimmed as a block. The help line is the only thing telling an author
      why a switch cannot be used, and fading the whole row took it to 2.4:1 —
      making the explanation the least readable thing on it. The label carries
      the disabled state instead, and `USwitch` dims itself.
    -->
    <div class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <!--
          Not a `<label for>`: `USwitch` renders a `<button role="switch">`, and
          a label cannot name a button. `aria-label` on the switch carries the
          name instead, and the click handler here makes the text a hit target
          the way a working label would have been.
        -->
        <span
          class="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm"
          :class="[
            disabled ? 'cursor-not-allowed text-ink-500' : 'cursor-pointer text-ink-700',
            touchTarget ? 'min-h-11' : ''
          ]"
          @click="onLabelClick"
        >
          <slot name="label">{{ label }}</slot>
        </span>
        <p
          v-if="help"
          :id="`${switchId}-help`"
          class="mt-0.5 text-xs leading-relaxed"
          :class="disabled ? 'text-ink-600' : 'text-ink-500'"
        >
          {{ help }}
        </p>
        <slot name="help" />
      </div>

      <!--
        The switch sits at the trailing edge on its own row rather than in front
        of the label. Every row in the panel then has its control in the same
        place, so a column of switches scans as a column instead of as text with
        widgets embedded in it.
      -->
      <USwitch
        :id="switchId"
        v-model="checked"
        class="shrink-0"
        :class="touchTarget ? 'mx-1.5 my-3' : 'mt-0.5'"
        :disabled="disabled"
        :aria-label="ariaLabel || label || name"
        :aria-describedby="help ? `${switchId}-help` : undefined"
        :ui="{ base: switchBase }"
      />
    </div>

    <slot name="reveal" />
  </div>
</template>

<script setup>
/**
 * One switch row in the field settings panel.
 *
 * Wraps `USwitch` instead of reusing `ToggleSwitchInput` because that component
 * is a *form* input: it renders the control first and the label after it, which
 * is right inside a rendered form and wrong in a settings list. Keeping the two
 * separate means changing the panel's row layout can never move a control on a
 * respondent-facing form.
 */
const props = defineProps({
  /** Object holding the value — the field being edited. */
  form: { type: Object, default: null },
  /** Key on `form` to read and write. */
  name: { type: String, default: null },
  idPrefix: { type: String, default: '' },
  modelValue: { type: Boolean, default: undefined },
  label: { type: String, default: '' },
  help: { type: String, default: '' },
  ariaLabel: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  touchTarget: { type: Boolean, default: false },
})

const emit = defineEmits(['update:modelValue'])

// Resolved once in setup: `useId()` is only valid inside a setup context, and
// calling it from a computed getter re-entered on every re-render.
const fallbackId = useId()
const switchId = computed(() => `field-setting-${props.idPrefix ? `${props.idPrefix}-` : ''}${props.name || fallbackId}`)
const switchBase = computed(() => [
  "relative data-[state=checked]:bg-primary-500 focus-visible:outline-primary-500 before:absolute before:top-1/2 before:-translate-y-1/2 before:content-['']",
  props.touchTarget
    ? 'before:left-1/2 before:size-11 before:-translate-x-1/2'
    : 'before:start-0 before:h-6 before:w-full',
].join(' '))

const checked = computed({
  get() {
    if (props.form && props.name) return props.form[props.name] === true
    return props.modelValue === true
  },
  set(value) {
    // Written here so a toggle with no parent handler still works, and emitted
    // so one that has a handler can run its own rules on top — several of these
    // switches are mutually exclusive, and a few are plan-gated and revert.
    // The handler runs in the same tick, so it always has the last word.
    if (props.form && props.name) props.form[props.name] = value
    emit('update:modelValue', value)
  },
})

/**
 * Clicking the label text flips the switch.
 *
 * A nested control (the upgrade badge next to "secret input" opens a modal) is
 * left alone — the row should not toggle underneath a button the author meant
 * to press.
 */
function onLabelClick(event) {
  if (props.disabled) return
  if (event.target?.closest?.('a, button, [role="button"]')) return

  checked.value = !checked.value
}
</script>
