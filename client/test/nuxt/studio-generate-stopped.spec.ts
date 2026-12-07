import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import GenerateChat from '~/components/studio/generate/GenerateChat.vue'

/**
 * A follow-up the person stopped («ביטול») is not a failure: its bubble says
 * «נעצר» calmly, and the notice under the chat says what may already be in.
 * A request that failed keeps its red «הבקשה לא הושלמה».
 */
const stubs = { UIcon: true, UButton: true, UFormField: { template: '<div><slot /></div>' }, UTextarea: true }

describe('«טופס חדש»: a stopped request, said calmly', () => {
  it('draws a stopped message neutral with «נעצר», and a failed one red', async () => {
    const messages = [
      { id: 'm1', role: 'user', content: 'הוסיפו בסוף הצהרה של המבקש', status: 'failed', stopped: true, retryable: true },
      { id: 'm2', role: 'user', content: 'הוסיפו סעיף פרטי בנק', status: 'failed', stopped: false, retryable: true },
    ]
    const chat = await mountSuspended(GenerateChat, { props: { messages, followUp: true }, global: { stubs } })
    const [stopped, failed] = chat.findAll('[data-testid="studio-generate-message-user"]')

    expect(stopped.find('[data-testid="studio-generate-message-stopped"]').text()).toContain('studio.generate.message_stopped')
    expect(stopped.text()).not.toContain('studio.generate.message_not_sent')
    expect(stopped.classes()).not.toContain('bg-red-50')
    expect(stopped.find('[data-testid="studio-generate-retry-turn"]').exists()).toBe(true)

    expect(failed.text()).toContain('studio.generate.message_not_sent')
    expect(failed.find('[data-testid="studio-generate-message-stopped"]').exists()).toBe(false)
    expect(failed.classes()).toContain('bg-red-50')
  })
})
