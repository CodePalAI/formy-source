import { useMutation } from '@tanstack/vue-query'
import { supportApi } from '~/api/support'

export function useSupportContact() {
  const create = () => useMutation({
    mutationFn: supportApi.create,
    retry: false,
    // Let an offline attempt fail visibly instead of silently pausing its submission.
    networkMode: 'always',
    gcTime: 0,
  })

  return { create }
}
