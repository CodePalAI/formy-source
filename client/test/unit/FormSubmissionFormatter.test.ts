import { describe, it, expect, beforeEach } from 'vitest'
import { 
  FormSubmissionFormatter, 
  getCachedFormatter, 
  clearFormatterCache 
} from '../../components/forms/components/FormSubmissionFormatter.js'
import { stripBidiControls } from '../../lib/bidi.js'

/**
 * Test suite for FormSubmissionFormatter
 * Tests formatting, caching, and configuration reset behavior
 */
describe('FormSubmissionFormatter', () => {
  const createMockForm = (properties: any[] = []) => ({
    slug: 'test-form',
    properties
  })

  const createMockFormData = (data: Record<string, any> = {}) => data

  beforeEach(() => {
    clearFormatterCache()
  })

  describe('Basic Formatting', () => {
    it('should format text field values', () => {
      const form = createMockForm([
        { id: 'name', name: 'Name', type: 'text' }
      ])
      const formData = { name: 'John Doe' }
      
      const formatter = new FormSubmissionFormatter(form, formData)
      const result = formatter.getFormattedData()
      
      expect(result.name).toBe('John Doe')
    })

    it('should format checkbox values in Hebrew', () => {
      const form = createMockForm([
        { id: 'agree', name: 'Agree', type: 'checkbox' }
      ])
      
      const formatterTrue = new FormSubmissionFormatter(form, { agree: true })
      expect(formatterTrue.getFormattedData().agree).toBe('כן')
    })

    it('renders an unticked checkbox as a "no" rather than a blank', () => {
      // A checkbox is seeded to false on mount, so untouched and deliberately
      // unticked are the same state - there is no third one to fall back for.
      const form = createMockForm([
        { id: 'agree', name: 'Agree', type: 'checkbox' }
      ])

      const formatterFalse = new FormSubmissionFormatter(form, { agree: false })
      expect(formatterFalse.getFormattedData().agree).toBe('לא')
    })

    it('keeps a zero answer, which is what a slider starts on', () => {
      const form = createMockForm([
        { id: 'rating', name: 'Rating', type: 'slider' },
        { id: 'score', name: 'Score', type: 'scale' },
        { id: 'qty', name: 'Quantity', type: 'number' }
      ])

      const result = new FormSubmissionFormatter(form, { rating: 0, score: 0, qty: 0 }).getFormattedData()
      expect(result).toEqual({ rating: 0, score: 0, qty: 0 })
    })

    it('still treats a blank or missing answer as unanswered', () => {
      const form = createMockForm([
        { id: 'a', name: 'A', type: 'text' },
        { id: 'b', name: 'B', type: 'text' },
        { id: 'c', name: 'C', type: 'text' }
      ])

      expect(new FormSubmissionFormatter(form, { a: '', b: null, c: undefined }).getFormattedData()).toEqual({})
    })

    it('should format multi_select as comma-separated string when outputStringsOnly', () => {
      const form = createMockForm([
        { id: 'tags', name: 'Tags', type: 'multi_select' }
      ])
      const formData = { tags: ['tag1', 'tag2', 'tag3'] }
      
      const formatter = new FormSubmissionFormatter(form, formData).setOutputStringsOnly()
      const result = formatter.getFormattedData()
      
      expect(result.tags).toBe('tag1, tag2, tag3')
    })

    it('should return array for multi_select when not outputStringsOnly', () => {
      const form = createMockForm([
        { id: 'tags', name: 'Tags', type: 'multi_select' }
      ])
      const formData = { tags: ['tag1', 'tag2', 'tag3'] }
      
      const formatter = new FormSubmissionFormatter(form, formData)
      const result = formatter.getFormattedData()
      
      expect(result.tags).toEqual(['tag1', 'tag2', 'tag3'])
    })

    it('should skip fields with no value', () => {
      const form = createMockForm([
        { id: 'name', name: 'Name', type: 'text' },
        { id: 'email', name: 'Email', type: 'email' }
      ])
      const formData = { name: 'John' } // email not provided
      
      const formatter = new FormSubmissionFormatter(form, formData)
      const result = formatter.getFormattedData()
      
      expect(result.name).toBe('John')
      expect(result.email).toBeUndefined()
    })
  })

  describe('URL and Email Formatting', () => {
    it('should create links for URL fields when createLinks enabled', () => {
      const form = createMockForm([
        { id: 'website', name: 'Website', type: 'url' }
      ])
      const formData = { website: 'https://example.com' }
      
      const formatter = new FormSubmissionFormatter(form, formData).setCreateLinks()
      const result = formatter.getFormattedData()
      
      expect(result.website).toBe('<a href="https://example.com" rel="noopener noreferrer">https://example.com</a>')
    })

    it.each([
      ['javascript:alert(1)', 'javascript:alert(1)'],
      ['"><img src=x onerror=alert(1)>', '&quot;&gt;&lt;img src=x onerror=alert(1)&gt;'],
      ['https://formy.co.il@evil.com', 'https://formy.co.il@evil.com'],
    ])('writes a URL answer the email would not link as escaped text: %j', (value, text) => {
      const form = createMockForm([
        { id: 'website', name: 'Website', type: 'url' }
      ])

      const result = new FormSubmissionFormatter(form, { website: value }).setCreateLinks().getFormattedData()

      expect(result.website).toBe(text)
    })

    it('leaves the file name of a URL field with file_upload alone', () => {
      const form = createMockForm([
        { id: 'upload', name: 'Upload', type: 'url', file_upload: true }
      ])

      const result = new FormSubmissionFormatter(form, { upload: 'report.pdf' }).setCreateLinks().getFormattedData()

      expect(result.upload).toBe('report.pdf')
    })

    it('should create mailto links for email fields when createLinks enabled', () => {
      const form = createMockForm([
        { id: 'email', name: 'Email', type: 'email' }
      ])
      const formData = { email: 'test@example.com' }
      
      const formatter = new FormSubmissionFormatter(form, formData).setCreateLinks()
      const result = formatter.getFormattedData()
      
      expect(result.email).toBe('<a href="mailto:test@example.com">test@example.com</a>')
    })

    it.each([
      ['test@example.com?cc=boss@example.com', 'test@example.com?cc=boss@example.com'],
      ['test@example.com&body=fake', 'test@example.com&amp;body=fake'],
      ['"><svg onload=alert(1)>@example.com', '&quot;&gt;&lt;svg onload=alert(1)&gt;@example.com'],
    ])('writes an email answer the email would not link as escaped text: %j', (value, text) => {
      const form = createMockForm([
        { id: 'email', name: 'Email', type: 'email' }
      ])

      const result = new FormSubmissionFormatter(form, { email: value }).setCreateLinks().getFormattedData()

      expect(result.email).toBe(text)
    })

    it('should not create links when createLinks disabled', () => {
      const form = createMockForm([
        { id: 'website', name: 'Website', type: 'url' }
      ])
      const formData = { website: 'https://example.com' }
      
      const formatter = new FormSubmissionFormatter(form, formData)
      const result = formatter.getFormattedData()
      
      expect(result.website).toBe('https://example.com')
    })
  })

  describe('Configuration Methods', () => {
    it('should chain configuration methods', () => {
      const form = createMockForm([])
      const formData = {}
      
      const formatter = new FormSubmissionFormatter(form, formData)
        .setCreateLinks()
        .setOutputStringsOnly()
        .setShowGeneratedIds()
        .setUseIsoFormatForDates()
      
      expect(formatter).toBeInstanceOf(FormSubmissionFormatter)
    })
  })

  describe('updateData Method', () => {
    it('should update form and formData', () => {
      const form1 = createMockForm([{ id: 'field1', name: 'Field 1', type: 'text' }])
      const form2 = createMockForm([{ id: 'field2', name: 'Field 2', type: 'text' }])
      
      const formatter = new FormSubmissionFormatter(form1, { field1: 'value1' })
      expect(formatter.getFormattedData().field1).toBe('value1')
      
      formatter.updateData(form2, { field2: 'value2' })
      expect(formatter.getFormattedData().field2).toBe('value2')
      expect(formatter.getFormattedData().field1).toBeUndefined()
    })

    it('should reset configuration flags on updateData', () => {
      const form = createMockForm([
        { id: 'url', name: 'URL', type: 'url' }
      ])
      
      const formatter = new FormSubmissionFormatter(form, { url: 'https://test.com' })
      formatter.setCreateLinks()
      
      // Verify links are created
      expect(formatter.getFormattedData().url).toContain('<a href')
      
      // Update data (should reset flags)
      formatter.updateData(form, { url: 'https://new.com' })
      
      // Links should NOT be created anymore
      expect(formatter.getFormattedData().url).toBe('https://new.com')
    })

    it('should reset outputStringsOnly flag on updateData', () => {
      const form = createMockForm([
        { id: 'tags', name: 'Tags', type: 'multi_select' }
      ])
      
      const formatter = new FormSubmissionFormatter(form, { tags: ['a', 'b'] })
      formatter.setOutputStringsOnly()
      
      // Verify strings only
      expect(formatter.getFormattedData().tags).toBe('a, b')
      
      // Update data (should reset flags)
      formatter.updateData(form, { tags: ['c', 'd'] })
      
      // Should return array now
      expect(formatter.getFormattedData().tags).toEqual(['c', 'd'])
    })
  })
})

