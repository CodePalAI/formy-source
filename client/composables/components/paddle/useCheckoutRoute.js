import { computed, unref } from 'vue'

export const useCheckoutRoute = (plan, yearly, sourceSurface, gate) => {
  return computed(() => {
    const params = {
      plan: unref(plan),
      yearly: Boolean(unref(yearly)).toString(),
      source_surface: unref(sourceSurface),
      gate: unref(gate),
    }

    return {
      name: 'redirect-checkout',
      query: Object.fromEntries(
        Object.entries(params).filter(([, value]) => value !== null && value !== undefined && value !== '')
      ),
    }
  })
}