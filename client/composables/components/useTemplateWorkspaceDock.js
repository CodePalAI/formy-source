import { computed } from 'vue'
import { useMediaQuery } from '@vueuse/core'

export function useTemplateWorkspaceDock(route) {
  const mobile = useMediaQuery('(max-width: 639px)')
  const isTemplateWorkspace = computed(() => route.name === 'templates-my-templates')
  const docked = computed(() => isTemplateWorkspace.value && mobile.value)

  return {
    isTemplateWorkspace,
    docked,
    supportTarget: computed(() => docked.value ? '#template-workspace-support-dock' : 'body'),
    adminTarget: computed(() => docked.value ? '#template-workspace-admin-dock' : 'body'),
  }
}
