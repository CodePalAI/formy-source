// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import UnsplashImages from '~/components/forms/heavy/components/UnsplashImages.vue'

const isFeatureEnabled = ref(true)
const isAuthenticated = ref(true)
mockNuxtImport('useFeatureFlagRef', () => () => isFeatureEnabled)
mockNuxtImport('useIsAuthenticated', () => () => ({ isAuthenticated }))

const query = {
  data: ref<unknown>(undefined),
  isLoading: ref(false),
  isError: ref(false),
}
const listCalls: Array<{ enabled: { value: boolean } }> = []
vi.mock('~/composables/query/useContent', () => ({
  useContent: () => ({
    unsplash: {
      list: (_term: unknown, options: { enabled: { value: boolean } }) => {
        listCalls.push(options)
        return query
      },
    },
  }),
}))
vi.mock('~/api/content', () => ({
  contentApi: { unsplash: { download: vi.fn() } },
}))

beforeEach(() => {
  isFeatureEnabled.value = true
  isAuthenticated.value = true
  query.data.value = undefined
  query.isLoading.value = false
  query.isError.value = false
  listCalls.length = 0
})

async function mountPicker() {
  const errors: unknown[] = []
  const wrapper = await mountSuspended(UnsplashImages, {
    global: { config: { errorHandler: error => errors.push(error) } },
  })
  return { wrapper, errors }
}

describe('UnsplashImages', () => {
  // Sentry FORMY-PHP-41: a guest's request came back 401 and the picker threw
  // on `images.length`. The 401 also opened the expired-session login modal.
  it('does not ask a guest\'s browser for images it cannot have', async () => {
    isAuthenticated.value = false
    const { wrapper, errors } = await mountPicker()

    expect(listCalls.at(-1)?.enabled.value).toBe(false)
    expect(wrapper.find('[data-testid="unsplash-guest"]').exists()).toBe(true)
    expect(errors).toEqual([])
  })

  it('shows a failed load instead of throwing on missing data', async () => {
    query.isError.value = true
    const { wrapper, errors } = await mountPicker()

    expect(listCalls.at(-1)?.enabled.value).toBe(true)
    expect(wrapper.find('[data-testid="unsplash-error"]').exists()).toBe(true)
    expect(errors).toEqual([])
  })

  it('lists the images it receives', async () => {
    query.data.value = [
      { id: 'a', url: 'https://images.example.test/a.jpg', alt_text: 'a' },
      { id: 'b', url: 'https://images.example.test/b.jpg', alt_text: 'b' },
    ]
    const { wrapper, errors } = await mountPicker()

    expect(wrapper.findAll('img')).toHaveLength(2)
    expect(errors).toEqual([])
  })

  // Unsplash attributes the referral to the utm_source; it names Formy.
  it('credits the photographer with Formy as the referral source', async () => {
    query.data.value = [
      { id: 'a', url: 'https://images.example.test/a.jpg', alt_text: 'a', photographer_name: 'Dana', photographer_url: 'https://unsplash.com/@dana' },
    ]
    const { wrapper } = await mountPicker()

    expect(wrapper.find('a[href^="https://unsplash.com/@dana"]').attributes('href'))
      .toBe('https://unsplash.com/@dana?utm_source=formy&utm_medium=referral')
  })
})
