<template>
  <UPopover arrow :content="{ align: 'end' }">
    <!--
      The button is the popover's direct child on purpose. Reka merges the
      trigger's props onto its first child element, and `TrackClick` renders a
      <span> — so wrapping the button in it put `type="button"`, `aria-haspopup`
      and `aria-expanded` on a span, which cannot carry them (axe:
      `aria-allowed-attr`, critical), while the real button announced none of
      its own state. The event is recorded from the button's click instead.
    -->
    <UButton
      variant="ghost"
      color="neutral"
      icon="i-heroicons-cog-6-tooth"
      aria-label="הגדרות מתקדמות"
      @click="trackOpen"
    />

    <template #content>
      <div class="p-4 w-80">
        <h3 class="font-semibold text-medium">
          הגדרות מתקדמות
        </h3>
        <p class="text-sm text-neutral-600">הגדירו אפשרויות שיתוף מתקדמות לטופס.</p>
        
        <div class="space-y-4">
          <toggle-switch-input
            :model-value="modelValue.auto_submit"
            name="auto_submit"
            label="שליחה אוטומטית"
            help="שולח את הטופס מיד עם פתיחת הכתובת"
            @update:model-value="onChangeAutoSubmit"
          />
        </div>
      </div>
    </template>
  </UPopover>
</template>

<script>

export default {
  name: "AdvancedFormUrlSettingsPopover",
  props: {
    form: {
      type: Object,
      required: true,
    },
    modelValue: {
      type: Object,
      required: true,
    },
  },

  emits: ['update:modelValue'],

  methods: {
    trackOpen() {
      useAmplitude().logEvent('advanced_form_url_settings_click', { form_id: this.form.id })
    },

    onChangeAutoSubmit(val) {
      const updatedValue = { ...this.modelValue, auto_submit: val }
      this.$emit('update:modelValue', updatedValue)
    },
  },
}
</script> 