describe('Formatter Caching', () => {
  const createMockForm = (slug: string) => ({
    slug,
    properties: [{ id: 'field1', name: 'Field 1', type: 'text' }]
  })

  beforeEach(() => {
    clearFormatterCache()
  })

  describe('getCachedFormatter', () => {
    it('should return a formatter instance', () => {
      const form = createMockForm('test-form')
      const formatter = getCachedFormatter(form, { field1: 'value' })
      
      expect(formatter).toBeInstanceOf(FormSubmissionFormatter)
    })

    it('should return same instance for same form slug', () => {
      const form = createMockForm('test-form')
      
      const formatter1 = getCachedFormatter(form, { field1: 'value1' })
      const formatter2 = getCachedFormatter(form, { field1: 'value2' })
      
      // Same instance (cached)
      expect(formatter1).toBe(formatter2)
    })

    it('should return different instances for different form slugs', () => {
      const form1 = createMockForm('form-1')
      const form2 = createMockForm('form-2')
      
      const formatter1 = getCachedFormatter(form1, { field1: 'value' })
      const formatter2 = getCachedFormatter(form2, { field1: 'value' })
      
      expect(formatter1).not.toBe(formatter2)
    })

    it('should create new instance when form has no slug', () => {
      const formWithoutSlug = { properties: [] } as any
      
      const formatter1 = getCachedFormatter(formWithoutSlug, {})
      const formatter2 = getCachedFormatter(formWithoutSlug, {})
      
      // Different instances (not cached without slug)
      expect(formatter1).not.toBe(formatter2)
    })

    it('should update formData in cached formatter', () => {
      const form = createMockForm('test-form')
      
      getCachedFormatter(form, { field1: 'initial' })
      const formatter = getCachedFormatter(form, { field1: 'updated' })
      
      // The formatter should have the updated data
      const result = formatter.getFormattedData()
      expect(result.field1).toBe('updated')
    })
  })

  describe('clearFormatterCache', () => {
    it('should clear specific form from cache', () => {
      const form1 = createMockForm('form-1')
      const form2 = createMockForm('form-2')
      
      const formatter1a = getCachedFormatter(form1, { field1: 'v1' })
      const formatter2a = getCachedFormatter(form2, { field1: 'v2' })
      
      clearFormatterCache('form-1')
      
      const formatter1b = getCachedFormatter(form1, { field1: 'v1' })
      const formatter2b = getCachedFormatter(form2, { field1: 'v2' })
      
      // form-1 should have new instance
      expect(formatter1a).not.toBe(formatter1b)
      // form-2 should have same instance (still cached)
      expect(formatter2a).toBe(formatter2b)
    })

    it('should clear all forms from cache when no slug provided', () => {
      const form1 = createMockForm('form-1')
      const form2 = createMockForm('form-2')
      
      const formatter1a = getCachedFormatter(form1, { field1: 'v1' })
      const formatter2a = getCachedFormatter(form2, { field1: 'v2' })
      
      clearFormatterCache()
      
      const formatter1b = getCachedFormatter(form1, { field1: 'v1' })
      const formatter2b = getCachedFormatter(form2, { field1: 'v2' })
      
      // Both should have new instances
      expect(formatter1a).not.toBe(formatter1b)
      expect(formatter2a).not.toBe(formatter2b)
    })
  })

  describe('Cache with Configuration Reset', () => {
    it('should reset config flags when reusing cached formatter', () => {
      const form = {
        slug: 'test-form',
        properties: [{ id: 'url', name: 'URL', type: 'url' }]
      }
      
      // First call - set createLinks
      const formatter1 = getCachedFormatter(form, { url: 'https://a.com' }).setCreateLinks()
      expect(formatter1.getFormattedData().url).toContain('<a href')
      
      // Second call - should have reset flags
      const formatter2 = getCachedFormatter(form, { url: 'https://b.com' })
      // Don't set createLinks this time
      expect(formatter2.getFormattedData().url).toBe('https://b.com')
    })
  })
})

