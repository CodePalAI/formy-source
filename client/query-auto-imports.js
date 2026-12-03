// Keep the existing query globals without routing runtime imports through a
// barrel or exposing every nested query helper to Nuxt's automatic scan.
export const queryAutoImports = [
  { name: 'useWorkspaces', from: '~/composables/query/useWorkspaces.js' },
  { name: 'useCurrentWorkspace', from: '~/composables/query/useCurrentWorkspace.js' },
  { name: 'useWorkspaceUsers', from: '~/composables/query/useWorkspaceUsers.js' },
  { name: 'useAuth', from: '~/composables/query/useAuth.js' },
  { name: 'useOAuth', from: '~/composables/query/useOAuth.js' },
  { name: 'useTemplates', from: '~/composables/query/useTemplates.js' },
  { name: 'useTokens', from: '~/composables/query/useTokens.js' },
  { name: 'useForms', from: '~/composables/query/forms/useForms.js' },
  { name: 'useFormsList', from: '~/composables/query/forms/useFormsList.js' },
  { name: 'useTrashedForms', from: '~/composables/query/forms/useTrashedForms.js' },
  { name: 'useTrashedFormsCache', from: '~/composables/query/forms/useTrashedForms.js' },
  { name: 'useRestoreFormMutation', from: '~/composables/query/forms/useTrashedForms.js' },
  { name: 'useForceDeleteFormMutation', from: '~/composables/query/forms/useTrashedForms.js' },
  { name: 'useBulkRestoreFormsMutation', from: '~/composables/query/forms/useTrashedForms.js' },
  { name: 'useBulkForceDeleteFormsMutation', from: '~/composables/query/forms/useTrashedForms.js' },
  { name: 'useFormSubmissions', from: '~/composables/query/forms/useFormSubmissions.js' },
  { name: 'useFormIntegrations', from: '~/composables/query/forms/useFormIntegrations.js' },
  { name: 'useFormAI', from: '~/composables/query/forms/useFormAI.js' },
  { name: 'useFormStats', from: '~/composables/query/forms/useFormStats.js' },
]
