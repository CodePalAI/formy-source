import { useQuery, useMutation } from '@tanstack/vue-query'
import { formsApi } from '~/api/forms'
import { handlePlanLimitError } from '~/composables/usePlanLimitUpgrade'

function withPlanLimit(options = {}) {
  const { onError: userOnError, ...rest } = options
  return {
    ...rest,
    onError: (err, vars, context) => {
      if (handlePlanLimitError(err)) return
      if (typeof userOnError === 'function') userOnError(err, vars, context)
    }
  }
}

export function useFormAI() {
  const aiGeneration = (generationId, options = {}) => {
    return useQuery({
      queryKey: ['ai', 'generation', generationId],
      queryFn: () => formsApi.ai.get(generationId, options),
      enabled: !!generationId,
      refetchInterval: (data) => {
        // Poll if generation is in progress
        return data?.status === 'processing' ? 2000 : false
      },
      ...options
    })
  }

  const generateForm = (options = {}) => {
    return useMutation({
      mutationFn: (data) => formsApi.ai.generate(data),
      ...withPlanLimit(options)
    })
  }

  const generateFields = (options = {}) => {
    return useMutation({
      mutationFn: (data) => formsApi.ai.generateFields(data),
      ...withPlanLimit(options)
    })
  }

  return {
    aiGeneration,
    generateForm,
    generateFields,
  }
} 