import {
  emitEditorFormDeleted,
  emitEditorFormSaved,
  emitEditorNavigateBack,
} from '~/lib/sdk/editorEmbedBridge'
import { createGatedSdkEmitter } from '~/lib/sdk/sdkFeatureGate.js'
import { useFeatureFlagRef } from '~/composables/useFeatureFlag.js'

export function useEditorEmbedBridge() {
  const enabled = useFeatureFlagRef('upstream_v2.sdk_bridge', false)
  const gate = emitter => createGatedSdkEmitter(() => enabled.value, emitter)

  return {
    emitFormSaved: gate(emitEditorFormSaved),
    emitFormDeleted: gate(emitEditorFormDeleted),
    emitNavigateBack: gate(emitEditorNavigateBack),
  }
}