describe('Date Formatting', () => {
  const createDateForm = () => ({
    slug: 'date-form',
    properties: [
      { id: 'date', name: 'Date', type: 'date', date_format: 'dd/MM/yyyy' }
    ]
  })

  beforeEach(() => {
    clearFormatterCache()
  })

  it('should format single date', () => {
    const form = createDateForm()
    const formatter = new FormSubmissionFormatter(form, { date: '2024-01-15' })
    const result = formatter.getFormattedData()
    
    expect(result.date).toBe('15/01/2024')
  })

  it('ignores a legacy American date_format instead of honouring it', () => {
    // The editor briefly offered `MM-dd-yyyy`. Forms authored then still carry
    // the value; it must not change what anyone sees.
    const form = createDateForm()
    form.properties[0].date_format = 'MM-dd-yyyy'
    const formatter = new FormSubmissionFormatter(form, { date: '2024-01-15' })

    expect(formatter.getFormattedData().date).toBe('15/01/2024')
  })

  it('should leave dates bare unless the caller asks for display output', () => {
    const form = createDateForm()
    const formatter = new FormSubmissionFormatter(form, { date: ['2024-01-15', '2024-01-20'] })
    const result = formatter.getFormattedData()

    // The same output feeds payment amounts and prefilled name/email fields, so
    // control characters must never appear unless a display surface asks.
    expect(result.date).toBe('15/01/2024 - 20/01/2024')
  })

  it('should isolate each endpoint of a range for display output', () => {
    const form = createDateForm()
    const formatter = new FormSubmissionFormatter(form, { date: ['2024-01-15', '2024-01-20'] })
      .setIsolateRtlUnsafeValues()
    const result = formatter.getFormattedData()

    // Isolating the endpoints separately keeps each date internally
    // left-to-right while the phrase still follows the RTL context, so a Hebrew
    // reader meets the start date first. Isolating the whole string instead
    // would pin the phrase itself to LTR.
    expect(result.date).toBe('\u206615/01/2024\u2069 - \u206620/01/2024\u2069')
    expect(stripBidiControls(result.date)).toBe('15/01/2024 - 20/01/2024')
  })

  it('should render both endpoints of an hours-only range', () => {
    const form = {
      slug: 'test-form',
      properties: [
        { id: 'shift', name: 'Shift', type: 'date', time_only: true, time_format: '24', date_range: true },
      ],
    }
    const formatter = new FormSubmissionFormatter(form, { shift: ['09:00', '17:00'] })
    const result = formatter.getFormattedData()

    expect(result.shift).toBe('09:00 - 17:00')
  })

  it('should return ISO format when useIsoFormat enabled', () => {
    const form = createDateForm()
    const formatter = new FormSubmissionFormatter(form, { date: '2024-01-15' })
      .setUseIsoFormatForDates()
    const result = formatter.getFormattedData()
    
    expect(result.date).toBe('2024-01-15')
  })

  it('should return ISO object for date range when useIsoFormat enabled', () => {
    const form = createDateForm()
    const formatter = new FormSubmissionFormatter(form, { date: ['2024-01-15', '2024-01-20'] })
      .setUseIsoFormatForDates()
    const result = formatter.getFormattedData()
    
    expect(result.date).toEqual({ start_date: '2024-01-15', end_date: '2024-01-20' })
  })

  it('should honor string-valued 24-hour settings and localize 12-hour meridiem', () => {
    const dateValue = '2026-07-22T13:05:00Z'
    const baseField = { id: 'date', name: 'תאריך', type: 'date', with_time: true, date_format: 'dd/MM/yyyy' }

    const twentyFourHour = new FormSubmissionFormatter({
      slug: 'date-24-form',
      properties: [{ ...baseField, time_format: '24' }],
    }, { date: dateValue }).setOutputStringsOnly().getFormattedData()
    const twelveHour = new FormSubmissionFormatter({
      slug: 'date-12-form',
      properties: [{ ...baseField, time_format: '12' }],
    }, { date: dateValue }).setOutputStringsOnly().getFormattedData()

    expect(twentyFourHour.date).toMatch(/\d{2}:\d{2}$/)
    expect(twentyFourHour.date).not.toMatch(/AM|PM|לפנה״צ|אחה״צ/)
    expect(twelveHour.date).toMatch(/לפנה״צ|אחה״צ/)
    expect(twelveHour.date).not.toMatch(/AM|PM/)
  })

  it('should render an hours-only field as a clock value with no date', () => {
    const baseField = { id: 'date', name: 'שעה', type: 'date', time_only: true, date_format: 'dd/MM/yyyy' }

    const twentyFourHour = new FormSubmissionFormatter({
      slug: 'time-only-24-form',
      properties: [{ ...baseField, time_format: '24' }],
    }, { date: '14:30' }).setOutputStringsOnly().getFormattedData()
    const twelveHour = new FormSubmissionFormatter({
      slug: 'time-only-12-form',
      properties: [{ ...baseField, time_format: '12' }],
    }, { date: '14:30' }).setOutputStringsOnly().getFormattedData()

    expect(twentyFourHour.date).toBe('14:30')
    expect(twelveHour.date).toMatch(/^02:30 (לפנה״צ|אחה״צ)$/)
  })

  // A hand-built prefill link or a field switched from text can put a value in
  // a date field that is not a date. `format` threw on it, and every answer is
  // formatted for every mention, so the page lost each block with a mention.
  it('shows a stored value that is not a date instead of throwing, as the API does', () => {
    const form = createDateForm()

    expect(new FormSubmissionFormatter(form, { date: '17/10/2026' }).getFormattedData().date).toBe('17/10/2026')
    expect(new FormSubmissionFormatter(form, { date: 'next Tuesday' }).getFormattedData().date).toBe('next Tuesday')
    expect(new FormSubmissionFormatter(form, { date: [null, '2024-01-20'] }).setOutputStringsOnly().getFormattedData().date)
      .toContain('20/01/2024')
  })
})

