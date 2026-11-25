<template>
  <div>
    <MentionInput
      v-model="compVal.message"
      :mentions="form.properties"
      name="message"
      class="mt-4"
      label="הודעת התראה"
      help="התאימו את תוכן הודעת ההתראה. לחצו @ כדי לכלול ערכי שדות מהטופס."
    />
    <toggle-switch-input
      v-model="compVal.include_submission_data"
      name="include_submission_data"
      class="mt-4"
      label="כלול נתוני טופס"
      help="כולל את פרטי התגובה שנשלחה בטופס"
    />
    <toggle-switch-input
      v-if="compVal.include_submission_data"
      v-model="compVal.include_hidden_fields_submission_data"
      name="include_hidden_fields_submission_data"
      class="mt-4"
      label="כלול שדות מוסתרים"
      help="אם פעיל, שדות מוסתרים ייכללו בהודעת ההתראה"
    />
    <toggle-switch-input
      v-model="compVal.link_open_form"
      name="link_open_form"
      class="mt-4"
      label="קישור 'פתיחת טופס'"
      help="קישור לעמוד הציבורי של הטופס"
    />
    <toggle-switch-input
      v-model="compVal.link_edit_form"
      name="link_edit_form"
      class="mt-4"
      label="קישור 'עריכת טופס'"
      help="קישור לעריכת הטופס בדשבורד"
    />
    <toggle-switch-input
      v-model="compVal.views_submissions_count"
      name="views_submissions_count"
      class="mt-4"
      label="נתוני טופס"
      help="מונה צפיות ותגובות"
    />
    <PlanFeatureGate
      v-if="form.editable_submissions || !canShareEditLink"
      feature="editable_submissions"
      :allowed="canShareEditLink"
      :workspace="planWorkspace"
      :label="$t('integrations.email.fields.link_edit_submission_label')"
      class="mt-4"
    >
    <toggle-switch-input
      v-model="compVal.link_edit_submission"
      name="link_edit_submission"
      :label="$t('integrations.email.fields.link_edit_submission_label')"
    >
      <template #label>
        <span>{{ $t('integrations.email.fields.link_edit_submission_label') }}</span>
        <ProTag
          feature="editable_submissions"
          :allowed="canShareEditLink"
          :workspace="planWorkspace"
          :interactive="false"
          class="ms-1"
        />
      </template>
    </toggle-switch-input>
    </PlanFeatureGate>
  </div>
</template>

<script>
import { computed } from 'vue'
import PlanFeatureGate from '~/components/app/PlanFeatureGate.vue'
import ProTag from '~/components/app/ProTag.vue'
import { formPlanWorkspace } from '~/lib/plan/feature-gates'
import { usePlanFeatureGate } from '~/composables/usePlanFeatureGate'
import { useCurrentWorkspace } from '~/composables/query/useCurrentWorkspace'

export default {
  name: "NotificationsMessageActions",
  components: { PlanFeatureGate, ProTag },
  props: {
    modelValue: { type: Object, required: false },
    form: { type: Object, required: true },
  },
  emits:  ['modelValue',  'input'],
  setup(props) {
    const { current: workspace } = useCurrentWorkspace()
    const planWorkspace = computed(() => formPlanWorkspace(props.form, workspace.value))
    const { isAllowed: canShareEditLink } = usePlanFeatureGate('editable_submissions', {
      workspace: planWorkspace,
    })
    return { planWorkspace, canShareEditLink }
  },
  data() {
    return {
      content: this.modelValue ?? {},
    }
  },

  computed: {
    compVal: {
      set(val) {
        this.content = val
        this.$emit("input", this.compVal)
      },
      get() {
        return this.content
      },
    },
  },

  watch: {
    modelValue(val) {
      this.content = val
    },
  },

  created() {
    if (this.compVal === undefined || this.compVal === null) {
      this.compVal = {}
    }
    [
      "message",
      "include_submission_data",
      'include_hidden_fields_submission_data',
      "link_open_form",
      "link_edit_form",
      "views_submissions_count",
      "link_edit_submission",
    ].forEach((keyname) => {
      if (this.compVal[keyname] === undefined) {
        if (keyname === 'message') {
          this.compVal[keyname] = 'שליחה חדשה לטופס'
        } else if (['include_hidden_fields_submission_data'].includes(keyname)) {
          this.compVal[keyname] = false
        } else {
          this.compVal[keyname] = true
        }
      }
    })
  },

  methods: {},
}
</script>
