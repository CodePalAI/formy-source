<template>
  <!--
    CapabilityTemplates — on a capability page, the gallery templates whose
    own form already uses the capability (SEO + GEO plan item #10). The list
    is derived from the templates' form definitions at build time
    (lib/templates/template-capability-index.js) and rendered on the server,
    and each line names the fields that carry the capability as the form
    itself names them. Nothing renders when no template uses it.
  -->
  <section
    v-if="templates.length"
    :id="sectionId"
    class="px-5 py-16 sm:px-6 sm:py-20 lg:px-10"
    :aria-labelledby="resolvedHeadingId"
    data-testid="capability-templates"
    :data-capability="capability"
  >
    <div class="mx-auto max-w-7xl">
      <div class="max-w-3xl">
        <p class="text-sm font-semibold text-brand-700">
          {{ eyebrow }}
        </p>
        <h2
          :id="resolvedHeadingId"
          class="mt-3 text-3xl font-bold text-ink-950 sm:text-4xl"
        >
          {{ heading }}
        </h2>
        <p class="mt-4 text-base leading-7 text-ink-600 sm:text-lg sm:leading-8">
          {{ lead }}
        </p>
      </div>
      <ul class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <li
          v-for="item in leadItems"
          :key="item.to"
          class="flex flex-col rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
        >
          <NuxtLink
            :to="item.to"
            class="text-base font-bold text-brand-700 hover:text-brand-800"
          >
            {{ item.label }}
          </NuxtLink>
          <p
            v-if="item.description"
            class="mt-2 flex-1 text-sm leading-6 text-ink-600"
          >
            {{ item.description }}
          </p>
        </li>
        <li
          v-for="template in templates"
          :key="template.slug"
          class="flex flex-col rounded-lg border border-ink-100 bg-white p-5 shadow-sm"
          data-testid="capability-template"
        >
          <NuxtLink
            :to="`/templates/${template.slug}`"
            class="text-base font-bold text-brand-700 hover:text-brand-800"
          >
            {{ template.name }}
          </NuxtLink>
          <p
            v-if="template.description"
            class="mt-2 flex-1 text-sm leading-6 text-ink-600"
          >
            {{ template.description }}
          </p>
          <p
            v-if="template.line"
            class="mt-3 border-t border-ink-100 pt-3 text-sm leading-6 text-ink-800"
          >
            <span class="font-semibold">{{ template.line.label }}:</span>
            {{ template.line.text }}
          </p>
        </li>
      </ul>
      <p
        v-if="more"
        class="mt-8 text-base"
      >
        <NuxtLink
          :to="more.to"
          class="font-semibold text-brand-700 underline decoration-brand-200 underline-offset-4 hover:text-brand-800 hover:decoration-brand-500"
        >
          {{ more.label }}
        </NuxtLink>
      </p>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { usePlanMatrix } from '~/composables/usePlanMatrix'
import { resolveAvailability, tierAvailabilityLabel } from '~/lib/seo/capability-directory.js'
import {
  CAPABILITY_TEMPLATE_LISTS,
  CAPABILITY_TEMPLATES_LIMIT,
  capabilityTemplateEvidence,
  capabilityTemplateIntro,
} from '~/lib/templates/capability-template-lists.js'
import { templateCapabilityChip } from '~/lib/templates/template-capability-chips.js'
import { loadTemplateCapabilityIndex } from '~/lib/templates/template-capability-index-loader.js'

const props = defineProps({
  /** A capability id the chips know (lib/templates/template-capability-chips.js). */
  capability: { type: String, required: true },
  sectionId: { type: String, default: 'built-templates' },
  headingId: { type: String, default: '' },
  eyebrow: { type: String, default: 'תבניות מהגלריה' },
  /** Override the list's own heading and opening (lib/templates/capability-template-lists.js). */
  title: { type: String, default: '' },
  intro: { type: String, default: '' },
  /** Slugs the page already presents elsewhere. */
  exclude: { type: Array, default: () => [] },
  limit: { type: Number, default: CAPABILITY_TEMPLATES_LIMIT },
  /**
   * `[{ to, label, description }]`: items the page curates, shown before the
   * derived templates. They say what they are themselves; the list's opening
   * describes only the derived ones.
   */
  leadItems: { type: Array, default: () => [] },
  /** `{ to, label }`: a link after the list. */
  more: { type: Object, default: null },
  /** The ItemList's `@id` fragment, when it is not the section id. */
  itemListId: { type: String, default: '' },
})

const runtimeConfig = useRuntimeConfig()
const route = useRoute()
// The page's own list, nine at most: the payload carries only these.
const listed = useState(`capability-templates:${route.path}:${props.capability}`, () => null)
const featureFlags = useState('featureFlags', () => ({}))
const { matrix } = usePlanMatrix()

// The capability's plan, from the live plan matrix, for an opening that names it.
const planLabel = computed(() => {
  const chip = templateCapabilityChip(props.capability)
  if (!chip) return ''
  const availability = resolveAvailability(
    { gates: chip.gates, planGates: chip.planGates },
    { matrix: matrix?.value || undefined, flags: featureFlags.value || {} },
  )
  return availability.tier && availability.tier !== 'free' ? tierAvailabilityLabel(availability.tier) : ''
})

const templates = computed(() => (Array.isArray(listed.value) ? listed.value : [])
  .map((template) => ({ ...template, line: capabilityTemplateEvidence(props.capability, template.evidence) })))

const heading = computed(() => props.title || CAPABILITY_TEMPLATE_LISTS[props.capability]?.title || '')
const lead = computed(() => props.intro || capabilityTemplateIntro(props.capability, { plan: planLabel.value }))
const resolvedHeadingId = computed(() => props.headingId || `${props.sectionId}-heading`)

const origin = String(runtimeConfig.public?.appUrl || '').replace(/\/$/, '')

// The visible list, as structured data: the page's own items, then the templates.
const listItems = computed(() => [
  ...props.leadItems.map((item) => ({ name: item.label, description: item.description, path: item.to })),
  ...templates.value.map((template) => ({ name: template.name, description: template.description, path: `/templates/${template.slug}` })),
])
useHead(() => (templates.value.length
  ? {
      script: [{
        type: 'application/ld+json',
        key: `capability-templates-${props.capability}`,
        innerHTML: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          '@id': `${origin}${route.path}#${props.itemListId || props.sectionId}`,
          name: heading.value,
          itemListOrder: 'https://schema.org/ItemListUnordered',
          numberOfItems: listItems.value.length,
          itemListElement: listItems.value.map((item, index) => ({
            '@type': 'ListItem',
            position: index + 1,
            name: item.name,
            ...(item.description ? { description: item.description } : {}),
            url: `${origin}${item.path}`,
          })),
        }),
      }],
    }
  : {}))

// The server render waits for the list and the payload carries it, so a page
// hydrates without loading the index; a visit that starts in the browser
// loads it here.
if (!Array.isArray(listed.value)) {
  listed.value = await loadTemplateCapabilityIndex()
    .then((index) => (Array.isArray(index?.[props.capability]) ? index[props.capability] : [])
      .filter((template) => !props.exclude.includes(template.slug))
      .slice(0, Math.min(props.limit, CAPABILITY_TEMPLATES_LIMIT)))
    .catch((error) => {
      console.error('[capability-templates]', error)
      return []
    })
}
</script>
