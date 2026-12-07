import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { defineComponent, ref } from 'vue'
import GoogleDriveIntegration from '../../components/open/integrations/GoogleDriveIntegration.vue'

// Folder routing is plan-gated, so setup now reads the current workspace. The
// entitlement under test travels on the form itself, and a real workspace query
// would need the whole app context for a warning that never consults it.
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref(null) }),
}))

/**
 * The integration is invisible until a submission carries a file. A form that
 * cannot collect one therefore produces silence — setup completes, responses
 * arrive, and the only account of what happened is a status line on the card
 * afterwards. A customer configured the whole thing, submitted a test, and
 * wrote in asking why nothing had appeared in her Drive.
 */
const stubs = {
  IntegrationWrapper: { template: '<div><slot /></div>' },
  GoogleAccountPicker: { template: '<div />' },
  TextInput: { template: '<div />' },
  MentionInput: { template: '<div />' },
  InputHelp: { template: '<div><slot /></div>' },
  ProTag: { template: '<span />' },
  UAlert: defineComponent({
    props: ['title', 'description'],
    template: '<div data-test="alert"><p>{{ title }}</p><p>{{ description }}</p></div>',
  }),
}

function mountDrive(properties: any[]) {
  return mount(GoogleDriveIntegration, {
    props: {
      integration: { id: 'google_drive' },
      form: { id: 1, title: 'טופס', properties, workspace: { features: {} } },
      integrationData: { oauth_id: null, data: {} },
    },
    global: {
      stubs,
      mocks: {
        // Interpolation values and the plural count are appended rather than
        // resolved, so a test can assert *what* the sentence was given without
        // depending on the wording it ends up in.
        $t: (key: string, named?: Record<string, unknown>, plural?: number) =>
          named === undefined ? key : `${key} ${JSON.stringify(named)} n=${plural}`,
      },
    },
  })
}

const alertText = (wrapper: ReturnType<typeof mountDrive>) =>
  wrapper.findAll('[data-test="alert"]').map(a => a.text()).join(' ')

describe('Google Drive integration file-field warning', () => {
  it('warns when the form cannot collect a file at all', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'text', name: 'שם' }])

    expect(alertText(wrapper)).toContain('needs_file_field_title')
  })

  it('says nothing when the form has a file upload field', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'files', name: 'חשבונית' }])

    expect(alertText(wrapper)).not.toContain('needs_file_field_title')
  })

  it('counts a signature as a file, because the handler does', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'signature', name: 'חתימה' }])

    expect(alertText(wrapper)).not.toContain('needs_file_field_title')
  })

  it('counts a url field that accepts uploads, because every other part of the product does', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'url', file_upload: true, name: 'קובץ' }])

    expect(alertText(wrapper)).not.toContain('needs_file_field_title')
  })

  it('does not count a plain url field', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'url', name: 'אתר' }])

    expect(alertText(wrapper)).toContain('needs_file_field_title')
  })
})

/**
 * The same silence, one step further in: the form *can* take a file but never
 * insists on one, so the quickest way to test the setup — submit something,
 * fast — is precisely the response that carries nothing to file. The run is
 * skipped, which is correct and reads as broken.
 */
describe('Google Drive integration optional file-field note', () => {
  it('notes that a folder needs a file when every file field is optional', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'files', name: 'חשבונית' }])

    expect(alertText(wrapper)).toContain('optional_file_field_title')
  })

  it('says nothing once a file field is required', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'files', name: 'חשבונית', required: true }])

    expect(alertText(wrapper)).not.toContain('optional_file_field_title')
  })

  it('is satisfied by any one required file field among several', () => {
    const wrapper = mountDrive([
      { id: 'a', type: 'files', name: 'אופציונלי' },
      { id: 'b', type: 'signature', name: 'חתימה', required: true },
    ])

    expect(alertText(wrapper)).not.toContain('optional_file_field_title')
  })

  it('never stacks with the no-file-field warning, which is the louder problem', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'text', name: 'שם' }])
    const text = alertText(wrapper)

    expect(text).toContain('needs_file_field_title')
    expect(text).not.toContain('optional_file_field_title')
  })

  /**
   * "The file upload field" is a description, and it was wrong twice over: a
   * signature or an upload-bearing url field carries files too, so the author
   * was sent looking for a control that need not exist — and "the" is wrong the
   * moment there are two.
   */
  it('names the field rather than describing a control that may not exist', () => {
    const wrapper = mountDrive([{ id: 'a', type: 'signature', name: 'חתימת המנהל' }])

    expect(alertText(wrapper)).toContain('חתימת המנהל')
  })

  it('names every field that collects files, and counts them for the plural', () => {
    const wrapper = mountDrive([
      { id: 'a', type: 'files', name: 'חשבונית' },
      { id: 'b', type: 'url', file_upload: true, name: 'קישור' },
    ])
    const text = alertText(wrapper)

    expect(text).toContain('חשבונית')
    expect(text).toContain('קישור')
    expect(text).toContain('n=2')
  })
})

/**
 * The path field lists the columns an author picked and shows nothing of the
 * shape they make, so "a folder per day" and "a folder per month" are written
 * identically. The preview is the only thing in the screen that answers it.
 */
describe('Google Drive folder path preview', () => {
  const mention = (id: string, name: string, extra = '') =>
    `<span mention="true" mention-field-id="${id}" mention-field-name="${name}" mention-fallback=""${extra} contenteditable="false">${name}</span>`

  const properties = [
    { id: 'f', type: 'files', name: 'חשבונית', required: true },
    { id: 'd', type: 'date', name: 'תאריך' },
    { id: 'p', type: 'select', name: 'תשלום', select: { options: [{ name: 'אשראי' }] } },
  ]

  function mountRouting(folderPath: string, rootName = 'קבצים') {
    return mount(GoogleDriveIntegration, {
      props: {
        integration: { id: 'google_drive' },
        // `workspaceHasPlanFeature` is handed the *form*, which carries the
        // resolved feature map at its top level (see `FormResource`).
        form: {
          id: 1,
          title: 'טופס',
          properties,
          features: { drive_folder_routing: true, file_upload: true },
        },
        integrationData: {
          oauth_id: 7,
          data: { root_folder_name: rootName, folder_path: folderPath },
        },
      },
      global: {
        stubs,
        mocks: {
          $t: (key: string, named?: Record<string, unknown>, plural?: number) =>
            named === undefined ? key : `${key} ${JSON.stringify(named)} n=${plural}`,
        },
      },
    })
  }

  it('shows the tree the path describes, rooted in the folder it will make', () => {
    const path = [
      mention('d', 'תאריך', ' mention-date-part="year"'),
      mention('p', 'תשלום'),
    ].join('/')

    const text = mountRouting(path).text()

    expect(text).toContain('קבצים')
    expect(text).toContain(String(new Date().getFullYear()))
    expect(text).toContain('אשראי')
  })

  it('shows nothing at all when no path has been built', () => {
    expect(mountRouting('').text()).not.toContain('folder_preview')
  })
})
