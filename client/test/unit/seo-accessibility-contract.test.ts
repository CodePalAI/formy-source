import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Regression guard for the accessibility fixes that feed page-experience /
// Lighthouse Accessibility on the public marketing + template surface.
//
// These were found by a live cold-mobile Lighthouse audit on the form-101
// template page. Lighthouse runs against prod, so without a static guard a
// re-introduction would silently pass CI. Each assertion maps to one audit:
//   - link-in-text-block           -> css/app.css `.nf-text a` underline rule
//   - label-content-name-mismatch  -> SingleTemplate.vue card has no overriding aria-label
//   - button-name                  -> VSelect.vue button has no dead aria-labelledby

const clientRoot = resolve(__dirname, '../..')

function read(relativePath: string): string {
  return readFileSync(resolve(clientRoot, relativePath), 'utf8')
}

describe('SEO accessibility regression contract', () => {
  it('prose links inside .nf-text are underlined (link-in-text-block)', () => {
    const appCss = read('css/app.css')
    // Brand link color alone is < 3:1 against body text, so links must not rely
    // on color alone — an underline is the WCAG-canonical remedy.
    expect(appCss).toMatch(/\.nf-text a\s*\{/)
    expect(appCss).toMatch(/\.nf-text a\s*\{[^}]*underline/)
  })

  it('template card link has no overriding aria-label (label-content-name-mismatch)', () => {
    const singleTemplate = read('components/pages/templates/SingleTemplate.vue')
    // The card link wraps visible text (name + description + tags). An
    // aria-label of only template.name would not contain that visible text and
    // axe flags a mismatch. The accessible name must derive from content.
    expect(singleTemplate).not.toMatch(/:aria-label="template\.name"/)
  })

  it('VSelect trigger button has no dead aria-labelledby (button-name)', () => {
    const vselect = read('components/forms/core/components/VSelect.vue')
    // `aria-labelledby="listbox-label"` referenced a non-existent element,
    // overriding the visible placeholder/value text with an empty name.
    expect(vselect).not.toMatch(/aria-labelledby="listbox-label"/)
  })

  it('ImageInput trigger button is named and uses correct popup semantics (button-name)', () => {
    const imageInput = read('components/forms/heavy/ImageInput.vue')
    // Same dead `aria-labelledby="listbox-label"` copy-paste; in the
    // image-selected state the button has no text so it would be nameless.
    // It opens a modal (not a listbox) so the popup semantics were wrong too.
    expect(imageInput).not.toMatch(/aria-labelledby="listbox-label"/)
    expect(imageInput).not.toMatch(/aria-haspopup="listbox"/)
    expect(imageInput).toMatch(/aria-label="[^"]+"/)
  })

  it('does not publish an unaudited accessibility conformance claim', () => {
    const statement = read('pages/accessibility-statement.vue')
    const featurePage = read('pages/features/accessibility.vue')
    // The /features hub renders its capability lines from the directory data.
    const featureIndex = read('pages/features/index.vue') + read('data/seo/capability-directory.js')
    const hebrewRtlPage = read('pages/features/hebrew-rtl-forms.vue')
    const claimSurfaces = [
      statement,
      featurePage,
      featureIndex,
      hebrewRtlPage,
      read('pages/features/anti-spam-captcha.vue'),
      read('pages/features/embed-forms.vue'),
      read('pages/features/form-templates.vue'),
      read('pages/features/qr-code-forms.vue'),
      read('pages/features/white-label.vue'),
    ]

    expect(statement).toContain('אינה מהווה אישור עמידה מלא')
    expect(statement).not.toContain('מונגשים ברמה AA')
    expect(statement).not.toContain('נבדק עם קוראי המסך הנפוצים')
    expect(statement).not.toContain('conformsTo:')
    expect(featurePage).toContain('בסיס נגישות אינו אישור עמידה בתקן')
    expect(featurePage).not.toContain('כל טופס שאתם בונים ב-Formy נולד נגיש')
    expect(featurePage).not.toContain('WCAG 2.1 AA כברירת מחדל')
    expect(featurePage).not.toContain('accessibilityStandard:')
    expect(featurePage).not.toContain('fullKeyboardControl')
    expect(featurePage).not.toContain('highContrastDisplay')
    expect(featurePage).not.toContain('בדשבורד של Formy אנחנו מציגים אזהרות')
    expect(featurePage).not.toContain('הנגישות עצמה זהה בכל מסלול')
    expect(featureIndex).toContain('בסיס נגישות לטפסים בעברית')
    expect(hebrewRtlPage).toContain('זו אינה הצהרת עמידה של הטופס הסופי')

    for (const source of claimSurfaces) {
      expect(source).not.toMatch(/נגישות מלאה לפי תקן/)
      expect(source).not.toMatch(/עמידה ב-WCAG 2\.1 AA.*כברירת מחדל/)
      expect(source).not.toMatch(/תמיכה ב-NVDA, VoiceOver ו-TalkBack/)
      expect(source).not.toContain('displayTransformability')
      expect(source).not.toMatch(/כל תבנית עומדת בתקן ישראלי 5568/)
      expect(source).not.toMatch(/כל טופס White Label שומר על נגישות מלאה/)
      expect(source).not.toMatch(/הטופס נבנה לפי תקן ישראלי 5568/)
      expect(source).not.toMatch(/(?:description|answer|example|label|title):\s*['"][^'"\n]*&(?:mdash|quot);/)
    }
  })
})
