<template>
  <!--
    Formy: one-click looks for the Design tab.

    The Design tab holds seventeen controls. Most authors do not want to make
    seventeen decisions — they want the form to look considered, and they want
    to be done. A preset is the whole appearance decided at once: theme, accent,
    corner treatment and control size move together, because those four are what
    actually read as a "look" and picking them one at a time is how you end up
    with a sharp-cornered theme wearing pill-shaped inputs.

    The tiles are not screenshots. Each one draws itself with its own preset
    applied — real accent, real radius, real control height — so the difference
    between two looks is visible rather than described. Nothing here is
    exclusive: every value a preset writes stays editable in the tab beside it,
    and the tile lights up again the moment the form matches one.
  -->
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex h-[60px] shrink-0 items-center border-b border-ink-100 px-4">
      <h2 class="truncate text-sm font-semibold text-ink-800">{{ t('editor.design_presets.title') }}</h2>
    </div>

    <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4">
      <p class="text-xs leading-5 text-ink-500">{{ t('editor.design_presets.hint') }}</p>

      <ul class="grid grid-cols-2 gap-2.5">
        <li v-for="preset in presets" :key="preset.id">
          <button
            type="button"
            class="preset-tile edge-clip relative w-full overflow-hidden rounded-xl border bg-white text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"
            :class="preset.id === activePresetId
              ? 'border-brand-400 ring-1 ring-inset ring-brand-200'
              : 'border-edge'"
            :aria-current="preset.id === activePresetId ? 'true' : undefined"
            :data-testid="`design-preset-${preset.id}`"
            @click="applyPreset(preset)"
          >
            <!--
              The swatch is the argument, so it has to be true. `--preset-accent`
              and the radius drive real CSS on real boxes, and the field box is
              drawn the way the chosen *theme* actually draws one: `minimal` is
              borderless and filled, `default` carries a border and a hairline
              shadow, `simple` carries the border without it. That is also what
              separates two presets that share a near-black accent — they no
              longer differ only in a label.

              What the swatch must NOT do is tint its background. No theme and
              no preset changes the form's page colour, so a warm cream or mint
              canvas would be promising a change that never arrives.
            -->
            <span
              class="preset-swatch flex flex-col justify-center gap-1.5 bg-white px-2.5 py-3"
              :class="`preset-swatch--${preset.theme}`"
              :style="{
                '--preset-accent': preset.accent,
                '--preset-radius': preset.radiusPx,
                '--preset-field': preset.fieldHeight,
              }"
              aria-hidden="true"
            >
              <span class="preset-line" />
              <span class="preset-field" />
              <span class="preset-button" />
            </span>

            <span class="flex items-center justify-between gap-1 border-t border-ink-100 px-2.5 py-2">
              <span class="truncate text-xs font-semibold text-ink-700">{{ preset.label }}</span>
              <UIcon
                v-if="preset.id === activePresetId"
                name="i-heroicons-check-circle-solid"
                class="h-4 w-4 shrink-0 text-brand-500"
                aria-hidden="true"
              />
            </span>
          </button>
        </li>
      </ul>

      <p
        v-if="keepsBrandColor"
        class="flex items-start gap-1.5 text-xs leading-5 text-ink-600"
        data-testid="design-presets-brand-color"
      >
        <span
          class="mt-1 size-3 shrink-0 rounded-full ring-1 ring-inset ring-black/10"
          :style="{ backgroundColor: brandColor }"
          aria-hidden="true"
        />
        {{ t('editor.design_presets.brand_color_kept') }}
      </p>

      <p class="mt-5 flex items-start gap-1.5 rounded-xl bg-ink-50 px-3 py-2.5 text-xs leading-5 text-ink-500">
        <UIcon name="i-heroicons-swatch" class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {{ t('editor.design_presets.footnote') }}
      </p>
    </div>
  </div>
</template>

<script setup>
import { storeToRefs } from 'pinia'
import { useWorkspaceBrand } from '~/composables/forms/useWorkspaceBrand.js'
import { brandPropertySource, brandValue } from '~/lib/forms/workspace-brand.js'
import { useWorkingFormStore } from '~/stores/working_form'

const { t } = useI18n()
const workingFormStore = useWorkingFormStore()
const { content: form } = storeToRefs(workingFormStore)

