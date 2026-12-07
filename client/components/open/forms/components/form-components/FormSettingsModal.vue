<template>
  <SettingsModal
    ref="shell"
    v-model="isOpen"
    v-model:activeTab="activeTab"
    :guard="guardLeave"
    @close="closeModal"
  >
    <SettingsModalPage
      id="general"
      :label="$t('editor.settings_modal.general')"
      icon="i-heroicons-information-circle"
    >
      <FormInformation />
    </SettingsModalPage>

    <SettingsModalPage
      id="submission"
      :label="$t('editor.settings_modal.submission')"
      icon="i-heroicons-paper-airplane"
    >
      <FormSubmissionSettings />
    </SettingsModalPage>

    <SettingsModalPage
      id="privacy"
      :label="$t('editor.settings_modal.privacy')"
      icon="i-heroicons-lock-closed"
    >
      <FormPrivacySettings />
    </SettingsModalPage>

    <SettingsModalPage
      id="security"
      :label="$t('editor.settings_modal.security')"
      icon="i-heroicons-shield-check"
    >
      <FormSecurityAccess />
    </SettingsModalPage>

    <SettingsModalPage
      id="seo"
      :label="$t('editor.settings_modal.seo')"
      icon="i-heroicons-link"
    >
      <FormCustomSeo />
    </SettingsModalPage>

    <SettingsModalPage
      id="analytics"
      :label="$t('editor.settings_modal.analytics')"
      icon="i-heroicons-chart-bar"
    >
      <FormAnalyticsSettings />
    </SettingsModalPage>

    <SettingsModalPage
      id="custom-code"
      :label="$t('editor.settings_modal.custom_code')"
      icon="i-heroicons-code-bracket"
    >
      <FormCustomCode />
    </SettingsModalPage>

  </SettingsModal>

  <FormSettingsGuardDialog
    :model-value="isBlocking"
    :issues="blockedIssues"
    :tab-label="blockedTabLabel"
    :closing="blockedByClose"
    @resolve="guard.resolveBlock"
  />
</template>

<script setup>
import { storeToRefs } from 'pinia'
import { useEventListener } from '@vueuse/core'
import { selfHostedCustomCodeAllowed } from '~/lib/utils.js'
import SettingsModal from '~/components/pages/settings/SettingsModal.vue'
import SettingsModalPage from '~/components/pages/settings/SettingsModalPage.vue'
import FormInformation from '~/components/open/forms/components/form-components/FormInformation.vue'
import FormSubmissionSettings from '~/components/open/forms/components/form-components/FormSubmissionSettings.vue'
import FormPrivacySettings from '~/components/open/forms/components/form-components/FormPrivacySettings.vue'
import FormSecurityAccess from '~/components/open/forms/components/form-components/FormSecurityAccess.vue'
import FormCustomSeo from '~/components/open/forms/components/form-components/FormCustomSeo.vue'
import FormCustomCode from '~/components/open/forms/components/form-components/FormCustomCode.vue'
import FormAnalyticsSettings from '~/components/open/forms/components/form-components/FormAnalyticsSettings.vue'
import FormSettingsGuardDialog from '~/components/open/forms/components/form-components/FormSettingsGuardDialog.vue'
import { useFormSettingsGuard } from '~/composables/forms/useFormSettingsGuard.js'
import { useWorkingFormStore } from '~/stores/working_form'

const emit = defineEmits(['close', 'update:activeTab'])

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  activeTab: {
    type: String,
    default: 'general'
  }
})

const { t } = useI18n()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)

const shell = ref(null)

// Modal state
const isOpen = computed({
  get: () => props.modelValue,
  set: (value) => emit('close', value)
})

// Active tab state
const activeTab = computed({
  get: () => props.activeTab,
  set: (value) => emit('update:activeTab', value)
})

const TAB_LABEL_KEYS = {
  'general': 'editor.settings_modal.general',
  'submission': 'editor.settings_modal.submission',
  'privacy': 'editor.settings_modal.privacy',
  'security': 'editor.settings_modal.security',
  'seo': 'editor.settings_modal.seo',
  'analytics': 'editor.settings_modal.analytics',
  'custom-code': 'editor.settings_modal.custom_code',
}

