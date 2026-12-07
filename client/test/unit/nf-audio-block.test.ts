import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import { ALIGNABLE_BLOCK_TYPES, resolveBlockAlignClass } from '../../lib/forms/blockAlignment.js'
import { PDF_INCOMPATIBLE_TYPES, classifyFieldType } from '../../lib/forms/pdf/PdfDocumentModel.js'
import { nativeAudioPlayerTheme } from '../../lib/forms/themes/native-audio-player.theme.js'
import blocksTypes from '../../data/blocks_types.json'
import blockAliases from '../../data/blocks_search_aliases.json'

const clientBlocks = blocksTypes as Record<string, Record<string, unknown>>
const aliases = blockAliases as Record<string, string[]>

const apiBlocks = JSON.parse(
  readFileSync(resolve(__dirname, '../../../api/resources/data/forms/blocks_types.json'), 'utf8'),
) as Record<string, Record<string, unknown>>

const he = JSON.parse(
  readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'),
) as Record<string, any>

/**
 * `nf-audio` is a display-only block ported from upstream OpnForm. These
 * assertions pin the pieces that upstream ships in English and that Formy has
 * to keep Hebrew/RTL-correct, plus the fork-only surfaces (PDF model, palette
 * search aliases) upstream has no equivalent of.
 */
describe('nf-audio block catalog', () => {
  it('is registered on both the client and the API', () => {
    expect(clientBlocks['nf-audio']).toBeDefined()
    expect(apiBlocks['nf-audio']).toBeDefined()
    expect(apiBlocks['nf-audio'].is_input).toBe(false)
  })

  it('carries a Hebrew title and default block name, like every other Formy block', () => {
    expect(clientBlocks['nf-audio'].title).toBe('אודיו')
    expect(clientBlocks['nf-audio'].default_block_name).toBe('שדה אודיו')
  })

  /**
   * Focused (Typeform-style) forms render one input per screen and prune
   * blocks that are not `available_in` the style. `nf-image` is classic-only
   * for the same reason; an audio block belongs with it.
   */
  it('is limited to the classic presentation style', () => {
    expect(clientBlocks['nf-audio'].available_in).toEqual(['classic'])
  })

  it('is findable in the block palette in both Hebrew and English', () => {
    expect(aliases['nf-audio']).toContain('אודיו')
    expect(aliases['nf-audio']).toContain('שמע')
    expect(aliases['nf-audio']).toContain('audio')
  })
})

describe('nf-audio alignment', () => {
  /**
   * The player is a full-width flex row, so `text-align` cannot move it —
   * offering an alignment control would be a switch that visibly does nothing.
   * BlockOptions therefore does not render one for nf-audio (deliberately
   * unlike upstream), and a stale `align` left on the field must not win over
   * the form direction.
   */
  it('is not alignable, because a full-width player cannot be text-aligned', () => {
    expect(ALIGNABLE_BLOCK_TYPES).not.toContain('nf-audio')
  })

  /**
   * Pinning the constant was not enough. An upstream port re-added `'nf-audio'`
   * to the panel's own `v-if`, right past the comment forbidding it, and shipped
   * four buttons that moved nothing on any surface. The panel now gates on the
   * constant itself, so the two cannot drift again.
   */
  it('is not offered the alignment control in the block settings panel', () => {
    const blockOptions = readFileSync(
      resolve(__dirname, '../../components/open/forms/fields/components/BlockOptions.vue'),
      'utf8',
    )

    expect(blockOptions).toContain('ALIGNABLE_BLOCK_TYPES.includes(field.type)')
    expect(blockOptions).not.toMatch(/'nf-audio'\s*\]\.includes\(field\.type\)/)
  })

  it('ignores a stale authored alignment and follows the form direction', () => {
    expect(resolveBlockAlignClass({ type: 'nf-audio', align: 'left' }, 'rtl')).toBe('text-right')
    expect(resolveBlockAlignClass({ type: 'nf-audio', align: 'center' }, 'ltr')).toBe('text-left')
  })

  it('falls back to the form direction when the author never set one', () => {
    expect(resolveBlockAlignClass({ type: 'nf-audio' }, 'rtl')).toBe('text-right')
    expect(resolveBlockAlignClass({ type: 'nf-audio' }, 'ltr')).toBe('text-left')
  })
})

describe('nf-audio in the PDF model', () => {
  it('is excluded from PDF exports — a printed transport bar is a dead control', () => {
    expect(PDF_INCOMPATIBLE_TYPES.has('nf-audio')).toBe(true)
  })

  it('classifies to its own render type rather than falling back to text', () => {
    expect(classifyFieldType('nf-audio')).toBe('audio')
  })

  it('has a Hebrew label for the editor "not supported in PDF" notice', () => {
    expect(he.editor.field_options.pdf_display.type_audio).toBe('אודיו')
  })
})

describe('nf-audio Hebrew strings', () => {
  it('localizes the editor upload control', () => {
    expect(he.editor.block_options.upload_audio).toBeTruthy()
    expect(he.editor.block_options.upload_audio_help).toBeTruthy()
  })

  it('localizes the empty-block prompt shown in the editor preview', () => {
    expect(he.forms.block_audio_help).toBeTruthy()
  })

  it('localizes every player control label', () => {
    for (const key of ['play', 'pause', 'mute', 'unmute', 'seek', 'position']) {
      expect(he.audio_player[key], `audio_player.${key}`).toBeTruthy()
    }
  })

  it('localizes the upload modal, including its failure paths', () => {
    for (const key of ['upload_audio', 'remove_audio', 'uploading', 'drop_hint', 'file_types',
      'url_label', 'url_placeholder', 'invalid_url', 'upload_failed', 'add', 'tab_upload', 'tab_url']) {
      expect(he.audio_input[key], `audio_input.${key}`).toBeTruthy()
    }
  })

  /**
   * The size hint has to be interpolated, not baked in: the backend caps form
   * assets at 5 MB via `UploadAssetRequest::FORM_ASSET_MAX_SIZE`, and a
   * hardcoded number silently drifts when that constant moves.
   */
  it('interpolates the upload size limit', () => {
    expect(he.audio_input.file_types).toContain('{size}')
  })
})

/**
 * The player theme must expose every theme the editor lets an author pick.
 * tailwind-variants silently contributes *no* classes for an unmatched variant
 * value (defaultVariants only apply when the prop is undefined), so a missing
 * theme renders the player as a bare `border` with no colour at all.
 */
describe('nf-audio player theme coverage', () => {
  const SELECTABLE_FORM_THEMES = ['default', 'simple', 'notion', 'minimal', 'transparent']

  it('defines every form theme the customization panel can produce', () => {
    for (const theme of SELECTABLE_FORM_THEMES) {
      expect(Object.keys(nativeAudioPlayerTheme.variants.theme)).toContain(theme)
    }
  })

  it('gives every theme an actual background and border colour', () => {
    for (const theme of SELECTABLE_FORM_THEMES) {
      const classes = [nativeAudioPlayerTheme.variants.theme[theme].container].flat().join(' ')
      expect(classes, `theme "${theme}" has no colours`).toMatch(/bg-|border-/)
    }
  })
})
