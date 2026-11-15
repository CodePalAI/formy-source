// @vitest-environment nuxt
//
// The wiring of the import wizard.
//
// Import is the one action on this page that can quietly mangle an entire
// address book, and most of its risk sits between the parser and the request:
// the file is read correctly, the columns are matched correctly, and then the
// wrong thing is sent because a mapping index went stale or the header row was
// counted as a contact. `lib/contacts/csv` is unit-tested on its own; what this
// spec covers is everything the component does around it.
//
// Driven through the component instance rather than the DOM on purpose:
// `nuxt.config.ts` drops `@nuxt/ui` under VITEST, so its components never
// resolve here and there are no real controls to click. The state transitions
// and the outgoing payload are the part worth protecting anyway — a wrong
// `_line` or a swallowed header row fails silently, and surfaces as somebody's
// address book with three hundred names in the company column.

import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { unref } from 'vue'

const EMPTY_RESULT = { created: 0, updated: 0, skipped: 0, failed: [], warnings: [] }

// The component sends the file in chunks and merges the responses, so it drives
// `mutateAsync` and a promise chain rather than the callback form.
const mutateAsync = vi.fn(() => Promise.resolve({ ...EMPTY_RESULT }))

// Lets the chunk chain settle. `nextTick` alone only drains the render queue.
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: vi.fn(), success: vi.fn(), confirm: vi.fn() }),
}))

vi.mock('~/composables/query/useContacts', () => ({
  useContacts: () => ({
    importContacts: () => ({ mutateAsync, isPending: { value: false } }),
  }),
}))

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import ContactImportModal from '~/components/contacts/ContactImportModal.vue'

const CSV = [
  'Full Name,Email,Mobile,Company',
  'דנה כהן,dana@acme.co.il,0522345678,אקמה',
  'רון לוי,ron@acme.co.il,0523456789,אקמה',
].join('\n')

// `mountSuspended` exposes some setup bindings already unwrapped and others as
// the raw ref, so neither a plain read nor a `.value` read is safe on its own.
const read = (vm: any, key: string) => unref(vm[key])

const write = (vm: any, key: string, value: unknown) => {
  if (vm[key]?.__v_isRef) vm[key].value = value
  else vm[key] = value
}

async function openWizard(props: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(ContactImportModal, {
    props: { modelValue: true, groups: [], workspaceId: 1, ...props },
    // The i18n module is dropped under VITEST too, so the template global has
    // to be supplied. Keys are echoed, as in the other component specs.
    global: { mocks: { $t: (key: string) => key } },
  })

  return { wrapper, vm: wrapper.vm as any }
}

async function loadFile(wrapper: any, vm: any, text = CSV) {
  write(vm, 'rawText', text)
  vm.parseSource()
  await wrapper.vm.$nextTick()
}

// A file bigger than one request, with a distinct address per row so a lost or
// duplicated chunk is visible in the assertion rather than hidden by equality.
function bigFile(rows: number) {
  return [
    'Full Name,Email',
    ...Array.from({ length: rows }, (_, index) => `Person ${index},person${index}@acme.co.il`),
  ].join('\n')
}

beforeEach(() => {
  mutateAsync.mockReset()
  mutateAsync.mockImplementation(() => Promise.resolve({ ...EMPTY_RESULT }))
})