const tabLabel = (tabId) => (TAB_LABEL_KEYS[tabId] ? t(TAB_LABEL_KEYS[tabId]) : '')

// The editor publishes this for exactly this purpose: a descendant that needs
// the current form written out now rather than whenever the autosave debounce
// next fires. Optional so the modal still mounts in isolation (tests).
const silentSave = inject('formy:editor:silentSave', null)

/**
 * Scrolls the offending field into view and focuses it.
 *
 * `useFormInput` derives an input's DOM id from its `name`, which is the same
 * key the validators report, so the issue key is enough to find the element.
 */
const focusIssue = (issue) => {
  if (!import.meta.client || !issue?.key) return
  nextTick(() => {
    const element = document.getElementById(issue.key)
    if (!element) return
    element.scrollIntoView({ block: 'center', behavior: 'smooth' })
    if (typeof element.focus === 'function') element.focus({ preventScroll: true })
  })
}

const guard = useFormSettingsGuard({
  getForm: () => form.value,
  save: silentSave ? (mode => silentSave(mode)) : null,
  onFocusIssue: focusIssue,
  validationOptions: { selfHostedCustomCode: selfHostedCustomCodeAllowed() },
})

const isBlocking = computed(() => guard.isBlocking.value)
const blockedByClose = computed(() => guard.blockedByClose.value)

/**
 * `form-save-errors.js` reports some params as translation keys rather than
 * finished strings (a provider's display name, for instance), so they have to
 * be resolved before interpolation.
 */
const resolveParams = (params) => {
  const resolved = { ...(params || {}) }
  Object.entries(params || {}).forEach(([name, value]) => {
    if (name.endsWith('LabelKey') && typeof value === 'string') {
      resolved[name] = t(value)
      resolved[name.replace(/LabelKey$/, '')] = t(value)
    }
  })
  return resolved
}

// Messages are resolved here rather than in the composable so the rule set
// stays i18n-free and unit-testable.
const blockedIssues = computed(() => guard.blockedIssues.value.map(item => ({
  key: item.key,
  message: item.messageKey
    ? t(item.messageKey, resolveParams(item.messageParams))
    : (item.message || ''),
})))

const blockedTabLabel = computed(() => tabLabel(guard.blockedTabId.value))

const guardLeave = (fromId, toId) => guard
  .requestLeave(fromId, { closing: toId === null })
  .then((allowed) => {
    if (!allowed) return false

    // Leaving commits, and a commit the user did not ask for should still be
    // acknowledged -- otherwise closing the dialog on a real edit looks
    // identical to closing it on nothing. Only on the way out, though: a toast
    // per tab switch would be noise.
    if (toId === null && guard.savedOnLeave.value) {
      useAlert().success(t('editor.settings_guard.saved_toast'))
    }

    // A permitted move means the tab being entered becomes the new undo point.
    guard.captureBaseline(toId)
    return true
  })

// Entering a tab (including the first one when the modal opens) establishes
// what "undo my changes" restores to. Because leaving a tab always saves, that
// baseline is also the last persisted state.
watch(() => props.activeTab, (tabId) => {
  if (isOpen.value) guard.captureBaseline(tabId)
})

watch(isOpen, (open) => {
  if (open) guard.captureBaseline(props.activeTab)
}, { immediate: true })

// Methods
const closeModal = () => {
  isOpen.value = false
}

// Escape closes the settings, through the same guard as the X button instead
// of being the one way out of a broken tab. Only while the settings are the
// dialog in front: a question or the plan dialog opened over them takes its
// own Escape, where closing the settings underneath would leave it standing.
// Like a shortcut, it leaves a field that is being typed in alone.
const typingIn = (element) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(element?.tagName)
  || ['true', 'plaintext-only'].includes(element?.contentEditable)
useEventListener(globalThis.window, 'keydown', (event) => {
  // The modal is rendered even while closed, so this must no-op rather than
  // run a guard (and therefore a save) for a dialog nobody has open.
  if (event.key !== 'Escape' || !isOpen.value || typingIn(globalThis.document?.activeElement)) return
  if (shell.value?.isInFront && !shell.value.isInFront()) return
  event.preventDefault()
  if (shell.value?.requestClose) shell.value.requestClose()
  else closeModal()
})
</script>
