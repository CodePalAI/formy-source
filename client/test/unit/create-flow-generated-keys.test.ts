import { describe, it, expect } from 'vitest'
import { buildCreateFormData } from '../../lib/forms/createFlow'

/**
 * A generated blueprint carries two things that are *about* the form without
 * being part of it: the notification copy, and the decisions the generator made
 * on the author's behalf.
 *
 * Both are POSTed straight to the form store endpoint if nobody removes them.
 * The failure is silent — an unknown key is discarded server-side — so the only
 * symptom would be an occasional rejected save, which is exactly the kind of
 * thing that survives review. Every start path funnels through here, so this is
 * the one place that has to hold.
 */

const GENERATED = {
  title: 'טופס הצעת מחיר',
  properties: [{ id: 'b1', type: 'text', name: 'שם מלא' }],
  notifications: {
    owner_notification: { subject: 'פנייה חדשה', email_content: '<p>הגיעה פנייה</p>' },
    respondent_confirmation: { email_field_ref: null, subject: null, email_content: null },
  },
  clarifications: [{
    header: 'חתימה',
    question: 'האם הלקוח צריך לחתום?',
    kind: 'choice',
    multi_select: false,
    options: [
      { label: 'כן', description: '', recommended: true, instruction: null },
      { label: 'לא', description: '', recommended: false, instruction: 'הסר חתימה' },
    ],
  }],
}

describe('what reaches the form store', () => {
  it('keeps neither the notification copy nor the decisions', () => {
    const formData = buildCreateFormData({
      baseFormData: { workspace_id: 1 },
      structure: GENERATED,
      presentationStyle: 'classic',
    })

    expect(formData).not.toHaveProperty('notifications')
    expect(formData).not.toHaveProperty('clarifications')
  })

  it('keeps the form itself intact', () => {
    const formData = buildCreateFormData({
      baseFormData: { workspace_id: 1 },
      structure: GENERATED,
      presentationStyle: 'classic',
    })

    expect(formData.title).toBe('טופס הצעת מחיר')
    expect(formData.properties).toHaveLength(1)
    expect(formData.workspace_id).toBe(1)
    // Formy is Hebrew-only; every start path asserts it rather than inheriting it.
    expect(formData.language).toBe('he')
    expect(formData.layout_rtl).toBe(true)
  })

  // A cover image chosen during the review is a real form attribute and has to
  // survive, unlike the question that produced it.
  it('carries a cover image chosen while reviewing', () => {
    const formData = buildCreateFormData({
      baseFormData: {},
      structure: { ...GENERATED, cover_picture: 'https://images.unsplash.test/a.jpg' },
      presentationStyle: 'classic',
    })

    expect(formData.cover_picture).toBe('https://images.unsplash.test/a.jpg')
    expect(formData).not.toHaveProperty('clarifications')
  })

  // The generator sizes controls for the audience; a classic start keeps it,
  // a focused one always uses the large size.
  it('keeps the size the structure chose for a classic form only', () => {
    const classic = buildCreateFormData({
      baseFormData: {},
      structure: { ...GENERATED, size: 'sm' },
      presentationStyle: 'classic',
    })
    const focused = buildCreateFormData({
      baseFormData: {},
      structure: { ...GENERATED, size: 'sm' },
      presentationStyle: 'focused',
    })
    const unknown = buildCreateFormData({
      baseFormData: {},
      structure: { ...GENERATED, size: 'xl' },
      presentationStyle: 'classic',
    })

    expect(classic.size).toBe('sm')
    expect(focused.size).toBe('lg')
    expect(unknown.size).toBe('md')
  })

  it('survives a structure that carries neither', () => {
    const formData = buildCreateFormData({
      baseFormData: {},
      structure: { title: 'ריק', properties: [] },
      presentationStyle: 'classic',
    })

    expect(formData.title).toBe('ריק')
    expect(formData).not.toHaveProperty('clarifications')
  })
})