describe('ContactImportModal', () => {
  it('sets up on the first step', async () => {
    const { vm } = await openWizard()

    expect(read(vm, 'step')).toBe('source')
    expect(read(vm, 'rawText')).toBe('')
  })

  it('moves to the mapping step and matches the columns unaided', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)

    expect(read(vm, 'step')).toBe('map')
    expect(read(vm, 'hasHeader')).toBe(true)
    // "Full Name", "Email", "Mobile", "Company" — the common English export.
    expect(read(vm, 'mapping')).toMatchObject({ name: 0, email: 1, phone: 2, company: 3 })
  })

  it('excludes the header row from the contacts it will send', async () => {
    // Off by one here means importing the word "Email" as a person.
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)

    expect(read(vm, 'dataRows')).toHaveLength(2)
  })

  it('sends rows keyed by field, numbered by their line in the file', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)
    vm.runImport()
    await flush()

    expect(mutateAsync).toHaveBeenCalledTimes(1)

    const payload = mutateAsync.mock.calls[0][0]

    expect(payload.rows).toHaveLength(2)
    expect(payload.rows[0]).toMatchObject({
      _line: 2,
      name: 'דנה כהן',
      email: 'dana@acme.co.il',
      company: 'אקמה',
    })
    // Line 2 is where the first contact sits in the user's spreadsheet, since
    // line 1 is the header. An error report they cannot navigate by is barely
    // an error report.
    expect(payload.rows[1]._line).toBe(3)
    expect(payload.strategy).toBe('update')
    expect(payload.group_ids).toEqual([])
  })

  it('does not eat the first contact when the file has no header', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, 'דנה כהן,dana@acme.co.il\nרון לוי,ron@acme.co.il')

    expect(read(vm, 'hasHeader')).toBe(false)
    expect(read(vm, 'dataRows')).toHaveLength(2)

    vm.runImport()
    await flush()

    const payload = mutateAsync.mock.calls[0][0]

    expect(payload.rows).toHaveLength(2)
    expect(payload.rows[0]).toMatchObject({ _line: 1, email: 'dana@acme.co.il' })
  })

  it('guesses the address column when there is no header to read', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, 'דנה כהן,dana@acme.co.il')

    expect(read(vm, 'mapping')).toMatchObject({ email: 1, name: 0 })
    expect(read(vm, 'emailMapped')).toBe(true)
  })

  it('carries the chosen group through to the request', async () => {
    const { wrapper, vm } = await openWizard({ groups: [{ id: 7, name: 'ספקים' }] })

    await loadFile(wrapper, vm)

    write(vm, 'assignGroupId', 7)
    await wrapper.vm.$nextTick()

    vm.runImport()
    await flush()

    expect(mutateAsync.mock.calls[0][0].group_ids).toEqual([7])
  })

  it('carries the duplicate strategy through to the request', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)

    write(vm, 'strategy', 'skip')
    await wrapper.vm.$nextTick()

    vm.runImport()
    await flush()

    expect(mutateAsync.mock.calls[0][0].strategy).toBe('skip')
  })

  it('re-reads the mapping when the header toggle is flipped', async () => {
    // The toggle changes which row is data *and* which row the mapping was
    // derived from. Updating one without the other shifts every column.
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)
    expect(read(vm, 'dataRows')).toHaveLength(2)

    write(vm, 'hasHeader', false)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'dataRows')).toHaveLength(3)
    // Nothing in the header row parses as an address, so with no header there
    // is nothing to map and the run button stays barred.
    expect(read(vm, 'emailMapped')).toBe(false)
  })

  it('counts bad addresses across the whole file, not just the preview', async () => {
    // "3 rows have no valid address" is only useful if the 3 is the real
    // number — the preview only ever shows five.
    const rows = ['email', ...Array.from({ length: 8 }, (_, index) =>
      index % 2 ? `ok${index}@example.com` : `broken${index}`)]

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, rows.join('\n'))

    expect(read(vm, 'dataRows')).toHaveLength(8)
    expect(read(vm, 'invalidPreviewCount')).toBe(4)
  })

  it('previews only the columns that were actually mapped', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)

    expect(read(vm, 'previewFields')).toEqual(['name', 'email', 'phone', 'company'])
    expect(read(vm, 'previewRows')).toHaveLength(2)
  })

  it('reports an empty paste instead of stepping forward', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, '   \n  ')

    expect(read(vm, 'step')).toBe('source')
    expect(read(vm, 'parseError')).toBeTruthy()
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('shows what happened once the import returns', async () => {
    // The shape the API actually returns.
    mutateAsync.mockImplementation(() => Promise.resolve({
      created: 2,
      updated: 1,
      skipped: 0,
      failed: [{ line: 4, email: 'bad', reason: 'email_invalid' }],
      warnings: [{ line: 5, email: 'dana@acme.co.il', reason: 'phone_unusable' }],
    }))

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)
    vm.runImport()
    await flush()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'step')).toBe('done')
    expect(wrapper.emitted('imported')).toBeTruthy()

    // Both the fatal rows and the survivable ones are listed; a count with no
    // way to find out which rows is a dead end.
    const issues = read(vm, 'visibleIssues')

    expect(issues).toHaveLength(2)
    expect(issues[0].fatal).toBe(true)
    expect(issues[1].fatal).toBe(false)
  })

  it('starts clean when reopened', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)
    expect(read(vm, 'step')).toBe('map')

    await wrapper.setProps({ modelValue: false })
    await wrapper.setProps({ modelValue: true })

    expect(read(vm, 'step')).toBe('source')
    expect(read(vm, 'rawText')).toBe('')
  })

  it('keeps every row of a file larger than one request', async () => {
    // The regression this exists for: the row list was capped at the server's
    // per-request limit, so a 2,500-row spreadsheet imported 1,000 contacts
    // and dropped the rest with no error, no warning, and a success screen
    // quoting the truncated number back.
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, bigFile(2500))

    expect(read(vm, 'dataRows')).toHaveLength(2500)

    vm.runImport()
    await flush()

    expect(mutateAsync).toHaveBeenCalledTimes(3)

    const sent = mutateAsync.mock.calls.flatMap((call: any) => call[0].rows)

    expect(sent).toHaveLength(2500)
    // Line numbers stay tied to the user's spreadsheet across the split, or
    // the failure report points at the wrong rows.
    expect(sent[0]._line).toBe(2)
    expect(sent[2499]._line).toBe(2501)
    expect(new Set(sent.map((row: any) => row.email)).size).toBe(2500)
  })

  it('sends one request for an ordinary file', async () => {
    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)
    vm.runImport()
    await flush()

    expect(mutateAsync).toHaveBeenCalledTimes(1)
  })

  it('adds the counts up across requests', async () => {
    mutateAsync.mockImplementation(() => Promise.resolve({
      created: 1000,
      updated: 0,
      skipped: 0,
      failed: [{ line: 7, email: 'bad', reason: 'email_invalid' }],
      warnings: [],
    }))

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, bigFile(2000))

    vm.runImport()
    await flush()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'step')).toBe('done')
    // Not the last response's 1000 — the user needs the total they imported.
    expect(read(vm, 'result').created).toBe(2000)
    expect(read(vm, 'failedRows')).toHaveLength(2)
  })

  it('reports what landed when a later request fails', async () => {
    // The earlier chunks are already committed. Throwing the summary away
    // leaves the user unable to tell which rows to leave out of the retry.
    let call = 0

    mutateAsync.mockImplementation(() => {
      call += 1

      return call === 1
        ? Promise.resolve({ ...EMPTY_RESULT, created: 1000 })
        : Promise.reject(new Error('boom'))
    })

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm, bigFile(2000))

    vm.runImport()
    await flush()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'step')).toBe('done')
    expect(read(vm, 'result').created).toBe(1000)
  })

  it('stays on the mapping step when the very first request fails', async () => {
    mutateAsync.mockImplementation(() => Promise.reject(new Error('boom')))

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)

    vm.runImport()
    await flush()
    await wrapper.vm.$nextTick()

    // Nothing was written, so there is no summary to show and the user is
    // left where they can correct the mapping and try again.
    expect(read(vm, 'step')).toBe('map')
  })

  it('will not let the dialog be closed while rows are being written', async () => {
    // Half an address book imported and no report is the worst of both: the
    // user cannot tell which rows landed, so the safe retry is to re-run the
    // whole file and hope the duplicate strategy holds.
    mutateAsync.mockImplementation(() => new Promise(() => {}))

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)

    vm.runImport()
    await wrapper.vm.$nextTick()

    write(vm, 'isOpen', false)
    await wrapper.vm.$nextTick()

    expect(read(vm, 'isOpen')).toBe(true)
  })

  it('does not let an abandoned run report over the file the user picked next', async () => {
    // Nothing can call the requests back, and the component outlives the
    // dialog. Without a run token the old chain lands mid-way through the next
    // import and throws the user onto the previous file\'s summary.
    let release: (value: unknown) => void = () => {}

    mutateAsync.mockImplementation(
      () => new Promise((resolve) => { release = resolve })
    )

    const { wrapper, vm } = await openWizard()

    await loadFile(wrapper, vm)
    vm.runImport()
    await wrapper.vm.$nextTick()

    // The dialog goes away underneath it — the parent closing it on a route
    // change, which no in-component guard can refuse.
    await wrapper.setProps({ modelValue: false })
    await wrapper.vm.$nextTick()
    await wrapper.setProps({ modelValue: true })
    await wrapper.vm.$nextTick()

    await loadFile(wrapper, vm)
    expect(read(vm, 'step')).toBe('map')

    release({ ...EMPTY_RESULT, created: 2 })
    await flush()
    await wrapper.vm.$nextTick()

    expect(read(vm, 'step')).toBe('map')
    expect(read(vm, 'result')).toBe(null)
  })
})
