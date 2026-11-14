import { defineAsyncComponent, h } from 'vue'
import { isToastRegionHidden } from '~/lib/nameToastRegion.js'

const ConfirmationModal = defineAsyncComponent(() => import('~/components/global/ConfirmationModal.vue'))

export function useAlert() {
  const t = useNuxtApp().$i18n.t

  function success (message, autoClose = 10000, options = {}) {
    if (typeof message === 'object' && message !== null) {
      options = { ...message, ...options }
      message = options.description || options.message || ''
    }
    // Compose actions, optionally appending an "Open form" action when a form is provided
    const composedActions = Array.isArray(options.actions) ? [...options.actions] : []
    const form = options.form || options.openForm
    const shareUrl = form?.share_url || options.shareUrl
    if (form && shareUrl) {
      composedActions.push({
        label: options.openFormLabel ?? t('forms.open_form'),
        icon: 'i-heroicons-arrow-top-right-on-square',
        onClick: () => {
          if (form.visibility === 'draft') {
            useAlert().warning(t('dashboard.form_card.draft_warning'))
          } else if (import.meta.client) {
            window.open(shareUrl, '_blank')
          }
        }
      })
    }

    const extraOptions = { ...options }
    if (composedActions.length > 0) {
      extraOptions.actions = composedActions
    }

    return useToast().add({
      icon: 'i-heroicons-check-circle',
      title: options.title ?? t('common.success'),
      description: message,
      color: 'success',
      closeIcon: 'i-heroicons-x-mark-20-solid',
      duration: autoClose,
      ...extraOptions
    })
  }

  function error (message, autoClose = 10000, options = {}) {
    return useToast().add({
      icon: 'i-heroicons-exclamation-circle',
      title: options.title ?? t('common.error'),
      description: message,
      color: 'error',
      duration: autoClose,
      closeIcon: 'i-heroicons-x-mark-20-solid',
      ...options
    })
  }

  function warning (message, autoClose = 10000, options = {}) {
    return useToast().add({
      icon: 'i-heroicons-exclamation-triangle',
      title: options.title ?? t('common.warning'),
      description: message,
      color: 'warning',
      duration: autoClose,
      closeIcon: 'i-heroicons-x-mark-20-solid',
      ...options
    })
  }

  function confirm (
    message,
    onSuccess,
    onFailure = null,
    autoClose = 10000,
    options = {}
  ) {
    if (typeof document !== 'undefined' && isToastRegionHidden()) {
      const modal = useOverlay().create(ConfirmationModal, { destroyOnClose: true })
      return modal.open({
        title: options.title ?? t('common.are_you_sure'),
        message: options.description ?? message,
        successLabel: options.successLabel ?? t('common.yes'),
        failureLabel: options.failureLabel ?? t('common.no'),
        color: options.color ?? 'primary',
      }).then((confirmed) => {
        if (confirmed === true) return onSuccess()
        if (confirmed === false && onFailure) return onFailure()
      })
    }

    return useToast().add({
      icon: 'i-heroicons-question-mark-circle',
      title: options.title ?? t('common.are_you_sure'),
      description: message,
      color: 'info',
      duration: autoClose,
      actions: [
        { label: options.successLabel ?? t('common.yes'), onClick: onSuccess },
        { label: options.failureLabel ?? t('common.no'), onClick: onFailure }
      ],
      ...options
    })
  }

  function remove (id) {
    useToast().remove(id)
  }

  function validationError(error, autoClose = 10000, options = {}) {
    const message = error.message || t('forms.validation_error')
    let description = message

    if (error.errors) {
      description = Object.entries(error.errors)
        .map(([field, messages]) => {
          // Format the field name (remove dots and array indices)
          const fieldName = field.split('.').pop().replace(/\d+/g, '')
          return `${fieldName}: ${messages.join(', ')}`
        })
        .join('\n')
    }

    return useToast().add({
      icon: 'i-heroicons-x-circle',
      title: options.title ?? t('forms.validation_error'),
      description,
      color: 'error',
      duration: autoClose,
      ...options
    })
  }

  function formValidationError(validationResponse, form, autoClose = 10000, options = {}) {
    if (!validationResponse || !validationResponse.errors) {
      return error(validationResponse?.message || t('forms.unknown_validation_error'), autoClose, options)
    }
    
    // Count total errors
    const errorCount = Object.keys(validationResponse.errors).length

    // Create VNode for error messages instead of HTML strings
    let description = ''
    if (Object.keys(validationResponse.errors).length > 0) {
      // Create list items as VNodes
      const listItems = Object.entries(validationResponse.errors)
        .flatMap(([_field, messages]) => {
          return messages.map(message => h('li', message))
        })
      
      // Create the description as a VNode with an unordered list.
      //
      // Every field already renders its own `role="alert"` message next to the
      // input, so without this attribute a screen reader hears each error
      // twice: once politely, in place, and then again when this toast
      // interrupts assertively with the whole list. Reka's announce walker
      // skips any subtree carrying `data-reka-toast-announce-exclude`, which
      // leaves the spoken announcement as just the summary title while the
      // visible list is untouched for sighted users.
      //
      // The pinned Reka patch joins announcement fragments as plain text.
      // Keep the detailed list excluded so errors are not announced twice.
      description = h('ul', {
        class: 'list-disc ps-4',
        'data-reka-toast-announce-exclude': '',
      }, listItems)
    }

    // Add count of errors to the title
    const title = options.title || (errorCount > 1 
      ? t('forms.validation_error_with_count', { count: errorCount })
      : t('forms.validation_error'))

    return useToast().add({
      icon: 'i-heroicons-x-circle',
      title,
      description,
      color: 'error',
      duration: autoClose,
      ...options
    })
  }

  return {
    success,
    error,
    warning,
    confirm,
    remove,
    validationError,
    formValidationError
  }
}
