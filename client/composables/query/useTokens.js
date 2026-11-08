import { useQueryClient, useQuery, useMutation } from '@tanstack/vue-query'
import { tokensApi } from '~/api/tokens'

export function useTokens() {
  const queryClient = useQueryClient()

  // Abilities configuration (moved from store)
  //
  // `description` is what the ability actually gates, derived from
  // `api/config/sanctum-routes.php` and the `ability:` middleware on the
  // /external routes — not from the label. The exclusions ("אינה כוללת…")
  // matter more than the inclusions: those calls answer 404 to a token, and
  // a 404 reads as a wrong address, so an owner who is not told will hunt
  // for a typo that isn't there.
  //
  // `assignable: false` marks an ability the API accepts but no route or
  // policy consumes. Those stay in this list so existing tokens still render
  // a Hebrew label, but they are never offered when creating a new one.
  const abilities = [
    {
      title: 'ניהול אינטגרציות',
      name: 'manage-integrations',
      description: 'חיבור טפסים לשירותים חיצוניים, הפעלה וכיבוי של חיבורים, וצפייה בהגשות האחרונות דרך Zapier.',
    },
    {
      title: 'טפסים - קריאה',
      name: 'forms-read',
      description: 'צפייה ברשימת הטפסים שבסביבות העבודה שלך. אינה כוללת קריאת ההגשות עצמן.',
    },
    {
      title: 'טפסים - כתיבה',
      name: 'forms-write',
      description: 'יצירה ועדכון של טפסים, שינוי שם, שינוי מצב הפרסום, שחזור טופס שנמחק ושליחת בקשות חתימה. אינה כוללת מחיקת טפסים.',
    },
    {
      title: 'סביבת עבודה - קריאה',
      name: 'workspaces-read',
      description: 'צפייה ברשימת סביבות העבודה שלך ובחברי הצוות שבהן.',
    },
    {
      title: 'סביבת עבודה - כתיבה',
      name: 'workspaces-write',
      description: 'יצירה ועדכון של סביבות עבודה וצפייה בהזמנות שממתינות לאישור. אינה כוללת הוספה או הסרה של חברי צוות.',
    },
    {
      title: 'משתמשי סביבת עבודה - קריאה',
      name: 'workspace-users-read',
      assignable: false,
    },
    {
      title: 'משתמשי סביבת עבודה - כתיבה',
      name: 'workspace-users-write',
      assignable: false,
    },
  ]

  // Only the abilities that actually grant something. Offering the rest lets
  // an owner tick a box, believe access was granted, and get 404s forever.
  const assignableAbilities = abilities.filter((ability) => ability.assignable !== false)

  const getAbility = (name) => {
    return abilities.find((ability) => ability.name === name) ?? {
      name,
      title: name,
    }
  }

  // Queries
  const list = (options = {}) => {
    return useQuery({
      queryKey: ['tokens', 'list'],
      queryFn: () => tokensApi.list(options),
      onSuccess: (data) => {
        data?.forEach(token => {
          queryClient.setQueryData(['tokens', token.id], token)
        })
      },
      ...options
    })
  }

  const detail = (tokenId, options = {}) => {
    return useQuery({
      queryKey: ['tokens', tokenId],
      queryFn: () => {
        // Since there's no individual get endpoint, we get from the cached list
        const cachedTokens = queryClient.getQueryData(['tokens', 'list'])
        return cachedTokens?.find(t => t.id === tokenId) || null
      },
      enabled: !!tokenId,
      ...options
    })
  }

  // Mutations
  const create = (options = {}) => {
    return useMutation({
      mutationFn: (data) => tokensApi.create(data),
      onSuccess: (newToken) => {
      // Built-in cache management
      queryClient.setQueryData(['tokens', newToken.id], newToken)

      // Add to list query data
      const currentList = queryClient.getQueryData(['tokens', 'list'])
      if (currentList) {
        queryClient.setQueryData(['tokens', 'list'], [newToken, ...currentList])
      }
      useAlert().success('ה-API Access Token נוצר בהצלחה')
      },
      ...options
    })
  }

  const remove = (options = {}) => {
    return useMutation({
      mutationFn: (tokenId) => tokensApi.delete(tokenId),
      onSuccess: (data, deletedTokenId) => {
      // Built-in cache management
      queryClient.removeQueries({ queryKey: ['tokens', deletedTokenId] })

      // Remove from list query data if loaded
      const currentList = queryClient.getQueryData(['tokens', 'list'])
      if (currentList) {
        queryClient.setQueryData(
          ['tokens', 'list'],
          currentList.filter(token => token.id != deletedTokenId) // Use != for loose equality
        )
      }
      useAlert().success('ה-API Access Token נמחק בהצלחה')
      },
      ...options
    })
  }

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['tokens'] })
  }

  const getTokenById = (tokenId) => {
    return queryClient.getQueryData(['tokens', tokenId])
  }

  const getTokenByName = (name) => {
    const tokens = queryClient.getQueryData(['tokens', 'list'])
    if (Array.isArray(tokens)) {
      return tokens.find(t => t.name === name) || null
    }
    if (tokens?.data) {
      return tokens.data.find(t => t.name === name) || null
    }
    return null
  }

  return {
    // Queries
    list,
    detail,

    // Mutations
    create,
    remove,

    // Utilities
    invalidateAll,
    getTokenById,
    getTokenByName,

    // Abilities (moved from store)
    abilities,
    assignableAbilities,
    getAbility
  }
}
