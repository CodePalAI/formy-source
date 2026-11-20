import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildCreateFormData,
  CREATE_START_METHODS,
  reconcileCreatedFormData,
  reconcileSavedFormData,
  resolveCreateWorkspaceId,
  resolveCreateStartMethod,
  waitForWorkspaceHydration,
} from '~/lib/forms/createFlow.js'

const createWorkspaceWatchHarness = () => {
  let onWorkspaceReady = null
  const stop = vi.fn(() => {
    onWorkspaceReady = null
  })

  return {
    watchWorkspaceId: (listener) => {
      onWorkspaceReady = listener
      return stop
    },
    emitWorkspaceId: (workspaceId) => {
      if (typeof onWorkspaceReady === 'function') {
        onWorkspaceReady(workspaceId)
      }
    },
    stop,
  }
}

describe('createFlow helpers', () => {
  describe('resolveCreateStartMethod', () => {
    it('resolves direct-entry intent before showing the chooser', () => {
      expect(resolveCreateStartMethod({ template: 'contact' })).toBe(CREATE_START_METHODS.TEMPLATE)
      expect(resolveCreateStartMethod({ from: 'hero' })).toBe(CREATE_START_METHODS.HERO)
      expect(resolveCreateStartMethod({ base: 'blank' })).toBe(CREATE_START_METHODS.BLANK)
      expect(resolveCreateStartMethod({ base: 'ai' }, { aiAvailable: true })).toBe(CREATE_START_METHODS.AI)
      expect(resolveCreateStartMethod({ import: 'tally' })).toBe(CREATE_START_METHODS.IMPORT)
    })

    it('falls back to the chooser for unavailable or unsupported methods', () => {
      expect(resolveCreateStartMethod({ base: 'ai' }, { aiAvailable: false })).toBe(CREATE_START_METHODS.CHOOSE)
      expect(resolveCreateStartMethod({ import: 'unknown' })).toBe(CREATE_START_METHODS.CHOOSE)
      expect(resolveCreateStartMethod({ import: 'typeform' }, { isAuthenticated: false })).toBe(CREATE_START_METHODS.CHOOSE)
    })
  })

  describe('buildCreateFormData', () => {
    const baseFormData = {
      presentation_style: 'classic',
      size: 'md',
      settings: {},
      properties: [],
    }

    it('applies focused defaults and Hebrew product invariants after the final structure is merged', () => {
      const result = buildCreateFormData({
        baseFormData: { ...baseFormData, language: 'he', layout_rtl: true },
        structure: { properties: [{ id: 'name', type: 'text', name: 'Name' }] },
        presentationStyle: 'focused',
        seedImage: false,
      })

      expect(result.presentation_style).toBe('focused')
      expect(result.size).toBe('lg')
      expect(result.settings.navigation_arrows).toBe(true)
      expect(result.settings.auto_next).toBeUndefined()
      expect(result.properties).toHaveLength(1)
      expect(result.language).toBe('he')
      expect(result.layout_rtl).toBe(true)
    })

    it('keeps generated Hebrew structures in Hebrew and RTL', () => {
      const result = buildCreateFormData({
        baseFormData: { ...baseFormData, language: 'en', layout_rtl: false },
        structure: {
          title: 'טופס יצירת קשר',
          properties: [{ id: 'name', type: 'text', name: 'שם מלא', help: 'נא להזין שם מלא.' }],
        },
        seedImage: false,
      })

      expect(result.language).toBe('he')
      expect(result.layout_rtl).toBe(true)
    })

    it('seeds auto-next for focused starts only when the feature is enabled', () => {
      const result = buildCreateFormData({
        baseFormData,
        presentationStyle: 'focused',
        seedImage: false,
        autoNextEnabled: true,
      })

      expect(result.settings.auto_next).toBe(true)
    })

    it('drops AI notification copy so it is never sent as a form attribute', () => {
      const result = buildCreateFormData({
        baseFormData,
        structure: {
          title: 'טופס יצירת קשר',
          properties: [{ id: 'email', type: 'email', name: 'אימייל' }],
          notifications: {
            notify_owner: { subject: 'פנייה חדשה', body: 'התקבלה פנייה חדשה.' },
          },
        },
        seedImage: false,
      })

      expect(result.notifications).toBeUndefined()
      expect(result.properties).toHaveLength(1)
    })

    it('drops the report of unread pages, which the editor shows and the form never carries', () => {
      const result = buildCreateFormData({
        baseFormData,
        structure: {
          title: 'בקשת ויזה',
          properties: [{ id: 'name', type: 'text', name: 'שם מלא' }],
          import_report: {
            pages_total: 40,
            pages_read: 38,
            missing: [{ attachment: 'visa.pdf', from: 39, to: 40, of: 40, reason: 'failed' }],
            lines: ['עמודים 39-40 של visa.pdf לא נקראו.'],
          },
        },
        seedImage: false,
      })

      expect(result.import_report).toBeUndefined()
      expect(result.properties).toHaveLength(1)
    })

    it('keeps focused invariants on an empty blank form', () => {      const result = buildCreateFormData({
        baseFormData,
        presentationStyle: 'focused',
        seedImage: false,
      })

      expect(result.presentation_style).toBe('focused')
      expect(result.size).toBe('lg')
      expect(result.settings.navigation_arrows).toBe(true)
      expect(result.properties).toEqual([])
    })

    it('preserves a template authored presentation style', () => {
      const result = buildCreateFormData({
        baseFormData,
        structure: {
          presentation_style: 'classic',
          size: 'md',
          properties: [{ id: 'email', type: 'email', name: 'Email' }],
        },
        presentationStyle: 'focused',
        preserveStructureStyle: true,
        seedImage: false,
      })

      expect(result.presentation_style).toBe('classic')
      expect(result.size).toBe('md')
      expect(result.properties).toHaveLength(1)
    })
  })

  describe('resolveCreateWorkspaceId', () => {
    it('prefers the workspace already attached to the form payload', () => {
      expect(resolveCreateWorkspaceId('form-ws', 'live-ws')).toBe('form-ws')
    })

    it('falls back to current workspace when form payload has none', () => {
      expect(resolveCreateWorkspaceId(null, 'live-ws')).toBe('live-ws')
    })

    it('returns null when neither source has a workspace id', () => {
      expect(resolveCreateWorkspaceId(undefined, undefined)).toBeNull()
    })
  })

  describe('reconcileCreatedFormData', () => {
    it('keeps concurrent edits and deletions while server identity wins', () => {
      const result = reconcileCreatedFormData({
        submittedData: {
          slug: 'source-template',
          title: 'Submitted',
          pdf_settings: { enabled: true },
          properties: [],
        },
        serverForm: {
          id: 98,
          slug: 'ewzwys',
          share_url: '/forms/ewzwys',
          title: 'Submitted',
          pdf_settings: { enabled: true },
          properties: [],
        },
        currentData: {
          slug: 'source-template',
          title: 'Edited while saving',
          properties: [],
        },
      })

      expect(result.persistedFormData.slug).toBe('ewzwys')
      expect(result.nextFormData).toMatchObject({
        id: 98,
        slug: 'ewzwys',
        share_url: '/forms/ewzwys',
        title: 'Edited while saving',
      })
      expect(result.nextFormData.pdf_settings).toBeUndefined()
      expect(result.hasConcurrentEdits).toBe(true)
    })

    it('does not mark an unchanged response as concurrent', () => {
      const submittedData = { title: 'Submitted', properties: [] }
      const result = reconcileCreatedFormData({
        submittedData,
        serverForm: { id: 98, slug: 'ewzwys', ...submittedData },
        currentData: submittedData,
      })

      expect(result.nextFormData).toEqual({ id: 98, slug: 'ewzwys', ...submittedData })
      expect(result.hasConcurrentEdits).toBe(false)
    })

    it('promotes server identity even if the draft slug changes while creating', () => {
      const submittedData = { slug: 'contact', title: 'Submitted', properties: [] }
      const serverForm = { ...submittedData, id: 98, slug: 'server-slug' }
      const result = reconcileCreatedFormData({
        submittedData,
        serverForm,
        currentData: { ...submittedData, id: 123, slug: 'contact-sales' },
      })

      expect(result.nextFormData).toEqual(serverForm)
      expect(result.persistedFormData).toEqual(serverForm)
      expect(result.hasConcurrentEdits).toBe(false)
    })
  })

  describe('reconcileSavedFormData', () => {
    const properties = [{ id: 'name', type: 'text', name: 'Name', secret_input: true }]
    const submittedData = { id: 98, title: 'Submitted', properties }
    const serverForm = {
      id: 98,
      title: 'Submitted',
      properties: [{ id: 'name', type: 'text', name: 'Name', secret_input: false }],
    }

    it('uses retained server fields for both the editor and the persisted baseline', () => {
      const result = reconcileSavedFormData({ submittedData, serverForm, currentData: submittedData })

      expect(result.persistedFormData).toEqual(serverForm)
      expect(result.nextFormData).toEqual(serverForm)
      expect(result.updates).toEqual({ properties: serverForm.properties })
      expect(result.hasConcurrentEdits).toBe(false)
    })

    it('preserves an in-flight title edit while reconciling stripped field settings', () => {
      const result = reconcileSavedFormData({
        submittedData,
        serverForm,
        currentData: { ...submittedData, title: 'Newer local title' },
      })

      expect(result.nextFormData.title).toBe('Newer local title')
      expect(result.nextFormData.properties).toEqual(serverForm.properties)
      expect(result.persistedFormData.title).toBe('Submitted')
      expect(result.updates).toEqual({ properties: serverForm.properties })
      expect(result.hasConcurrentEdits).toBe(true)
    })

    it('keeps a newer custom slug while retaining canonical server fields', () => {
      const result = reconcileSavedFormData({
        submittedData: { ...submittedData, slug: 'contact' },
        serverForm: { ...serverForm, slug: 'contact', updated_at: 'server-time' },
        currentData: { ...submittedData, slug: 'contact-sales' },
      })

      expect(result.nextFormData).toMatchObject({
        slug: 'contact-sales',
        properties: serverForm.properties,
        updated_at: 'server-time',
      })
      expect(result.persistedFormData.slug).toBe('contact')
      expect(result.updates).toEqual({ properties: serverForm.properties, updated_at: 'server-time' })
      expect(result.hasConcurrentEdits).toBe(true)
    })

    it('still accepts a canonical slug when no newer slug edit exists', () => {
      const result = reconcileSavedFormData({
        submittedData: { ...submittedData, slug: 'Contact' },
        serverForm: { ...serverForm, slug: 'contact' },
        currentData: { ...submittedData, slug: 'Contact' },
      })

      expect(result.nextFormData.slug).toBe('contact')
      expect(result.hasConcurrentEdits).toBe(false)
    })

    it('keeps actual identity server-owned for existing forms', () => {
      const result = reconcileSavedFormData({
        submittedData,
        serverForm: { ...serverForm, workspace_id: 5, share_url: '/forms/contact' },
        currentData: { ...submittedData, id: 123, workspace_id: 9, share_url: '/forms/other' },
      })

      expect(result.nextFormData).toMatchObject({ id: 98, workspace_id: 5, share_url: '/forms/contact' })
      expect(result.hasConcurrentEdits).toBe(false)
    })

    it('does not replace newer field edits with an earlier response', () => {
      const currentProperties = [{ ...properties[0], name: 'Newer field name' }]
      const result = reconcileSavedFormData({
        submittedData,
        serverForm,
        currentData: { ...submittedData, properties: currentProperties },
      })

      expect(result.nextFormData.properties).toBe(currentProperties)
      expect(result.persistedFormData.properties).toEqual(serverForm.properties)
      expect(result.updates).toEqual({})
      expect(result.hasConcurrentEdits).toBe(true)
    })

    it('does not mistake object key order for an edit or replace unchanged field references', () => {
      const currentData = {
        properties: [{ secret_input: true, name: 'Name', type: 'text', id: 'name' }],
        title: 'Submitted',
        id: 98,
      }
      const normalized = reconcileSavedFormData({ submittedData, serverForm, currentData })
      expect(normalized.hasConcurrentEdits).toBe(false)
      expect(normalized.updates).toEqual({ properties: serverForm.properties })

      const unchanged = reconcileSavedFormData({ submittedData, serverForm: submittedData, currentData })
      expect(unchanged.updates).toEqual({})
    })
  })

  describe('waitForWorkspaceHydration', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('triggers save immediately when workspace id is already hydrated', () => {
      const onWorkspaceReady = vi.fn()
      const onTimeout = vi.fn()
      const watchWorkspaceId = vi.fn(() => vi.fn())

      waitForWorkspaceHydration({
        getWorkspaceId: () => 'ws-ready',
        watchWorkspaceId,
        onWorkspaceReady,
        onTimeout,
      })

      expect(onWorkspaceReady).toHaveBeenCalledTimes(1)
      expect(onWorkspaceReady).toHaveBeenCalledWith('ws-ready')
      expect(watchWorkspaceId).not.toHaveBeenCalled()

      vi.advanceTimersByTime(5000)
      expect(onTimeout).not.toHaveBeenCalled()
    })

    it('triggers a single save when workspace hydrates later', () => {
      let workspaceId = null
      const harness = createWorkspaceWatchHarness()
      const onWorkspaceReady = vi.fn()
      const onTimeout = vi.fn()

      waitForWorkspaceHydration({
        getWorkspaceId: () => workspaceId,
        watchWorkspaceId: harness.watchWorkspaceId,
        onWorkspaceReady,
        onTimeout,
        timeoutMs: 5000,
      })

      harness.emitWorkspaceId(null)
      expect(onWorkspaceReady).not.toHaveBeenCalled()

      workspaceId = 'ws-late'
      harness.emitWorkspaceId(workspaceId)
      expect(onWorkspaceReady).toHaveBeenCalledTimes(1)
      expect(onWorkspaceReady).toHaveBeenCalledWith('ws-late')

      // Ensure watch cleanup happened and duplicate emissions are ignored.
      harness.emitWorkspaceId('ws-duplicate')
      expect(onWorkspaceReady).toHaveBeenCalledTimes(1)
      expect(harness.stop).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(5000)
      expect(onTimeout).not.toHaveBeenCalled()
    })

    it('fires timeout feedback but keeps waiting for eventual hydration', () => {
      let workspaceId = null
      const harness = createWorkspaceWatchHarness()
      const onWorkspaceReady = vi.fn()
      const onTimeout = vi.fn()

      waitForWorkspaceHydration({
        getWorkspaceId: () => workspaceId,
        watchWorkspaceId: harness.watchWorkspaceId,
        onWorkspaceReady,
        onTimeout,
        timeoutMs: 5000,
      })

      vi.advanceTimersByTime(5000)
      expect(onTimeout).toHaveBeenCalledTimes(1)
      expect(onWorkspaceReady).not.toHaveBeenCalled()

      workspaceId = 'ws-eventual'
      harness.emitWorkspaceId(workspaceId)

      expect(onWorkspaceReady).toHaveBeenCalledTimes(1)
      expect(onWorkspaceReady).toHaveBeenCalledWith('ws-eventual')
      expect(harness.stop).toHaveBeenCalledTimes(1)
      expect(onTimeout).toHaveBeenCalledTimes(1)
    })

    it('cleanup stops both watcher and timeout', () => {
      const harness = createWorkspaceWatchHarness()
      const onWorkspaceReady = vi.fn()
      const onTimeout = vi.fn()

      const cleanup = waitForWorkspaceHydration({
        getWorkspaceId: () => null,
        watchWorkspaceId: harness.watchWorkspaceId,
        onWorkspaceReady,
        onTimeout,
        timeoutMs: 5000,
      })

      cleanup()
      harness.emitWorkspaceId('ws-after-cleanup')
      vi.advanceTimersByTime(5000)

      expect(harness.stop).toHaveBeenCalledTimes(1)
      expect(onWorkspaceReady).not.toHaveBeenCalled()
      expect(onTimeout).not.toHaveBeenCalled()
    })
  })
})