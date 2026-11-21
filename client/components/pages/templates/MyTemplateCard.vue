<template>
  <!--
    `my-template-card`: one row/tile on the signed-in "my templates" shelf.

    Unlike `SingleTemplate.vue` (the public gallery card, which is a bare link)
    this card is a management surface: it states whether the template is public
    or private, when it last changed, and carries the actions an owner needs —
    create a form from it, preview it, edit its details, copy its link, delete
    it.

    The card links to its preview through the *title*, stretched over the tile
    with an `::after` overlay. The previous version used a separate overlay
    anchor marked `aria-hidden` with `tabindex="-1"`, which meant the preview
    was unreachable by keyboard and invisible to screen readers. Only the one
    action a reader comes here for — "create a form from this" — is a button;
    everything else lives in the overflow menu, so a shelf of six templates is
    six calm tiles rather than eighteen competing controls.

    There is no hero cover. Personal templates almost never carry a cover image,
    so the grid was rendering six 16:10 blocks of tinted colour whose only
    content was a letter — decoration standing in for information, and the
    loudest thing on the page. The identity mark is now a 44px tile, which
    leaves the card's height set by its text.
  -->
  <article
    class="my-template-card group surface-panel relative isolate flex flex-col gap-3 rounded-xl p-4 t-default hover:border-brand-200/80 hover:shadow-md"
    :class="view === 'list' ? 'sm:flex-row sm:items-center sm:gap-4' : ''"
    :data-visibility="isPublic ? 'public' : 'private'"
    :data-testid="`my-template-card-${template.slug}`"
  >
    <div class="flex min-w-0 flex-1 items-start gap-3">
      <!--
        A template rarely has a cover image, and a 16:10 block of tinted colour
        with a letter in it is decoration standing in for information. So the
        identity mark is a 44px tile instead: enough to tell two templates apart
        at a glance, small enough that a shelf of six reads as a list of
        documents rather than six posters.
      -->
      <span
        class="flex h-11 w-11 flex-shrink-0 items-center justify-center overflow-hidden rounded-lg text-base font-semibold ring-1 ring-inset ring-ink-900/5"
        :style="coverStyle"
        aria-hidden="true"
      >
        <img
          v-if="coverUrl && !imageError"
          :src="publicAssetUrl(coverUrl)"
          alt=""
          class="h-full w-full object-cover"
          loading="lazy"
          decoding="async"
          @error="imageError = true"
        >
        <span v-else :style="{ color: monogramColor }">{{ initial }}</span>
      </span>

      <div class="min-w-0 flex-1">
        <div class="flex items-start gap-2">
          <h3 class="min-w-0 flex-initial text-[0.95rem] font-semibold leading-snug text-ink-900">
            <!--
              `dir="auto"` because a workspace holds Hebrew and English template
              names side by side, and a Latin title inside an RTL line otherwise
              drags its punctuation to the wrong end.
            -->
            <NuxtLink
              :to="{ name: 'templates-slug', params: { slug: template.slug } }"
              dir="auto"
              class="rounded-sm t-fast after:absolute after:inset-0 after:z-0 after:rounded-xl after:content-[''] group-hover:text-brand-700 focus-visible:!outline-none focus-visible:!shadow-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-(--color-focus-ring)"
              :class="view === 'grid' ? 'line-clamp-2' : 'block truncate'"
            >
              {{ template.name }}
            </NuxtLink>
          </h3>
          <span
            v-if="template.is_new"
            class="mt-0.5 inline-flex flex-shrink-0 items-center rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-700"
          >
            {{ t('templates_page.new_badge') }}
          </span>
        </div>

        <!--
          `<bdi>` rather than `dir="auto"`: an English description in a Hebrew
          card needs its punctuation to travel with the sentence, but flipping
          the whole paragraph would also flip its alignment and leave the
          description hanging off the opposite edge from the title it belongs to.
        -->
        <p
          v-if="description"
          class="mt-1 text-sm leading-relaxed text-ink-500"
          :class="view === 'grid' ? 'line-clamp-2' : 'line-clamp-1'"
        >
          <bdi>{{ description }}</bdi>
        </p>

        <!--
          Visibility used to be a floating pill on the cover. It is a fact about
          the template, not a status worth a badge, so it reads as the first item
          of the metadata line instead.

          Nothing here carries a `title`: the stretched link's overlay sits above
          this line, so a tooltip would never fire — and a tooltip is invisible
          to keyboard and touch anyway. The timestamp is exposed to machines and
          assistive tech through `<time datetime>` instead.
        -->
        <p class="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500">
          <span
            class="inline-flex items-center gap-1"
            :class="isPublic ? 'text-emerald-700' : ''"
          >
            <UIcon :name="isPublic ? 'i-heroicons-globe-alt' : 'i-heroicons-lock-closed'" class="h-3.5 w-3.5" />
            {{ isPublic ? t('templates_page.my_templates.badge_public') : t('templates_page.my_templates.badge_private') }}
          </span>
          <template v-if="updatedLabel">
            <span class="text-ink-300" aria-hidden="true">&middot;</span>
            <span>
              {{ t('templates_page.my_templates.updated_prefix') }}
              <time :datetime="isoUpdatedAt || undefined"><bdi>{{ updatedLabel }}</bdi></time>
            </span>
          </template>
          <template v-if="fieldCount">
            <span class="text-ink-300" aria-hidden="true">&middot;</span>
            <span><bdi class="tabular-nums">{{ t('templates_page.my_templates.fields_count', { count: fieldCount }, fieldCount) }}</bdi></span>
          </template>
        </p>
      </div>
    </div>

    <!--
      Actions. In grid view `mt-auto` settles this row on the card's baseline, so
      the footers of a row of cards line up however long each description runs.
    -->
    <div
      class="relative z-20 flex items-center gap-2"
      :class="view === 'grid' ? 'mt-auto border-t border-ink-100 pt-3' : 'sm:flex-shrink-0'"
    >
      <UButton
        color="primary"
        variant="soft"
        size="sm"
        icon="i-heroicons-plus"
        :to="{ name: 'forms-create', query: { template: template.slug } }"
        :label="t('templates_page.my_templates.action_use')"
        :aria-label="t('templates_page.my_templates.action_use_long')"
        class="min-h-11 justify-center"
        :class="view === 'grid' ? 'flex-1' : 'flex-1 sm:flex-none'"
        :data-testid="`my-template-use-${template.slug}`"
      />
      <UDropdownMenu :items="menuItems" :content="{ align: 'end' }">
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-heroicons-ellipsis-horizontal"
          :aria-label="t('templates_page.my_templates.actions_aria', { name: template.name })"
          :data-testid="`my-template-menu-${template.slug}`"
          class="min-h-11 min-w-11 justify-center"
        />
      </UDropdownMenu>
    </div>
  </article>
