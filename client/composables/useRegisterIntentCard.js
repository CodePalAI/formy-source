import { computed, onMounted, ref, toValue, watch } from 'vue'
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { fetchTemplateDetail } from '~/composables/query/useTemplates'
import { checkoutTrialDays } from '~/lib/billing/checkout-trial'
import { stageFromTemplate } from '~/lib/auth/stage-demo'

const TEMPLATE_ICON = 'i-heroicons-document-text'

// Only what the card and the desktop stage show is kept: the name, the
// picture and a three-field summary. The template detail carries the whole
// form schema, and the register page's serialized query state would otherwise
// ship tens of kilobytes of it in every HTML response.
const toTemplateCard = template => (
  template && typeof template === 'object' && typeof template.name === 'string' && template.name.trim()
    ? {
        name: template.name.trim(),
        image: typeof template.image_url === 'string' ? template.image_url : null,
        stage: stageFromTemplate(template),
      }
    : null
)

/**
 * What the register page's intent card says, or null when it shows nothing.
 *
 * Every fact comes from somewhere live: the template's name and picture as its
 * page renders them, plan names and prices from the plan matrix the backend
 * bills from, and the AI promise only where the deployment runs AI. When a fact
 * cannot be confirmed the card is withheld, and so is everything that depends
 * on it (the shorter subtitle, the `register_intent_shown` event).
 *
 * @param {import('vue').MaybeRefOrGetter<object|null>} intent from useRegisterIntent()
 */
export function useRegisterIntentCard(intent) {
  const { t } = useI18n()
  const queryClient = useQueryClient()
  const publicAssetUrl = usePublicAssetUrl()
  const { tiersByKey, formatPlanPrice, matrix } = usePlanMatrix()
  const aiAvailable = useFeatureFlagRef('ai_features', false)
  const { logEvent } = useAmplitude()

  // The loading placeholder only ever appears after mount. The server render
  // awaits the template, so it holds either the card or nothing, and drawing a
  // placeholder during hydration would not match it.
  const mounted = ref(false)
  onMounted(() => { mounted.value = true })

  const templateSlug = computed(() => {
    const value = toValue(intent)
    return value?.kind === 'template' ? value.template : null
  })

  const templateQuery = useQuery({
    queryKey: computed(() => ['templates', 'register-card', templateSlug.value]),
    enabled: computed(() => Boolean(templateSlug.value)),
    // A visitor arriving from the template page already has the full template
    // cached, so the card is complete on the first frame.
    initialData: () => toTemplateCard(queryClient.getQueryData(['templates', 'slug', templateSlug.value])) ?? undefined,
    queryFn: () => {
      const slug = templateSlug.value
      // Resolved exactly as the template's page resolves it: its Hebrew content
      // over the API's record, never the raw record, which can be English or
      // older than the page.
      return fetchTemplateDetail(slug, {
        requestOptions: { retry: false },
        transform: (template, { localize }) => (template.publicly_listed === false ? template : localize(template)),
      }).then((template) => {
        if (template?.slug !== slug) throw new Error('Template not found')
        const card = toTemplateCard(template)
        if (!card) throw new Error('Template has no name')
        return card
      })
    },
    staleTime: 60 * 60 * 1000,
    retry: false,
  })

  onServerPrefetch(() => (templateSlug.value ? templateQuery.suspense().catch(() => null) : undefined))

  const card = computed(() => {
    const value = toValue(intent)
    if (!value) return null

    if (value.kind === 'template') {
      const template = templateQuery.data.value
      if (template) {
        return {
          kind: 'template',
          icon: TEMPLATE_ICON,
          title: template.name,
          image: template.image ? publicAssetUrl(template.image) : null,
          stage: template.stage ?? null,
        }
      }
      // A template that cannot be found is never promised.
      return mounted.value && templateQuery.isPending.value && !templateQuery.isError.value
        ? { kind: 'template', icon: TEMPLATE_ICON, loading: true }
        : null
    }

    if (value.kind === 'plan') {
      const tier = tiersByKey.value?.[value.plan]
      if (!tier) return null
      const amount = value.yearly ? tier.yearly : tier.monthly
      return {
        kind: 'plan',
        icon: 'i-heroicons-credit-card',
        title: tier.name,
        price: amount !== null && Number.isFinite(Number(amount)) ? formatPlanPrice(amount) : null,
        cycle: t(value.yearly ? 'pricing.subscription.billed_yearly' : 'pricing.subscription.billed_monthly'),
        trialDays: checkoutTrialDays({
          matrix: matrix.value,
          family: value.plan,
          interval: value.yearly ? 'yearly' : 'monthly',
          guest: true,
        }),
      }
    }

    if (value.kind === 'ai' && aiAvailable.value) {
      return { kind: 'ai', icon: 'i-heroicons-sparkles', title: value.assistant }
    }

    return null
  })

  // Once per page view, and only for a card the visitor actually saw, so the
  // intent cohorts in analytics are not inflated by withheld cards.
  let reported = false
  watch(card, (value) => {
    if (reported || !mounted.value || !value || value.loading) return
    reported = true
    logEvent('register_intent_shown', { intent: value.kind })
  }, { flush: 'post' })
  onMounted(() => {
    if (!reported && card.value && !card.value.loading) {
      reported = true
      logEvent('register_intent_shown', { intent: card.value.kind })
    }
  })

  return card
}
