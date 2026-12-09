import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')

/**
 * A public form that fails to load is not the same thing as a public form that
 * does not exist, and the page used to treat them identically: any error at all
 * produced a 404 response, the "this form is gone" page, and — worse — a
 * subdomain redirect that moved the visitor off the URL they were sent.
 *
 * The consequences land outside the app. Someone opens a WhatsApp link on the
 * train, the API blips, and they are told the form was deleted; they close it
 * and tell the sender the link is broken. A crawler that hits the same blip is
 * told to drop a live form from the index.
 */
describe('a public form that could not be loaded', () => {
  const page = read('pages/forms/[slug]/index.vue')
  const composable = read('composables/query/forms/useForms.js')
  const detailQuery = read('composables/query/forms/useFormDetail.js')

  it('no longer answers every failure with a 404', () => {
    // The 404 branch must now be reached only by deciding it is a 404 first.
    expect(page).toMatch(/if \(responseStatus === 404\) \{\n(?:\s*console\.error\(.*\n)?\s*await performRedirect/)
    expect(page).toContain('getPublicFormResponseStatus(formError.value)')
  })

  it('answers a draft link with a 404 but never redirects it away', () => {
    // A draft is checked before the generic 404 branch, so the subdomain
    // redirect only ever sees a form that is genuinely not there.
    expect(page).toMatch(/if \(retainedFormNotPublished\.value\) \{(?:(?!performRedirect)[\s\S])*?setResponseStatus\(event, 404[\s\S]*?\} else if \(responseStatus === 404\)/)
    expect(page).toMatch(/isPublicFormNotFoundError\(error\) && !getPublicFormNotPublished\(error\)\) \{\n\s*await performRedirect/)
  })

  it('answers a transient failure with 503 so a crawler comes back', () => {
    expect(page).toContain("setResponseStatus(event, 503")
  })

  it('tells the crawler when to come back', () => {
    expect(page).toContain("useResponseHeader('retry-after').value = String(")
    expect(page).toContain('PUBLIC_FORM_RETRY_AFTER_SECONDS')
  })

  it('never lets an error response get cached', () => {
    expect(page).toContain("useResponseHeader('cache-control').value = 'no-store'")
  })

  it('only redirects to a subdomain for a form that is genuinely not there', () => {
    expect(page).toMatch(/isPublicFormNotFoundError\(error\)[\s\S]{0,80}performRedirect/)
    expect(page).not.toContain('!loading && (error || !form.value)')
  })

  it('retries instead of giving up on the first failure', () => {
    expect(page).not.toContain('retry: false, // Don\'t auto-retry for 404s')
    expect(page).toContain('retry: shouldRetryPublicFormRequest')
    expect(page).toContain('retryDelay: publicFormRetryDelay')
  })

  it('does not let the fetch layer retry underneath the query layer as well', () => {
    expect(page).toContain('requestOptions: { retry: false }')
  })

  it('shows the retryable state rather than the gone-forever page', () => {
    // `v-else-if` once a payment return view comes first: a payer who has
    // paid is owed the receipt even when the form failed to load.
    expect(page).toMatch(/<FormUnavailable[\s\S]{0,200}v-(?:else-)?if="formUnavailable"/)
    expect(page).toMatch(/v-else-if="formNotFound \|\| \(!formLoading && !form\)"[\s\S]{0,80}NotFoundForm/)
  })

  it('tells a visitor who meets planned maintenance so, and asks again on its own', () => {
    // The load balancer's 503 `maintenance` while a re-seal drains the API
    // (lib/api-maintenance.js): worded in the visitor's language, retried on a
    // timer that stops with the page, and never the "check your connection" hint.
    expect(page).toContain('plannedMaintenance(formError.value)')
    expect(page).toContain('v-bind="maintenanceWording"')
    expect(page).toContain("title: t('forms.maintenance.title')")
    expect(page).toContain(':show-persistent-help="!formMaintenance && manualRetryCount >= 2"')
    expect(page).toContain('createMaintenanceRetry({')
    expect(page).toContain('onBeforeUnmount(() => maintenanceRetry.stop())')
  })

  it('remembers across hydration what went wrong, so the state does not flicker', () => {
    expect(page).toContain('retainedFormErrorStatus')
    expect(page).toContain('useState(`public-form-error-status:${slug}`')
  })

  it('clears the failure once the form finally arrives', () => {
    expect(page).toMatch(/if \(newForm\) \{\n\s*retainedFormErrorStatus\.value = null/)
  })

  it('titles the tab honestly instead of with marketing copy', () => {
    expect(page).toContain("return 'הטופס לא נטען'")
    expect(page).toContain("return 'הטופס לא נמצא'")
  })

  it('stops leaking query options into the HTTP request', () => {
    // `retry` is a TanStack option and an ofetch option at the same time, so
    // spreading one into the other silently changed how the request behaved.
    expect(detailQuery).not.toMatch(/formsApi\.publicGet\(resolvedSlug\.value, queryOptions\)/)
    expect(detailQuery).toContain('formsApi.publicGet(resolvedSlug.value, requestOptions)')
    expect(detailQuery).toContain('formsApi.get(resolvedSlug.value, requestOptions)')
    expect(composable).toContain('formsApi.publicGetById(toValue(id), requestOptions)')
    expect(composable).toContain('formsApi.getById(toValue(id), requestOptions)')
  })

  it('keeps the Nuxt instance available to the fetch that runs inside the query', () => {
    for (const source of [composable, detailQuery]) {
      expect(source).toContain('const nuxtApp = useNuxtApp()')
      expect(source).toMatch(/queryFn: \(\) => nuxtApp\.runWithContext/)
    }
  })
})
