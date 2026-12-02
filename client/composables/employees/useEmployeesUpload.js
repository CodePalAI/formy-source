import { ref } from 'vue'
import { employeesApi } from '~/api/employees'
import { readableServerMessage } from '~/lib/server-message'
import { prepareFile, toFormData } from '~/lib/employees/file-prep'
import { useEmployeesGate } from '~/composables/employees/useEmployeesGate'

const PREP_ERRORS = ['unsupported', 'too_large', 'encrypted', 'unreadable', 'aborted']

/**
 * HR uploads into a hire's file, on the hire's behalf (into one item) or as
 * one combined scan for Formy to split and file (`intent: 'bundle'`). The
 * file is read in the browser first, exactly as the portal does, so the
 * server receives page images and their text with it.
 *
 * `progress` is `{phase: 'preparing'|'uploading', done, total}` while busy.
 */
export function useEmployeesUpload() {
  const { t, locale } = useI18n()
  const { workspaceId } = useEmployeesGate()
  const busy = ref(false)
  const progress = ref(null)
  const error = ref('')

  function message(failure) {
    if (failure?.code === 'too_many_pages') return t('employees.file.upload_errors.too_many_pages', { max: failure.max })
    if (PREP_ERRORS.includes(failure?.code)) return t(`employees.file.upload_errors.${failure.code}`)
    return readableServerMessage(failure, { locale: locale.value }) ?? t('employees.file.upload_errors.failed')
  }

  function upload(caseId, file, extra = {}, { maxPages = 30 } = {}) {
    busy.value = true
    error.value = ''
    progress.value = { phase: 'preparing', done: 0, total: 0 }
    return prepareFile(file, {
      maxPages,
      onProgress: ({ done, total }) => {
        progress.value = { phase: 'preparing', done, total }
      },
    })
      .then((prep) => {
        if (prep.tooManyPages) {
          const failure = new Error('too_many_pages')
          failure.code = 'too_many_pages'
          failure.max = maxPages
          throw failure
        }
        progress.value = { phase: 'uploading', done: 0, total: 0 }
        return employeesApi.files.upload(workspaceId.value, caseId, toFormData(prep, extra))
      })
      .catch((failure) => {
        error.value = message(failure)
        throw failure
      })
      .finally(() => {
        busy.value = false
        progress.value = null
      })
  }

  return { upload, busy, progress, error }
}
