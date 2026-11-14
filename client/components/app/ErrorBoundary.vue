<template>
  <slot v-if="!error" />
  <slot
    v-else
    name="error"
    :error="error"
    :clear-error="clearError"
    :event-id="eventId"
  />
</template>
  
<script setup>
    import { captureException, withScope } from '@sentry/core'

    const props = defineProps({
        /**
         * Sentry tag naming the boundary. Reporting is opt-in: boundaries used
         * for self-healing recovery (e.g. the condition editor, which drops the
         * bad value and carries on) leave this unset so an already-handled,
         * expected error doesn't become Sentry noise.
         */
        sentryTag: { type: String, default: null },
        /** Extra context attached to the Sentry event (form slug, ids, …). */
        sentryContext: { type: Object, default: () => ({}) }
    })

    const error = ref()
    const eventId = ref(null)
    const emit = defineEmits(['on-error'])
    function clearError() {
        error.value = undefined
        eventId.value = null
    }
    onErrorCaptured(err => {
        error.value = err
        console.error(err)
        // `return false` below stops propagation to Vue's global error handler,
        // which is exactly what the Sentry SDK hooks into. Without capturing
        // here a caught crash would never leave the browser console.
        if (props.sentryTag) {
            eventId.value = withScope((scope) => {
                scope.setTag('error_boundary', props.sentryTag)
                scope.setContext('error_boundary', {
                    boundary: props.sentryTag,
                    ...props.sentryContext
                })
                return captureException(err, {
                    mechanism: { type: 'vue', handled: true }
                })
            })
        }
        emit('on-error', err, eventId.value)
        return false
    })
    const route = useRoute()
    watch(
        () => route.fullPath,
        () => {
            clearError()
        }
    )
    defineExpose({
        clearError
    })
</script>
  