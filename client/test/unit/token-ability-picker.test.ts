import { describe, it, expect, vi } from 'vitest'
import { ref } from 'vue'

// The picker is plain data — no query is issued to read it. Stubbing the
// vue-query surface keeps the test to the question it is actually asking,
// following the pattern the other composable tests already use.
vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn(), setQueryData: vi.fn() }),
  useQuery: () => ({ data: ref(null), isPending: ref(false), isFetching: ref(false) }),
  useMutation: (options: Record<string, unknown>) => ({ ...options, mutate: vi.fn(), mutateAsync: vi.fn() }),
}))

vi.mock('~/api/tokens', () => ({
  tokensApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), delete: vi.fn() },
}))

const { useTokens } = await import('~/composables/query/useTokens')

/**
 * The token-creation picker, and what it is allowed to promise.
 *
 * Two of the seven abilities it offered — `workspace-users-read` and
 * `workspace-users-write` — granted nothing: no route, no policy, no gate
 * consumed either. An owner could tick both, believe they had granted their
 * integration access to the team list, and get "not found" forever.
 *
 * That is the failure this whole body of work started from: an interface
 * offering something that is not real, with no way to discover the truth from
 * inside the product. `api/tests/Feature/Formy/TokenAbilityPickerIsTrueTest.php`
 * pins the list against the routing table so it cannot drift back. These
 * assertions cover the half that lives in the browser — that the withheld ones
 * stay out of the picker while still labelling tokens that already carry them,
 * and that every offered ability explains itself.
 */
describe('token ability picker', () => {
  const withheld = ['workspace-users-read', 'workspace-users-write']

  it('does not offer abilities that grant nothing', () => {
    const { assignableAbilities } = useTokens()
    const offered = assignableAbilities.map((ability) => ability.name)

    for (const name of withheld) {
      expect(offered).not.toContain(name)
    }
  })

  it('still offers every ability that does grant something', () => {
    const { assignableAbilities } = useTokens()
    const offered = assignableAbilities.map((ability) => ability.name)

    // Hard-coded rather than derived from the same array it checks: deriving
    // both sides would let the list empty itself and still pass. The API-side
    // test is what keeps this in step with the real routing table.
    expect(offered).toEqual([
      'manage-integrations',
      'forms-read',
      'forms-write',
      'workspaces-read',
      'workspaces-write',
    ])
  })

  it('explains in plain Hebrew what each offered ability does', () => {
    const { assignableAbilities } = useTokens()

    for (const ability of assignableAbilities) {
      expect(ability.description, `${ability.name} has no description`).toBeTruthy()
      expect(ability.description).toMatch(/[א-ת]/)
      // Long enough to be a sentence rather than a restatement of the label.
      expect(ability.description.length).toBeGreaterThan(30)
    }
  })

  it('names what each ability cannot do, not only what it can', () => {
    const { getAbility } = useTokens()

    // The exclusions are the part that saves a support ticket: these calls
    // answer 404 to a token, and a 404 reads as a wrong address.
    expect(getAbility('forms-read').description).toContain('אינה כוללת')
    expect(getAbility('forms-write').description).toContain('אינה כוללת')
    expect(getAbility('workspaces-write').description).toContain('אינה כוללת')
  })

  it('still labels a token that already carries a withheld ability', () => {
    const { getAbility } = useTokens()

    // Removing the entries outright would regress existing tokens to raw
    // English slugs in a Hebrew interface.
    for (const name of withheld) {
      const ability = getAbility(name)
      expect(ability.title).not.toBe(name)
      expect(ability.title).toMatch(/[א-ת]/)
    }
  })

  it('falls back to the raw name for an ability it has never heard of', () => {
    const { getAbility } = useTokens()

    // A token minted before an ability was renamed must still render a row
    // rather than throwing on an undefined title.
    const unknown = getAbility('something-invented')
    expect(unknown.title).toBe('something-invented')
    expect(unknown.name).toBe('something-invented')
  })
})