describe('People Field Formatting', () => {
  const createPeopleForm = () => ({
    slug: 'people-form',
    properties: [
      { id: 'person', name: 'Person', type: 'people' }
    ]
  })

  beforeEach(() => {
    clearFormatterCache()
  })

  it('should format single person', () => {
    const form = createPeopleForm()
    const formatter = new FormSubmissionFormatter(form, { person: { name: 'John Doe' } })
      .setOutputStringsOnly()
    const result = formatter.getFormattedData()
    
    expect(result.person).toBe('John Doe')
  })

  it('should format multiple people as comma-separated', () => {
    const form = createPeopleForm()
    const formatter = new FormSubmissionFormatter(form, { 
      person: [{ name: 'John' }, { name: 'Jane' }] 
    }).setOutputStringsOnly()
    const result = formatter.getFormattedData()
    
    expect(result.person).toBe('John, Jane')
  })

  it('should return array when not outputStringsOnly', () => {
    const form = createPeopleForm()
    const formatter = new FormSubmissionFormatter(form, { 
      person: [{ name: 'John' }, { name: 'Jane' }] 
    })
    const result = formatter.getFormattedData()
    
    expect(result.person).toEqual([{ name: 'John' }, { name: 'Jane' }])
  })

  it('should handle null people value', () => {
    const form = createPeopleForm()
    const formatter = new FormSubmissionFormatter(form, { person: null })
    const result = formatter.getFormattedData()
    
    // null is falsy, so field is skipped
    expect(result.person).toBeUndefined()
  })
})

