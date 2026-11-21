import { computed } from 'vue'

export function withOriginalVariables(options = {}) {
  const callbacks = { ...options }
  if (options.onMutate) {
    callbacks.onMutate = (request, ...args) => options.onMutate(request.variables, ...args)
  }
  if (options.onSuccess) {
    callbacks.onSuccess = (data, request, ...args) => options.onSuccess(data, request.variables, ...args)
  }
  if (options.onError) {
    callbacks.onError = (error, request, ...args) => options.onError(error, request.variables, ...args)
  }
  if (options.onSettled) {
    callbacks.onSettled = (data, error, request, ...args) => options.onSettled(data, error, request.variables, ...args)
  }
  return callbacks
}

export function withCapturedMutationVariables(mutation, capture) {
  return {
    ...mutation,
    variables: computed(() => mutation.variables.value?.variables),
    mutate: (variables, callbacks) => mutation.mutate(capture(variables), withOriginalVariables(callbacks)),
    mutateAsync: (variables, callbacks) => mutation.mutateAsync(capture(variables), withOriginalVariables(callbacks)),
  }
}
