/**
 * Reading a Laravel 422 for a form: the first message of each field, and the
 * `errors_meta` the employees API adds (a duplicate ID points at the existing
 * case). Messages pass through `readableMessage`, so only ones fit to read
 * reach a person; the caller words the rest.
 */
import { readableMessage } from '~/lib/server-message'

export function errorStatus(error) {
  return error?.response?.status ?? error?.statusCode ?? error?.status ?? null
}

export function errorBody(error) {
  return error?.data ?? error?.response?._data ?? error?.response?.data ?? {}
}

/** `{field: message}` from a 422, keeping only readable messages. */
export function fieldErrors(error, { locale = 'he' } = {}) {
  if (errorStatus(error) !== 422) return {}
  const errors = errorBody(error)?.errors ?? {}
  return Object.fromEntries(
    Object.entries(errors)
      .map(([key, messages]) => [key, readableMessage(Array.isArray(messages) ? messages[0] : messages, { locale })])
      .filter(([, message]) => message),
  )
}

export function errorsMeta(error) {
  return errorBody(error)?.errors_meta ?? {}
}
