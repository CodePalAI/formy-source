import { beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { usePendingAiNotifications } from '~/composables/forms/usePendingAiNotifications'

describe('usePendingAiNotifications', () => {
  beforeEach(() => {
    usePendingAiNotifications().clear()
  })

  it('holds notification copy across separate call sites', () => {
    const notifications = {
      notify_owner: { subject: 'פנייה חדשה', body: 'התקבלה פנייה חדשה.' },
    }

    usePendingAiNotifications().set(notifications)

    const consumer = usePendingAiNotifications()
    expect(consumer.hasPending.value).toBe(true)
    expect(consumer.consume()).toEqual(notifications)
  })

  it('yields the payload exactly once so a later save cannot duplicate it', () => {
    const { set, consume, hasPending } = usePendingAiNotifications()
    set({ notify_owner: { subject: 'נושא', body: 'תוכן' } })

    expect(consume()).not.toBeNull()
    expect(consume()).toBeNull()
    expect(hasPending.value).toBe(false)
  })

  it('treats a missing or non-object payload as nothing to provision', () => {
    const { set, consume } = usePendingAiNotifications()

    set(undefined)
    expect(consume()).toBeNull()

    set('notify me')
    expect(consume()).toBeNull()
  })

  it('drops an abandoned generation when the next form enters the editor', () => {
    // The create page swaps to the editor in place and the payload lives in
    // module scope, so a generation the user never saved is still waiting when
    // they come back and start a blank form. `enterEditor()` re-sets it on
    // every entry; this is that contract, from the consumer's side.
    const { set, consume, hasPending } = usePendingAiNotifications()

    set({ owner_notification: { subject: 'טופס נטוש', email_content: 'תוכן' } })
    expect(hasPending.value).toBe(true)

    // Entering the editor for a form that did not come from the generator.
    set(null)

    expect(hasPending.value).toBe(false)
    expect(consume()).toBeNull()
  })

  it('is only ever set from inside enterEditor', () => {
    // The leak this prevents is invisible at runtime: an extra `set()` on some
    // other path, or a new editor entry that skips `enterEditor()`, silently
    // attaches one form's notification emails to a different form. Keep the
    // single choke point that makes every entry overwrite the last.
    const page = readFileSync(
      resolve(__dirname, '../../pages/forms/create/index.vue'),
      'utf8',
    )

    const setCalls = page.match(/pendingAiNotifications\.set\(/g) ?? []
    expect(setCalls).toHaveLength(1)

    const enterEditorBody = page.slice(
      page.indexOf('function enterEditor('),
      page.indexOf('function buildManualStart('),
    )
    expect(enterEditorBody).toContain('pendingAiNotifications.set(aiNotifications)')
  })

  it('keeps generated auto-number next outside the editor form payload', () => {
    const page = readFileSync(
      resolve(__dirname, '../../pages/forms/create/index.vue'),
      'utf8',
    )

    const enterEditorBody = page.slice(
      page.indexOf('function enterEditor('),
      page.indexOf('function buildManualStart('),
    )

    expect(enterEditorBody).toContain('const autoIncrementNext = formData?.auto_increment_next')
    expect(enterEditorBody).toContain('delete editorFormData.auto_increment_next')
    expect(enterEditorBody).toContain('workingFormStore.setPendingAutoNumberNext(autoIncrementNext)')
    expect(enterEditorBody).toContain('workingFormStore.set(useForm(editorFormData))')
  })

  it('does not consume the payload until there is a form to attach it to', () => {
    // consume() clears the payload for good, and the editor only calls this on
    // the create path - every later save goes through update. Consuming before
    // checking for an id therefore discarded the copy permanently if a create
    // came back without a form, with no way to retry.
    const editor = readFileSync(
      resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
      'utf8',
    )

    const body = editor.slice(
      editor.indexOf('const provisionAiNotifications ='),
      editor.indexOf('const runSilentSaveOrCreate ='),
    )

    expect(body).not.toBe('')
    expect(body.indexOf('newForm?.id')).toBeLessThan(body.indexOf('pendingAiNotifications.consume()'))
  })
})
