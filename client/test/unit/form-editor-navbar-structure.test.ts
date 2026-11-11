import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Structural contract for the editor header (Hebrew RTL three-zone layout).
 *
 * Information architecture (RTL document, source-order = right→left):
 *   Start zone  (visually rightmost): back · settings
 *   Centre zone (flex-1 track):       title · status badge
 *   End zone    (visually leftmost):  undo/redo · save state · help · publish
 *
 * Build/Design lives elsewhere; visibility badges live in Form Settings →
 * Form Information. These are structural — they don't exercise runtime
 * behavior — so a source read is faster, less brittle, and clearer than
 * mounting the live Nuxt navbar.
 *
 * The zone assertions key off the zone comments rather than Tailwind order-*
 * utilities: the row is a real three-track flex layout now, so source order
 * *is* the contract and no ordering classes are involved.
 */

const navbarSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditorNavbar.vue'),
  'utf8'
)

const editorSource = readFileSync(
  resolve(__dirname, '../../components/open/forms/components/FormEditor.vue'),
  'utf8'
)

describe('FormEditorNavbar structural contract', () => {
  it('does not import or render the FormEditorViewActions cluster', () => {
    expect(navbarSource).not.toMatch(/FormEditorViewActions/)
  })

  it('does not render a build/design tab cluster in the header', () => {
    expect(navbarSource).not.toMatch(/editor\.tabs\.build/)
  })

  it('keeps presentation style in the Design panel instead of duplicating it in the header', () => {
    expect(navbarSource).not.toMatch(/togglePresentationStyle/)
    expect(navbarSource).not.toMatch(/editor\.presentation\.single_step/)
  })

  it('renders a visibility status beside the title', () => {
    expect(navbarSource).toMatch(/editor\.status\.draft/)
    expect(navbarSource).toMatch(/editor\.status\.published/)
    expect(navbarSource).toMatch(/editor\.status\.closed/)
  })

  it('embeds the inline save-state indicator with retry', () => {
    expect(navbarSource).toMatch(/<FormEditorSaveState/)
    expect(navbarSource).toMatch(/@retry="emit\('save-form'\)"/)
  })

  it('allows the save shortcut while editing the title or a field input', () => {
    const saveShortcut = navbarSource.match(/meta_s:\s*\{([^}]+)\}/)?.[1]
    expect(saveShortcut).toMatch(/usingInput:\s*true/)
    expect(saveShortcut).toContain("emit('save-form')")
  })

  it('drives the save CTA label from form.visibility via the primaryCta computed (publish_form vs save_changes)', () => {
    // Publish-as-Milestone: drafts get 'פרסמו את הטופס' (publish intent),
    // public/closed forms get 'שמירת שינויים' (save intent). The mapping lives in a
    // computed primaryCta returning {label, icon, color, intent}.
    expect(navbarSource).toMatch(/const primaryCta = computed\(/)
    expect(navbarSource).toMatch(
      /form\.value\?\.visibility === 'draft'/
    )
    expect(navbarSource).toMatch(/editor\.save\.publish_form/)
    expect(navbarSource).toMatch(/editor\.share_popover\.trigger_label/)
    // The visible text is the short form so the CTA fits a 390px row, while the
    // full phrase is carried by aria-label — never an inline ternary.
    expect(navbarSource).toMatch(/:aria-label="primaryCta\.label"/)
    expect(navbarSource).toMatch(/primaryCta\.compactLabel/)
    // The button click emits the intent payload so the editor decides what to do.
    expect(navbarSource).toMatch(/emit\('primary-cta', primaryCta\.intent\)/)
  })

  it('uses one primary publish/share action without a duplicate popover', () => {
    expect(navbarSource).not.toMatch(/EditorSharePopover/)
    expect(navbarSource).toMatch(/editor\.share_popover\.trigger_label/)
  })

  it('is full-bleed (no max-w-screen-* outer cap on the navbar shell)', () => {
    expect(navbarSource).not.toMatch(/max-w-screen-/)
  })

  it('never wraps: one fixed-height row at every width', () => {
    // A four-row, 158px-tall header at 390px was the single worst mobile
    // regression this layout exists to prevent.
    expect(navbarSource).toMatch(/flex h-12 w-full flex-nowrap items-center/)
    // Scoped to class attributes so the explanatory comment above doesn't match.
    expect(navbarSource).not.toMatch(/class="[^"]*\bflex-wrap\b/)
  })

  it('gives the centre zone a flexible truncating track rather than an absolute overlay', () => {
    // Absolute centring let the title collide with the save-state text at 834px.
    expect(navbarSource).toMatch(/flex min-w-0 flex-1 items-center justify-center/)
    expect(navbarSource).not.toMatch(/md:absolute/)
  })

  it('exposes a real level-one heading for the editor page', () => {
    expect(navbarSource).toMatch(/<h1 class="sr-only">/)
  })

  it('gives the status badge explicit accessible colours instead of a UBadge palette', () => {
    // UBadge's soft warning palette rendered amber-on-cream at 1.95:1.
    expect(navbarSource).not.toMatch(/<UBadge/)
    expect(navbarSource).toMatch(/statusBadge\.classes/)
  })

  it('lets wrappers own responsive display so a child base class cannot win the cascade', () => {
    // FormEditorSaveState/UndoRedo set `inline-flex` on their own roots; passing
    // `hidden sm:inline-flex` down the tree silently lost to it in Tailwind v4.
    expect(navbarSource).not.toMatch(/<FormEditorSaveState[^>]*class="[^"]*hidden/)
    expect(navbarSource).not.toMatch(/<UndoRedo[^>]*class="[^"]*hidden/)
  })

  it('places back + settings in the start zone before the centre zone', () => {    const startZone = navbarSource.indexOf('<!-- Start zone')
    const centreZone = navbarSource.indexOf('<!-- Centre zone')
    const backIdx = navbarSource.indexOf('editor.back')
    const settingsIdx = navbarSource.indexOf('editor.settings_button')
    expect(startZone).toBeGreaterThan(-1)
    expect(centreZone).toBeGreaterThan(startZone)
    expect(backIdx).toBeGreaterThan(startZone)
    expect(backIdx).toBeLessThan(centreZone)
    expect(settingsIdx).toBeGreaterThan(startZone)
    expect(settingsIdx).toBeLessThan(centreZone)
  })

  it('places Undo/Redo, save state, help and the primary CTA in the end zone', () => {
    const endZone = navbarSource.indexOf('<!-- End zone')
    expect(endZone).toBeGreaterThan(navbarSource.indexOf('<!-- Centre zone'))
    for (const marker of ['<UndoRedo', '<FormEditorSaveState', 'editor.help_button', 'editor.save.publish_form']) {
      expect(navbarSource.indexOf(marker)).toBeGreaterThan(endZone)
    }
  })

  it('collapses secondary actions into a single overflow menu below sm', () => {
    // Mounting <UndoRedo> twice would double-register its meta_z shortcuts and
    // re-run its onMounted clearHistory(), so the compact menu calls the store.
    expect(navbarSource).toMatch(/compactMenuItems/)
    expect(navbarSource).toMatch(/workingFormStore\.undo\(\)/)
    expect(navbarSource).toMatch(/workingFormStore\.redo\(\)/)
    expect(navbarSource.match(/<UndoRedo/g)).toHaveLength(1)
  })

  it('puts the AI assistant beside settings, in the start zone', () => {
    // It edits the whole form, not one field, so it belongs with the other
    // form-level control rather than in the field palette.
    const startZone = navbarSource.indexOf('<!-- Start zone')
    const centreZone = navbarSource.indexOf('<!-- Centre zone')
    const assistantIdx = navbarSource.indexOf('editor.ai_chat.button')

    expect(assistantIdx).toBeGreaterThan(startZone)
    expect(assistantIdx).toBeLessThan(centreZone)
    expect(navbarSource).toContain('data-tour="ai-chat"')
  })

  it('keeps the AI assistant reachable at every width', () => {
    // It used to be `sm:` only, with a twin in the overflow menu — so on the
    // device most owners have on them, the one control that builds a form by
    // conversation lived behind an unlabelled ⋮ beside Settings and Help.
    // Worse, the guided tour skips a step whose anchor is missing, and this
    // button has a tour step precisely because nobody goes looking for it.
    const button = navbarSource.slice(
      navbarSource.indexOf('data-testid="ai-chat-button"') - 900,
      navbarSource.indexOf('data-testid="ai-chat-button"'),
    )

    expect(button).toContain('inline-flex')
    expect(button).not.toMatch(/class="hidden[^"]*sm:inline-flex/)

    // And exactly one way in, so a phone is not offered the same action twice.
    expect(navbarSource.match(/emit\('open-ai-chat'\)/g)).toHaveLength(1)
  })

  it('withholds the AI assistant from an editor with no account behind it', () => {
    // A guest has no allowance to meter, so the locked state's only route
    // forward would be an upgrade flow they cannot complete.
    expect(navbarSource).toMatch(/v-if="showAiAssistant"/)

    expect(editorSource).toContain(':show-ai-assistant="showAiAssistant"')
    expect(editorSource).toMatch(/const showAiAssistant = computed\(\(\) => !props\.isGuest && aiFeaturesEnabled\.value\)/)
  })

  // The assistant needs two things to work: an account to meter, and a
  // deployment that can actually reach a model. Only the first was checked, so
  // a self-hosted install with no OpenAI key showed the button, opened the
  // modal and accepted a message that could only fail on send. Every other AI
  // surface — the field generator, the formula generator, the create flow —
  // already read this flag; the editor's assistant was the one that did not.
  it('withholds the AI assistant when the deployment has no model configured', () => {
    expect(editorSource).toMatch(/useFeatureFlagRef\('ai_features', false\)/)
  })
})