describe('Relation Field Formatting', () => {
  const createRelationForm = () => ({
    slug: 'relation-form',
    properties: [
      { id: 'related', name: 'Related', type: 'relation' }
    ]
  })

  beforeEach(() => {
    clearFormatterCache()
  })

  it('should format single relation', () => {
    const form = createRelationForm()
    const formatter = new FormSubmissionFormatter(form, { 
      related: { title: 'Related Item' } 
    }).setOutputStringsOnly()
    const result = formatter.getFormattedData()
    
    expect(result.related).toBe('Related Item')
  })

  it('should format multiple relations as comma-separated', () => {
    const form = createRelationForm()
    const formatter = new FormSubmissionFormatter(form, { 
      related: [{ title: 'Item 1' }, { title: 'Item 2' }] 
    }).setOutputStringsOnly()
    const result = formatter.getFormattedData()
    
    expect(result.related).toBe('Item 1, Item 2')
  })

  it('should use a Hebrew fallback for relations without title', () => {
    const form = createRelationForm()
    const formatter = new FormSubmissionFormatter(form, { 
      related: [{ id: '123' }] // No title
    }).setOutputStringsOnly()
    const result = formatter.getFormattedData()
    
    expect(result.related).toBe('ללא כותרת')
  })
})

describe('Generated IDs', () => {
  it('should include field with generates_uuid when showGeneratedIds enabled', () => {
    const form = {
      slug: 'uuid-form',
      properties: [
        { id: 'uuid_field', name: 'UUID', type: 'text', generates_uuid: true }
      ]
    }
    
    const formatter = new FormSubmissionFormatter(form, {}).setShowGeneratedIds()
    const result = formatter.getFormattedData()
    
    // Field should be included even without a value
    expect('uuid_field' in result).toBe(true)
  })

  it('should include field with generates_auto_increment_id when showGeneratedIds enabled', () => {
    const form = {
      slug: 'auto-id-form',
      properties: [
        { id: 'auto_field', name: 'Auto ID', type: 'text', generates_auto_increment_id: true }
      ]
    }
    
    const formatter = new FormSubmissionFormatter(form, {}).setShowGeneratedIds()
    const result = formatter.getFormattedData()
    
    expect('auto_field' in result).toBe(true)
  })

  it('should not include generated ID fields when showGeneratedIds disabled', () => {
    const form = {
      slug: 'no-gen-form',
      properties: [
        { id: 'uuid_field', name: 'UUID', type: 'text', generates_uuid: true }
      ]
    }
    
    const formatter = new FormSubmissionFormatter(form, {})
    const result = formatter.getFormattedData()
    
    expect('uuid_field' in result).toBe(false)
  })
})