</template>

<script setup>
import { parseTimestamp } from '~/lib/timestamps.js'
import { computed, ref, watch } from 'vue'

const props = defineProps({
  template: { type: Object, required: true },
  view: { type: String, default: 'grid' },
})

const emit = defineEmits(['edit', 'delete'])

const { t, locale } = useI18n()
const { success: successToast, error: errorToast } = useAlert()

const publicAssetUrl = usePublicAssetUrl()
const imageError = ref(false)

const isPublic = computed(() => Boolean(props.template?.publicly_listed))
const coverUrl = computed(() => props.template?.image_url || props.template?.cover_image_url || '')

// Editing a template's image reuses the same card instance, so a failure on the
// old URL must not permanently hide the new one.
watch(coverUrl, () => {
  imageError.value = false
})

const description = computed(() => {
  const raw = props.template?.short_description || ''
  return raw.replace(/^"|"$/g, '').trim()
})

const fieldCount = computed(() => {
  const properties = props.template?.structure?.properties
  if (!Array.isArray(properties)) return 0
  // `nf-*` blocks are layout (headings, dividers, text), not answerable fields.
  return properties.filter(property => !String(property?.type || '').startsWith('nf-')).length
})

const initial = computed(() => {
  const name = (props.template?.name || '').trim()
  return name ? Array.from(name)[0].toUpperCase() : '?'
})

