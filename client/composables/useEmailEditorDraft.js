import cloneDeep from '~/lib/cloneDeep'
import { computed, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { useEventListener } from '@vueuse/core'

export function useEmailEditorDraft(source, defaults, {
  map = (value) => value,
  serialize = JSON.stringify,
  confirmLeave,
} = {}) {
  const draft = reactive(cloneDeep(defaults))
  const signature = () => serialize(draft)
  const saved = ref(signature())
  let loadedUuid = null

  const isDirty = computed(() => signature() !== saved.value)
  const fromRecord = (value) => ({ ...cloneDeep(defaults), ...cloneDeep(map(value)) })
  const markClean = () => { saved.value = signature() }

  function load(value) {
    Object.assign(draft, fromRecord(value))
    loadedUuid = value.uuid
    markClean()
  }

  function commit(value, submitted) {
    // A response must not erase edits made while the save was in flight.
    if (signature() === submitted) {
      load(value)
    } else {
      saved.value = serialize(fromRecord(value))
      loadedUuid = value.uuid
    }
  }

  watch(source, (value) => {
    if (value && (value.uuid !== loadedUuid || !isDirty.value)) load(value)
  }, { immediate: true })

  if (confirmLeave) {
    onBeforeRouteLeave(() => !isDirty.value || confirmLeave())
    onBeforeRouteUpdate((to, from) =>
      to.params.uuid === from.params.uuid || !isDirty.value || confirmLeave(),
    )
    useEventListener('beforeunload', (event) => {
      if (isDirty.value) {
        event.preventDefault()
        event.returnValue = ''
      }
    })
  }

  return { draft, isDirty, signature, load, commit, markClean }
}