/*
  A form that wears the organisation's colour keeps it whatever the style: a
  style then sets the theme, corners and size around it, and the tiles are
  drawn in the brand's colour, since that is the colour the form will have.
  Picking a colour in the Design tab is still the author's to make.
*/
const { workspaceFor } = useWorkspaceBrand()
const activeBrand = computed(() => workspaceFor(form.value)?.brand ?? null)
const brandColor = computed(() => brandValue(activeBrand.value, 'color'))
const keepsBrandColor = computed(() => Boolean(form.value) && brandPropertySource(form.value, activeBrand.value, 'color') === 'workspace')

/*
  Four properties per preset, and no more. `width` and `dark_mode` are
  deliberately absent: full-bleed versus centred is a layout decision an author
  makes about their page, and colour mode is about the respondent's device.
  Neither belongs to a look, and folding them in here would mean picking a
  style silently rearranged the form.
*/
const PRESETS = [
  { id: 'classic', theme: 'default', color: '#2563eb', border_radius: 'small', size: 'md' },
  { id: 'sharp', theme: 'default', color: '#111827', border_radius: 'none', size: 'sm' },
  { id: 'soft', theme: 'default', color: '#4f46e5', border_radius: 'full', size: 'lg' },
  { id: 'minimal', theme: 'minimal', color: '#334155', border_radius: 'small', size: 'md' },
  { id: 'warm', theme: 'default', color: '#ea580c', border_radius: 'full', size: 'md' },
  { id: 'fresh', theme: 'simple', color: '#0f766e', border_radius: 'small', size: 'md' },
]

const RADIUS_PX = { none: '0px', small: '5px', full: '999px' }
const FIELD_HEIGHT = { sm: '8px', md: '10px', lg: '13px' }

const presets = computed(() => PRESETS.map(preset => ({
  ...preset,
  accent: keepsBrandColor.value ? brandColor.value : preset.color,
  label: t(`editor.design_presets.presets.${preset.id}`),
  radiusPx: RADIUS_PX[preset.border_radius],
  fieldHeight: FIELD_HEIGHT[preset.size],
})))

// A preset is "active" only when every property it owns still matches. Anything
// the author has since nudged takes the highlight off, which is honest: the
// form no longer is that look. The brand's colour is not the preset's to own.
const activePresetId = computed(() => {
  const current = form.value
  if (!current) return null
  return PRESETS.find(preset =>
    preset.theme === current.theme
    && (keepsBrandColor.value || String(preset.color || '').toLowerCase() === String(current.color || '').toLowerCase())
    && preset.border_radius === current.border_radius
    && preset.size === current.size,
  )?.id ?? null
})

function applyPreset(preset) {
  if (!form.value) return
  // One history entry for the whole look, so undo restores the previous style
  // in a single step instead of four.
  workingFormStore.flushHistory?.()
  form.value.theme = preset.theme
  if (!keepsBrandColor.value) form.value.color = preset.color
  form.value.border_radius = preset.border_radius
  form.value.size = preset.size
}
</script>

<style scoped>
.preset-tile {
  transition:
    border-color var(--dur) var(--ease-out),
    box-shadow var(--dur) var(--ease-out),
    transform var(--dur) var(--ease-out);
}

.preset-tile:hover {
  border-color: var(--color-brand-300);
  box-shadow: var(--shadow-sm);
}

@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .preset-tile:hover {
    transform: translateY(-1px);
  }
}

.preset-tile:active {
  transform: translateY(0);
}

.preset-swatch {
  min-height: 62px;
}

.preset-line {
  display: block;
  width: 46%;
  height: 4px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--preset-accent) 26%, transparent);
}

.preset-field {
  display: block;
  width: 100%;
  height: var(--preset-field);
  border-radius: var(--preset-radius);
}

/*
  These mirror lib/forms/themes/text-input.theme.js. If a theme's input
  treatment changes there, it has to change here too, or the tile starts
  advertising a form that no longer exists.
*/
.preset-swatch--default .preset-field {
  border: 1px solid color-mix(in srgb, var(--preset-accent) 22%, #d8dde6);
  background: #fff;
  box-shadow: 0 1px 1px rgb(16 24 40 / 0.04);
}

.preset-swatch--simple .preset-field {
  border: 1px solid color-mix(in srgb, var(--preset-accent) 22%, #d8dde6);
  background: #fff;
}

/* Borderless and filled, the way `minimal` actually renders an input. */
.preset-swatch--minimal .preset-field {
  border: 1px solid transparent;
  background: var(--color-ink-100);
}

.preset-button {
  display: block;
  width: 42%;
  height: var(--preset-field);
  border-radius: var(--preset-radius);
  background: var(--preset-accent);
}
</style>