// Deterministic hue per template, mirroring the dashboard form cards so a
// template without a cover image still reads as a distinct object. At 44px the
// wash is a quiet identity mark rather than a block of colour competing with
// the text beside it.
const COVER_PALETTES = [
  ['#2563eb', '#06b6d4'],
  ['#7c3aed', '#d946ef'],
  ['#059669', '#14b8a6'],
  ['#f59e0b', '#f97316'],
  ['#e11d48', '#ec4899'],
  ['#0ea5e9', '#6366f1'],
]

function hashString(value) {
  const text = String(value || '')
  let hash = 0
  for (let index = 0; index < text.length; index += 1) {
    hash = (hash * 31 + text.charCodeAt(index)) >>> 0
  }
  return hash
}

function tint(hex, alpha) {
  const red = Number.parseInt(hex.slice(1, 3), 16)
  const green = Number.parseInt(hex.slice(3, 5), 16)
  const blue = Number.parseInt(hex.slice(5, 7), 16)
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`
}

const palette = computed(() => {
  const seed = props.template?.slug || props.template?.name || ''
  return COVER_PALETTES[hashString(seed) % COVER_PALETTES.length]
})

const coverStyle = computed(() => {
  const [from, to] = palette.value
  return { backgroundImage: `linear-gradient(135deg, ${tint(from, 0.16)}, ${tint(to, 0.1)})` }
})

const monogramColor = computed(() => palette.value[0])

const updatedAt = computed(() => props.template?.updated_at || props.template?.created_at || null)

const relativeUpdatedAt = computed(() => {
  if (!updatedAt.value) return ''
  const then = parseTimestamp(updatedAt.value)
  if (!then) return ''
  const days = Math.max(0, Math.round((Date.now() - then.getTime()) / 86400000))
  try {
    const formatter = new Intl.RelativeTimeFormat(locale?.value || 'he-IL', { numeric: 'auto' })
    if (days < 7) return formatter.format(-days, 'day')
    if (days < 30) return formatter.format(-Math.round(days / 7), 'week')
    return formatter.format(-Math.round(days / 30), 'month')
  } catch {
    return ''
  }
})

const exactUpdatedAt = computed(() => {
  if (!updatedAt.value) return ''
  const then = parseTimestamp(updatedAt.value)
  if (!then) return ''
  try {
    return new Intl.DateTimeFormat(locale?.value || 'he-IL', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(then)
  } catch {
    return ''
  }
})

// "עודכן היום" is what a reader scans for; the machine-readable stamp behind it
// is what a screen reader or a crawler can resolve to an actual date.
const updatedLabel = computed(() => relativeUpdatedAt.value || exactUpdatedAt.value)

const isoUpdatedAt = computed(() => {
  if (!updatedAt.value) return ''
  return parseTimestamp(updatedAt.value)?.toISOString() || ''
})

function copyLink() {
  const url = props.template?.share_url
    || (import.meta.client ? `${window.location.origin}/templates/${props.template?.slug}` : '')

  if (!url || !import.meta.client) {
    errorToast(t('templates_page.my_templates.copy_failed'))
    return
  }

  Promise.resolve()
    .then(() => navigator.clipboard.writeText(url))
    .then(() => successToast(t('templates_page.my_templates.copied_toast')))
    .catch(() => errorToast(t('templates_page.my_templates.copy_failed')))
}

const menuItems = computed(() => [
  [
    {
      label: t('templates_page.my_templates.action_use_long'),
      icon: 'i-heroicons-document-plus',
      to: { name: 'forms-create', query: { template: props.template.slug } },
    },
    {
      label: t('templates_page.my_templates.action_preview'),
      icon: 'i-heroicons-eye',
      to: { name: 'templates-slug', params: { slug: props.template.slug } },
    },
  ],
  [
    {
      label: t('templates_page.my_templates.action_edit'),
      icon: 'i-heroicons-pencil-square',
      onSelect: () => emit('edit', props.template),
    },
    {
      label: t('templates_page.my_templates.action_copy_link'),
      icon: 'i-heroicons-link',
      onSelect: copyLink,
    },
  ],
  [
    {
      label: t('templates_page.my_templates.action_delete'),
      icon: 'i-heroicons-trash',
      color: 'error',
      onSelect: () => emit('delete', props.template),
    },
  ],
])
</script>
