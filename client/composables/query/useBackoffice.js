import { computed, ref, toValue, unref } from 'vue'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/vue-query'
import { backofficeApi } from '~/api/backoffice'
import { useFormsListCache } from '~/composables/query/forms/useFormsList'
import { readCreatorActivationReport } from '~/lib/backoffice/creator-activation.js'
import { activationBoundsError } from '~/lib/backoffice/activation-range.js'
import { creatorReturnBoundsError } from '~/lib/backoffice/creator-return-range.js'
import { readCreatorReturnReport } from '~/lib/backoffice/creator-return.js'
import { readSignupRefFunnel, signupRefFunnelRequestError } from '~/lib/backoffice/signup-ref-funnel.js'
import { readUserDetail, readUserDirectorySummary } from '~/lib/backoffice/user-directory.js'
import { readEmailLedger, readEmailMessage, readEmailSummary } from '~/lib/backoffice/email-workbench.js'
import { readEmailBroadcast, readEmailBroadcastReview, readEmailRecipientPage } from '~/lib/backoffice/email-campaign.js'
import { readWebsiteJourney, readWebsiteReplay } from '~/lib/backoffice/website-journey.js'

/**
 * TanStack Vue Query composables for the Formy backoffice. Each query
 * keeps the previous page visible while the next one loads (so paging
 * doesn't flash an empty table) and stays on a 30s `staleTime` window
 * — admin tables don't need realtime data, but operators expect their
 * filters to feel responsive.
 *
 * `params` may be a ref or plain object; we unwrap before issuing the
 * request and include it in the cache key so refetches hit the right
 * page/filter combo.
 */
const STALE_TIME = 30 * 1000

/**
 * The overview is a monitoring screen — people leave it open. Polling it on a
 * cadence slightly longer than the server's own cache window means a left-open
 * tab keeps up without ever forcing a recompute.
 */
const OVERVIEW_POLL_INTERVAL = 90 * 1000

function unwrapParams(params) {
  const raw = unref(params) || {}
  // Drop nullish/empty entries so cache keys stay stable across the
  // common "no filter selected" case.
  const cleaned = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value === null || value === undefined || value === '') continue
    cleaned[key] = value
  }
  return cleaned
}

/**
 * The console's landing page. Polled on an interval so a dashboard left open
 * on a second monitor is not quietly describing the state of an hour ago —
 * the server caches the payload for a minute, so this costs one cheap hit per
 * tab per minute rather than a fan-out of aggregates.
 *
 * `refresh()` asks the server to bypass its own cache, which is what the
 * refresh button needs to mean if it is going to be trusted.
 */
export function useBackofficeOverview(options = {}) {
  const refreshRequested = ref(false)

  const query = useQuery({
    queryKey: ['backoffice', 'overview'],
    queryFn: () => {
      const bypassCache = refreshRequested.value
      refreshRequested.value = false

      return backofficeApi.overview(bypassCache ? { refresh: true } : {})
    },
    staleTime: STALE_TIME,
    refetchInterval: OVERVIEW_POLL_INTERVAL,
    // A backgrounded tab does not need to keep polling; it refetches on focus.
    refetchIntervalInBackground: false,
    ...options,
  })

  return {
    ...query,
    refresh: () => {
      refreshRequested.value = true
      return query.refetch()
    },
  }
}

/**
 * Aggregated trends for the analytics dashboard. `range` may be a ref so
 * the range selector refetches reactively; it is folded into the cache key.
 *
 * `customRange` carries the hand-picked `{ from, to }` window used when
 * `range` is `custom`. It is part of the key for the same reason the server
 * makes it part of *its* key: two different windows are two different answers.
 */
export function useBackofficeAnalytics(range, customRange = null, options = {}) {
  const queryKey = computed(() => {
    const value = unref(range) || '30d'
    const custom = unref(customRange) || {}

    return value === 'custom'
      ? ['backoffice', 'analytics', value, custom.from || '', custom.to || '']
      : ['backoffice', 'analytics', value]
  })

  const refreshRequested = ref(false)

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => {
      const bypassCache = refreshRequested.value
      refreshRequested.value = false

      const value = unref(range) || '30d'
      const custom = unref(customRange) || {}

      return backofficeApi.analytics(
        {
          range: value,
          ...(value === 'custom' && custom.from && custom.to
            ? { from: custom.from, to: custom.to }
            : {}),
          ...(bypassCache ? { refresh: true } : {}),
        },
        { signal },
      )
    },
    // A custom range is not requestable until both ends are chosen; firing
    // early would spend a 422 on every keystroke in the date picker.
    enabled: computed(() => {
      const value = unref(range) || '30d'
      if (value !== 'custom') return true
      const custom = unref(customRange) || {}
      return Boolean(custom.from && custom.to)
    }),
    staleTime: STALE_TIME,
    retry: (failureCount, error) => {
      const status = error?.statusCode || error?.status || error?.response?.status
      return (!status || status >= 500) && failureCount < 2
    },
    ...options,
  })

  return {
    ...query,
    refresh: () => {
      refreshRequested.value = true
      return query.refetch()
    },
  }
}

/** Expensive, aggregate-only report: only an explicit Apply/Refresh may issue a request. */
export function useBackofficeCreatorActivation(bounds) {
  return manualCreatorReport(bounds, {
    scope: 'creator-activation',
    fields: ['from', 'to', 'as_of'],
    boundsError: activationBoundsError,
    errorCode: 'invalid_activation_bounds',
    fetch: backofficeApi.creatorActivation,
    read: readCreatorActivationReport,
  })
}

export function useBackofficeCreatorReturn(bounds) {
  return manualCreatorReport(bounds, {
    scope: 'creator-return',
    fields: ['from', 'to', 'as_of', 'history_from'],
    boundsError: creatorReturnBoundsError,
    errorCode: 'invalid_return_bounds',
    fetch: backofficeApi.creatorReturn,
    read: readCreatorReturnReport,
  })
}

/** Signup CTA funnel by ref; range or before/after compare. Manual like the other cohort reports. */
export function useBackofficeSignupRefFunnel(request) {
  return manualCreatorReport(request, {
    scope: 'signup-ref-funnel',
    fields: ['mode', 'from', 'to', 'split_at', 'window_days', 'as_of', 'ref_prefix'],
    boundsError: signupRefFunnelRequestError,
    errorCode: 'invalid_signup_ref_request',
    fetch: backofficeApi.signupRefFunnel,
    read: readSignupRefFunnel,
  })
}

function manualCreatorReport(bounds, report) {
  return useQuery({
    queryKey: computed(() => [
      'backoffice', report.scope, ...report.fields.map((field) => unref(bounds)?.[field] || ''),
    ]),
    queryFn: ({ signal, queryKey }) => {
      const snapshot = Object.fromEntries(report.fields.map((field, index) => [field, queryKey[index + 2]]))
      if (report.boundsError(snapshot)) {
        return Promise.reject(Object.assign(new Error('Invalid creator report bounds'), { code: report.errorCode }))
      }
      return report.fetch(snapshot, { signal })
        .then((response) => report.read(response, snapshot))
    },
    enabled: false,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    networkMode: 'always',
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    placeholderData: undefined,
  })
}

function makeListQuery(scope, fetcher) {
  return (params, options = {}) => {
    const queryKey = computed(() => [
      'backoffice',
      scope,
      unwrapParams(params),
    ])

    return useQuery({
      queryKey,
      queryFn: () => fetcher(unwrapParams(params)),
      placeholderData: keepPreviousData,
      staleTime: STALE_TIME,
      ...options,
    })
  }
}

export function useBackofficeUsers(params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'users', unwrapParams(params)]),
    queryFn: ({ signal }) => backofficeApi.users(unwrapParams(params), { signal })
      .then((response) => ({ ...response, fetchedAt: Date.now() })),
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeUsersSummary(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'users-summary'],
    queryFn: ({ signal }) => backofficeApi.usersSummary({ signal }).then(readUserDirectorySummary),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeUser(userId, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'user', unref(userId)]),
    queryFn: ({ signal, queryKey }) => backofficeApi.user(queryKey[2], { signal })
      .then((response) => ({ ...readUserDetail(response, queryKey[2]), fetchedAt: Date.now() })),
    enabled: computed(() => Boolean(unref(userId))),
    staleTime: 0,
    retry: false,
    ...options,
  })
}

/**
 * One account's current page and recent pages. Polled while the inspector is
 * open, so the current page stays live without the operator refreshing.
 */
export function useBackofficeUserPages(userId, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'user-pages', toValue(userId)]),
    queryFn: ({ signal, queryKey }) => backofficeApi.userPages(queryKey[2], { signal }),
    enabled: computed(() => Boolean(toValue(userId))),
    staleTime: 0,
    retry: false,
    refetchInterval: 30 * 1000,
    refetchIntervalInBackground: false,
    ...options,
  })
}

export function useBackofficeWebsiteJourney() {
  const queryClient = useQueryClient()
  const shared = {
    staleTime: 0,
    gcTime: 0,
    retry: false,
    placeholderData: undefined,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: false,
  }

  return {
    list: (userId, params, options = {}) => useQuery({
      ...options,
      ...shared,
      queryKey: computed(() => ['backoffice', 'website-journey', toValue(userId), toValue(params).days, toValue(params).page]),
      queryFn: ({ signal, queryKey }) => backofficeApi.userWebsiteJourney(
        queryKey[2], { days: queryKey[3], page: queryKey[4] }, { signal },
      ).then((response) => ({ ...readWebsiteJourney(response, queryKey[4]), userId: queryKey[2], days: queryKey[3] })),
      enabled: computed(() => Boolean(toValue(userId) && toValue(options.enabled) !== false)),
    }),
    replay: (userId, segmentId, options = {}) => useQuery({
      ...options,
      ...shared,
      queryKey: computed(() => ['backoffice', 'website-journey', toValue(userId), 'replay', toValue(segmentId)]),
      queryFn: ({ signal, queryKey }) => backofficeApi.userWebsiteReplay(queryKey[2], queryKey[4], { signal })
        .then(readWebsiteReplay),
      enabled: computed(() => Boolean(toValue(userId) && toValue(segmentId) && toValue(options.enabled) !== false)),
    }),
    invalidate: (userId) => queryClient.invalidateQueries({
      queryKey: ['backoffice', 'website-journey', toValue(userId)],
    }),
  }
}

/**
 * What we could send this one person, and what would happen if we did.
 *
 * Never cached beyond the moment it is read. Every field in it — the stage,
 * the remaining allowance, whether the scheduler is about to write anyway —
 * is a fact about right now, and a dialog that opens showing a five-minute-old
 * answer is a dialog that lets an admin replace a message that already went.
 */
export function useBackofficeUserEmailOptions(userId, options = {}) {
  const enabled = computed(() => {
    const id = unref(userId)
    return id !== null && id !== undefined
  })

  return useQuery({
    queryKey: computed(() => ['backoffice', 'user-email-options', unref(userId)]),
    queryFn: ({ signal }) => backofficeApi.userEmailOptions(unref(userId), { signal }),
    enabled,
    staleTime: 0,
    gcTime: 0,
    ...options,
  })
}

/**
 * The two writes on that surface, plus the preview render.
 *
 * Preview is a mutation rather than a query because it is a POST whose result
 * belongs to one click, not to a cache key: caching a render of "the template
 * as it was" is precisely the mistake this dialog exists to avoid.
 */
/**
 * One person's whole email path.
 *
 * Kept fresh rather than cached: the point of opening it is usually that
 * somebody just did something, or that we just decided not to write to them.
 * A cached answer to "why hasn't this sent yet" is the wrong answer.
 */
export function useBackofficeUserEmailJourney(userId, options = {}) {
  const enabled = computed(() => {
    const id = unref(userId)
    return id !== null && id !== undefined && id !== ''
  })

  return useQuery({
    queryKey: computed(() => ['backoffice', 'user-email-journey', unref(userId)]),
    queryFn: ({ signal }) => backofficeApi.userEmailJourney(unref(userId), { signal }),
    enabled,
    staleTime: 0,
    gcTime: 0,
    ...options,
  })
}

export function useBackofficeUserEmailMutations() {
  const queryClient = useQueryClient()

  const invalidate = (userId) => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'user-email-options', userId] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'user-email-journey', userId] })
    // The send lands in the email log and moves the counters on the console.
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails-summary'] })
  }

  const preview = useMutation({
    mutationFn: ({ userId, ...payload }) => backofficeApi.previewUserEmail(userId, payload),
  })

  const send = useMutation({
    mutationFn: ({ userId, ...payload }) => backofficeApi.sendUserEmail(userId, payload),
    retry: false,
    onSuccess: (_data, variables) => invalidate(variables?.userId),
  })

  const setRecoveryPaused = useMutation({
    mutationFn: ({ userId, ...payload }) => backofficeApi.updateUserEmailRecovery(userId, payload),
    onSuccess: (_data, variables) => {
      invalidate(variables?.userId)
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'users'] })
    },
  })

  return { preview, send, setRecoveryPaused }
}

export const useBackofficeSubscriptions = makeListQuery('subscriptions', (params) =>
  backofficeApi.subscriptions(params),
)
export const useBackofficePartnerConnections = makeListQuery('partner-connections', (params) =>
  backofficeApi.partnerConnections(params),
)
export function useBackofficePartnerConnection(id, options = {}) {
  const enabled = computed(() => unref(id) !== null && unref(id) !== undefined)

  return useQuery({
    queryKey: computed(() => ['backoffice', 'partner-connection', unref(id)]),
    queryFn: ({ signal }) => backofficeApi.partnerConnection(unref(id), { signal }),
    enabled,
    staleTime: STALE_TIME,
    ...options,
  })
}
export function useBackofficePartnerFunnel(params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'partner-funnel', unwrapParams(params)]),
    queryFn: ({ signal }) => backofficeApi.partnerFunnel(unwrapParams(params), { signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}
export const useBackofficeWorkspaces = makeListQuery('workspaces', (params) =>
  backofficeApi.workspaces(params),
)
export const useBackofficeForms = makeListQuery('forms', (params) =>
  backofficeApi.forms(params),
)

/**
 * One workspace with its members and forms, for the drawer on the workspaces
 * tab. `id` may be a ref and may be null — the query simply stays disabled
 * until a row is opened, so closing the drawer does not fire a request.
 */
export function useBackofficeWorkspace(id, options = {}) {
  const enabled = computed(() => unref(id) !== null && unref(id) !== undefined)

  return useQuery({
    queryKey: computed(() => ['backoffice', 'workspace', unref(id)]),
    queryFn: ({ signal }) => backofficeApi.workspace(unref(id), { signal }),
    enabled,
    staleTime: STALE_TIME,
    ...options,
  })
}

export const useBackofficeAuditLogs = makeListQuery('audit-logs', (params) =>
  backofficeApi.auditLogs(params),
)

export const useBackofficeAlerts = makeListQuery('alerts', (params) =>
  backofficeApi.alerts(params),
)

export function useBackofficeEmails(params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'emails', unwrapParams(params)]),
    queryFn: ({ signal }) => backofficeApi.emails(unwrapParams(params), { signal }).then(readEmailLedger),
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * Delivery health for the panel above the email log.
 *
 * Separate from the list query rather than folded into it, because the two
 * answer different questions and change at different rates: the log is paged
 * and re-filtered constantly, while the summary only moves when the window or
 * category does. Sharing a key would recompute the aggregates on every page
 * turn.
 */
export function useBackofficeEmailSummary(params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'emails-summary', unwrapParams(params)]),
    queryFn: ({ signal }) => backofficeApi.emailsSummary(unwrapParams(params), { signal }).then(readEmailSummary),
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * One message and its provider timeline, for the detail drawer. Stays disabled
 * until a row is opened, so closing the drawer does not fire a request.
 */
export function useBackofficeEmail(uuid, options = {}) {
  const enabled = computed(() => Boolean(unref(uuid)))

  return useQuery({
    queryKey: computed(() => ['backoffice', 'email', unref(uuid)]),
    queryFn: ({ signal }) => {
      const expectedUuid = unref(uuid)
      return backofficeApi.email(expectedUuid, { signal }).then(payload => readEmailMessage(payload, expectedUuid))
    },
    enabled,
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * The reputation breaker's current verdict, plus the rates behind it.
 *
 * A short stale time on purpose: this is the one number an operator refreshes
 * while deciding whether to resume sending, and a stale "paused" is worse than
 * an extra request.
 */
export function useBackofficeEmailDeliverability(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-deliverability'],
    queryFn: ({ signal }) => backofficeApi.emailDeliverability({ signal }),
    staleTime: 30 * 1000,
    refetchInterval: 30 * 1000,
    refetchIntervalInBackground: false,
    ...options,
  })
}

export function useBackofficeEmailDeliverabilityMutations() {
  const queryClient = useQueryClient()

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-deliverability'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails-summary'] })
  }

  const pause = useMutation({
    mutationFn: (payload) => backofficeApi.pauseEmailDeliverability(payload || {}),
    onSuccess: invalidate,
  })

  const resume = useMutation({
    mutationFn: () => backofficeApi.resumeEmailDeliverability(),
    onSuccess: invalidate,
  })

  return { pause, resume }
}

/**
 * Sends a logged message again. Invalidates the ledger as well as the row:
 * a resend creates a *new* message, so the list is now one row short.
 */
export function useBackofficeEmailResend() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (uuid) => backofficeApi.resendEmail(uuid),
    retry: false,
    onSuccess: (_data, uuid) => {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email', uuid] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails'] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails-summary'] })
    },
  })
}

/**
 * The open-alert count behind the tab badge.
 *
 * Its own query, and a cheap one: the badge has to be right on every screen of
 * the console, not only while the alerts tab happens to be mounted, so it polls
 * from the layout. `refetchInterval` is deliberately generous — moderation
 * alerts are minutes-scale events, and a badge that costs a request every few
 * seconds is a badge somebody eventually removes.
 */
export function useBackofficeAlertsSummary(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'alerts-summary'],
    queryFn: ({ signal }) => backofficeApi.alertsSummary({ signal }),
    staleTime: STALE_TIME,
    refetchInterval: 60 * 1000,
    // A failed poll must never take the console down with it — the badge is
    // decoration, the tabs behind it are not.
    retry: 1,
    ...options,
  })
}

/**
 * Acknowledge (or reopen) one alert.
 *
 * Both list pages and the badge read the same underlying counts, so every
 * success invalidates the alert queries rather than patching one cache entry —
 * an acknowledged row can drop out of the current filter entirely, and guessing
 * whether it should is how a list starts disagreeing with its own total.
 */
export function useAcknowledgeAlert(options = {}) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, acknowledged = true } = {}) =>
      backofficeApi.acknowledgeAlert(id, { acknowledged }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'alerts'] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'alerts-summary'] })
    },
    ...options,
  })
}

export function useAcknowledgeAllAlerts(options = {}) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (filters = {}) => backofficeApi.acknowledgeAllAlerts(filters),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'alerts'] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'alerts-summary'] })
    },
    ...options,
  })
}

/**
 * The admin switch for "Review needed" spam alerts (off by default). Abuse
 * alerts are not behind it, so the switch only ever quiets warnings.
 */
export function useSpamReviewAlertSettings(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'alerts-review-settings'],
    queryFn: ({ signal }) => backofficeApi.alertReviewSettings({ signal }),
    select: (response) => response?.data ?? null,
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useUpdateSpamReviewAlertSettings(options = {}) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (enabled) => backofficeApi.updateAlertReviewSettings({ enabled: Boolean(enabled) }),
    retry: false,
    onSuccess: (response) => {
      if (response?.data) queryClient.setQueryData(['backoffice', 'alerts-review-settings'], response)
    },
    ...options,
  })
}

/**
 * Every event one browser produced, for the journey drawer.
 *
 * Disabled until a session is actually selected, so closing the drawer costs
 * nothing and opening it again is served from cache — an operator comparing two
 * visitors flips between them repeatedly. `staleTime` is inherited from the
 * module default rather than set aggressively: an audit trail is append-only,
 * so a slightly stale journey is missing recent rows, never showing wrong ones.
 */
export function useBackofficeAuditSession(sessionId, options = {}) {
  const enabled = computed(() => Boolean(unref(sessionId)))

  return useQuery({
    queryKey: computed(() => ['backoffice', 'audit-session', unref(sessionId)]),
    queryFn: ({ signal }) => backofficeApi.auditSession(unref(sessionId), {}, { signal }),
    enabled,
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * Cross-entity lookup behind the command palette.
 *
 * `term` is expected to be pre-debounced by the caller — the palette debounces
 * the raw input so a fast typist issues one request per pause rather than one
 * per keystroke. Terms shorter than the server's minimum are never sent: the
 * query simply stays disabled, which also keeps the palette from flashing a
 * spinner while someone types the first character.
 *
 * Results are cached for a minute. Operators commonly backspace to widen a
 * search and then re-type the same term, and re-serving that from cache makes
 * the palette feel instant.
 */
export const BACKOFFICE_SEARCH_MIN_LENGTH = 2

export function useBackofficeSearch(term, options = {}) {
  const normalized = computed(() => String(unref(term) || '').trim())
  const enabled = computed(() => normalized.value.length >= BACKOFFICE_SEARCH_MIN_LENGTH)

  return useQuery({
    queryKey: computed(() => ['backoffice', 'search', normalized.value]),
    // The signal is forwarded so a superseded request is aborted rather than
    // left racing the one the operator is actually waiting on.
    queryFn: ({ signal }) => backofficeApi.search({ q: normalized.value }, { signal }),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 60 * 1000,
    ...options,
  })
}

/**
 * Single form, read-only, for the backoffice form viewer. Unlike the
 * list queries this returns the full (unwrapped) FormResource so the
 * admin viewer can render the form structure. Kept out of the standard
 * 30s window's placeholder behaviour — a fresh fetch per slug is fine.
 */
export function useBackofficeForm(slug, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'form', unref(slug)]),
    queryFn: () => backofficeApi.form(unref(slug)),
    enabled: computed(() => Boolean(unref(slug))),
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * Clone a customer's form into the acting admin's own workspace. The API
 * always creates the copy as a draft owned by the admin, so the customer's
 * form is never touched. On success we seed the new form into the admin's
 * own forms-list cache so their dashboard shows it immediately.
 */
export function useBackofficeCloneForm(options = {}) {
  const formsListCache = useFormsListCache()

  return useMutation({
    mutationFn: ({ slug, workspaceId, expectedRevision } = {}) =>
      backofficeApi.cloneForm(slug, { workspace_id: workspaceId, expected_revision: expectedRevision }),
    onSuccess: (response) => {
      const clonedForm = response?.new_form
      if (clonedForm?.workspace_id != null) {
        formsListCache.add(clonedForm.workspace_id, clonedForm)
      }
    },
    ...options,
  })
}

/* -------------------------------------------------------------------------
 | Email templates
 |
 | The list, the record, and the catalogue behind the editor's pickers. The
 | catalogue is derived from PHP constants, so it only changes on deploy —
 | caching it for a minute would mean re-fetching it on every navigation for
 | data that is effectively static, hence `Infinity`.
 * ---------------------------------------------------------------------- */

export const useBackofficeEmailTemplates = makeListQuery('email-templates', (params) =>
  backofficeApi.emailTemplates(params),
)

export function useBackofficeEmailTemplate(uuid, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-template', unref(uuid)]),
    queryFn: ({ signal }) => backofficeApi.emailTemplate(unref(uuid), { signal }),
    enabled: computed(() => Boolean(unref(uuid))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailTemplateOptions(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-template-options'],
    queryFn: () => backofficeApi.emailTemplateOptions(),
    staleTime: Infinity,
    ...options,
  })
}

export function useBackofficeEmailTemplateVersions(uuid, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-template-versions', unref(uuid)]),
    queryFn: ({ signal }) => backofficeApi.emailTemplateVersions(unref(uuid), { signal }),
    enabled: computed(() => Boolean(unref(uuid))),
    staleTime: STALE_TIME,
    ...options,
  })
}

/**
 * Every write against a template.
 *
 * One composable rather than six because they all invalidate the same two
 * things — the record and the list — and splitting them would mean six copies
 * of that invalidation, which is how a stale list survives a rename.
 */
export function useBackofficeEmailTemplateMutations() {
  const queryClient = useQueryClient()

  const invalidate = (uuid) => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-templates'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-automation-options'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-broadcast-options'] })
    if (uuid) {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-template', uuid] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-template-versions', uuid] })
    }
  }

  const create = useMutation({
    mutationFn: (payload) => backofficeApi.createEmailTemplate(payload),
    onSuccess: () => invalidate(),
  })

  const update = useMutation({
    mutationFn: ({ uuid, ...payload }) => backofficeApi.updateEmailTemplate(uuid, payload),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  const updateStatus = useMutation({
    mutationFn: ({ uuid, status }) => backofficeApi.updateEmailTemplateStatus(uuid, { status }),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  const remove = useMutation({
    mutationFn: (uuid) => backofficeApi.deleteEmailTemplate(uuid),
    onSuccess: () => invalidate(),
  })

  const rollback = useMutation({
    mutationFn: ({ uuid, version }) => backofficeApi.rollbackEmailTemplate(uuid, { version }),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  // A test send changes the ledger, not the template.
  const sendTest = useMutation({
    mutationFn: ({ uuid, email, locale }) => backofficeApi.testEmailTemplate(uuid, { email, locale }),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails'] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails-summary'] })
    },
  })

  return { create, update, updateStatus, remove, rollback, sendTest }
}

/* -------------------------------------------------------------------------
 | Suppressions
 |
 | The addresses the product will not mail. Writes here change who receives
 | email, so every mutation invalidates the summary counts as well as the list
 | — a tab badge that still says "3" after the third row was removed is the
 | kind of wrong that makes an operator stop trusting the screen.
 * ---------------------------------------------------------------------- */

export const useBackofficeEmailSuppressions = makeListQuery('email-suppressions', (params) =>
  backofficeApi.emailSuppressions(params),
)

export function useBackofficeEmailSuppressionsSummary(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-suppressions-summary'],
    queryFn: ({ signal }) => backofficeApi.emailSuppressionsSummary({ signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailSuppressionMutations() {
  const queryClient = useQueryClient()

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-suppressions'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-suppressions-summary'] })
  }

  const create = useMutation({
    mutationFn: (payload) => backofficeApi.createEmailSuppression(payload),
    onSuccess: invalidate,
  })

  const remove = useMutation({
    mutationFn: (id) => backofficeApi.deleteEmailSuppression(id),
    onSuccess: invalidate,
  })

  const resubscribe = useMutation({
    mutationFn: (email) => backofficeApi.resubscribeEmail({ email }),
    onSuccess: invalidate,
  })

  return { create, remove, resubscribe }
}

/* -------------------------------------------------------------------------
 | Automations
 |
 | The journeys, and what they have in flight. The record query is not shared
 | with the list: `show` carries the per-step funnel, which is several
 | aggregate queries, and paying for it once per row would make the list the
 | most expensive screen in the backoffice.
 |
 | Status is its own mutation for the same reason it is its own endpoint —
 | pausing a journey that is misfiring is the one action taken in a hurry, and
 | it must not require re-submitting the steps.
 * ---------------------------------------------------------------------- */

export const useBackofficeEmailAutomations = makeListQuery('email-automations', (params) =>
  backofficeApi.emailAutomations(params),
)

export function useBackofficeEmailAutomationsSummary(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-automations-summary'],
    queryFn: ({ signal }) => backofficeApi.emailAutomationsSummary({ signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailAutomation(uuid, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-automation', unref(uuid)]),
    queryFn: ({ signal }) => backofficeApi.emailAutomation(unref(uuid), { signal }),
    enabled: computed(() => Boolean(unref(uuid))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailAutomationOptions(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-automation-options'],
    queryFn: () => backofficeApi.emailAutomationOptions(),
    // Unlike triggers, the template list can change in another admin tab.
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailAutomationRuns(uuid, params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-automation-runs', unref(uuid), unref(params)]),
    queryFn: ({ signal }) => backofficeApi.emailAutomationRuns(unref(uuid), unref(params) || {}, { signal }),
    enabled: computed(() => Boolean(unref(uuid))),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailAutomationMutations() {
  const queryClient = useQueryClient()

  const invalidate = (uuid) => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-automations'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-automations-summary'] })
    if (uuid) {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-automation', uuid] })
    }
  }

  const create = useMutation({
    mutationFn: (payload) => backofficeApi.createEmailAutomation(payload),
    onSuccess: () => invalidate(),
  })

  const update = useMutation({
    mutationFn: ({ uuid, payload }) => backofficeApi.updateEmailAutomation(uuid, payload),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  const updateStatus = useMutation({
    mutationFn: ({ uuid, status }) => backofficeApi.updateEmailAutomationStatus(uuid, { status }),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  const remove = useMutation({
    mutationFn: (uuid) => backofficeApi.deleteEmailAutomation(uuid),
    onSuccess: () => invalidate(),
  })

  // Rewinds a failed run to the step it died on and re-arms it. Invalidates the
  // run list as well as the automation, because the row's status changes.
  const retryRun = useMutation({
    mutationFn: ({ uuid, runId }) => backofficeApi.retryEmailAutomationRun(uuid, runId),
    onSuccess: (_data, variables) => {
      invalidate(variables?.uuid)
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-automation-runs', variables?.uuid] })
    },
  })

  const restoreShipped = useMutation({
    mutationFn: (uuid) => backofficeApi.restoreShippedEmailAutomation(uuid),
    onSuccess: (_data, uuid) => invalidate(uuid),
  })

  return { create, update, updateStatus, remove, retryRun, restoreShipped }
}

export function useBackofficeEmailBroadcasts(params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-broadcasts', unref(params)]),
    queryFn: ({ signal }) => backofficeApi.emailBroadcasts(unref(params) || {}, { signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailBroadcastsSummary(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-broadcasts-summary'],
    queryFn: ({ signal }) => backofficeApi.emailBroadcastsSummary({ signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailBroadcast(uuid, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-broadcast', unref(uuid)]),
    queryFn: ({ signal }) => {
      const requested = unref(uuid)
      return backofficeApi.emailBroadcast(requested, { signal }).then(value => readEmailBroadcast(value, requested))
    },
    enabled: computed(() => Boolean(unref(uuid)) && unref(uuid) !== 'new'),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailBroadcastOptions(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'email-broadcast-options'],
    queryFn: ({ signal }) => backofficeApi.emailBroadcastOptions({ signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailBroadcastRecipients(uuid, params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-broadcast-recipients', unref(uuid), unref(params)]),
    queryFn: ({ signal }) =>
      backofficeApi.emailBroadcastRecipients(unref(uuid), unref(params) || {}, { signal }).then(readEmailRecipientPage),
    enabled: computed(() => Boolean(unref(uuid)) && unref(uuid) !== 'new'),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailBroadcastMutations() {
  const queryClient = useQueryClient()

  const invalidate = (uuid) => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-broadcasts'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-broadcasts-summary'] })
    if (uuid) {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-broadcast', uuid] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-broadcast-recipients', uuid] })
    }
  }

  const create = useMutation({
    mutationFn: (payload) => backofficeApi.createEmailBroadcast(payload),
    onSuccess: () => invalidate(),
  })

  const update = useMutation({
    mutationFn: ({ uuid, payload }) => backofficeApi.updateEmailBroadcast(uuid, payload),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  // Schedule, send, pause, resume and stop are one endpoint because they are
  // the same decision made at different times.
  const transition = useMutation({
    retry: false,
    mutationFn: ({ uuid, action, scheduledAt, reviewFingerprint }) =>
      backofficeApi.transitionEmailBroadcast(uuid, {
        action,
        ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
        ...(reviewFingerprint ? { review_fingerprint: reviewFingerprint } : {}),
      }),
    onSuccess: (_data, variables) => {
      invalidate(variables?.uuid)
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails'] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails-summary'] })
    },
  })

  const review = useMutation({
    mutationFn: ({ uuid, action, scheduledAt, signal }) =>
      backofficeApi.reviewEmailBroadcast(uuid, {
        action,
        ...(scheduledAt ? { scheduled_at: scheduledAt } : {}),
      }, { signal }).then(value => readEmailBroadcastReview(value, uuid)),
  })

  const sendTest = useMutation({
    mutationFn: ({ uuid, email }) => backofficeApi.testEmailBroadcast(uuid, { email }),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails'] })
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'emails-summary'] })
    },
  })

  const remove = useMutation({
    mutationFn: (uuid) => backofficeApi.deleteEmailBroadcast(uuid),
    onSuccess: () => invalidate(),
  })

  // Not a query: the answer depends on a filter the user is still editing, so
  // caching it by key would show them the previous audience.
  const preview = useMutation({
    mutationFn: (payload) => backofficeApi.previewEmailAudience(payload),
  })

  return { create, update, transition, sendTest, remove, preview, review }
}

export function useBackofficeEmailSegments(params, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-segments', unref(params)]),
    queryFn: ({ signal }) => backofficeApi.emailSegments(unref(params) || {}, { signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailSegment(uuid, options = {}) {
  return useQuery({
    queryKey: computed(() => ['backoffice', 'email-segment', unref(uuid)]),
    queryFn: ({ signal }) => backofficeApi.emailSegment(unref(uuid), { signal }),
    enabled: computed(() => Boolean(unref(uuid)) && unref(uuid) !== 'new'),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeEmailSegmentMutations() {
  const queryClient = useQueryClient()

  const invalidate = (uuid) => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-segments'] })
    // The composer's segment picker reads from the broadcast options endpoint,
    // which would otherwise keep offering a segment that no longer exists.
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-broadcast-options'] })
    if (uuid) {
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'email-segment', uuid] })
    }
  }

  const create = useMutation({
    mutationFn: (payload) => backofficeApi.createEmailSegment(payload),
    onSuccess: () => invalidate(),
  })

  const update = useMutation({
    mutationFn: ({ uuid, payload }) => backofficeApi.updateEmailSegment(uuid, payload),
    onSuccess: (_data, variables) => invalidate(variables?.uuid),
  })

  const remove = useMutation({
    mutationFn: (uuid) => backofficeApi.deleteEmailSegment(uuid),
    onSuccess: () => invalidate(),
  })

  return { create, update, remove }
}

/* -------------------------------------------------------------------------
 | WhatsApp welcome
 |
 | The settings read carries the health strip (readiness and the 7-day
 | counts), so the strip and the mode switch never disagree about whether
 | the welcome is going out. Every mutation refreshes both the strip and the
 | log: a test send or a retry shows up in the log at once.
 * ---------------------------------------------------------------------- */

export function useBackofficeWhatsappWelcome(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'whatsapp-welcome', 'settings'],
    queryFn: ({ signal }) => backofficeApi.whatsappWelcomeSettings({ signal }),
    staleTime: STALE_TIME,
    ...options,
  })
}

export function useBackofficeWhatsappWelcomeRules(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'whatsapp-welcome', 'rules'],
    queryFn: ({ signal }) => backofficeApi.whatsappWelcomeRules({ signal }),
    select: (response) => response?.data || [],
    staleTime: STALE_TIME,
    ...options,
  })
}

export const useBackofficeWhatsappWelcomeSends = makeListQuery('whatsapp-welcome-sends', (params) =>
  backofficeApi.whatsappWelcomeSends(params),
)

export function useBackofficeWhatsappWelcomeMutations() {
  const queryClient = useQueryClient()

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'whatsapp-welcome'] })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'whatsapp-welcome-sends'] })
  }

  const updateSettings = useMutation({
    mutationFn: (payload) => backofficeApi.updateWhatsappWelcomeSettings(payload),
    onSuccess: invalidate,
  })

  // None of the writes below is replayed after a 5xx or a dropped
  // connection: the first attempt may have landed. A test send is a real,
  // paid WhatsApp message, a replayed create duplicates a rule, and a
  // replayed delete or retry reports a failure for something that worked.
  const saveRule = useMutation({
    mutationFn: ({ id, payload }) => (id
      ? backofficeApi.updateWhatsappWelcomeRule(id, payload)
      : backofficeApi.createWhatsappWelcomeRule(payload)),
    retry: false,
    onSuccess: invalidate,
  })

  const removeRule = useMutation({
    mutationFn: (id) => backofficeApi.deleteWhatsappWelcomeRule(id),
    retry: false,
    onSuccess: invalidate,
  })

  const testRule = useMutation({
    mutationFn: ({ id, phone }) => backofficeApi.testWhatsappWelcomeRule(id, phone ? { phone } : {}),
    retry: false,
    onSettled: invalidate,
  })

  const checkVideo = useMutation({
    mutationFn: (url) => backofficeApi.checkWhatsappWelcomeVideo({ url }),
  })

  const retrySend = useMutation({
    mutationFn: (id) => backofficeApi.retryWhatsappWelcomeSend(id),
    retry: false,
    onSettled: invalidate,
  })

  return { updateSettings, saveRule, removeRule, testRule, checkVideo, retrySend }
}

/**
 * Document Studio's power switch: polled while its page is open, since what
 * runs changes by the minute (the controller's tick, a customer waking it).
 */
export const STUDIO_POWER_POLL_INTERVAL = 15 * 1000

export function useBackofficeStudioPower(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'studio-power'],
    queryFn: ({ signal }) => backofficeApi.studioPower({ signal }),
    select: (response) => response?.data ?? null,
    staleTime: 0,
    refetchInterval: STUDIO_POWER_POLL_INTERVAL,
    refetchIntervalInBackground: false,
    ...options,
  })
}

export function useBackofficeStudioPowerMutation() {
  const queryClient = useQueryClient()

  // Never replayed: the first attempt may have changed production capacity.
  return useMutation({
    mutationFn: (payload) => backofficeApi.updateStudioPower(payload),
    retry: false,
    onSuccess: (response) => {
      // The answer is the new status (with what was applied): shown at once, then read afresh.
      if (response?.data?.mode) queryClient.setQueryData(['backoffice', 'studio-power'], response)
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'studio-power'] })
    },
  })
}

/* -------------------------------------------------------------------------
 | API costs (/admin/costs)
 |
 | The page reads the server's stored checks; the server re-asks only vendors
 | whose last check is older than fifteen minutes, so polling this costs no
 | vendor anything. `summary` is the cheap count behind the tab badge and the
 | overview banner, polled from the console wrapper like the alerts badge.
 | Every write answers with the whole page, so it replaces the cache at once.
 * ---------------------------------------------------------------------- */

export const COSTS_POLL_INTERVAL = 5 * 60 * 1000

export function useBackofficeCosts(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'costs'],
    queryFn: ({ signal }) => backofficeApi.costs({ signal }),
    select: (response) => response?.data ?? null,
    staleTime: STALE_TIME,
    refetchInterval: COSTS_POLL_INTERVAL,
    refetchIntervalInBackground: false,
    ...options,
  })
}

export function useBackofficeCostsSummary(options = {}) {
  return useQuery({
    queryKey: ['backoffice', 'costs-summary'],
    queryFn: ({ signal }) => backofficeApi.costsSummary({ signal }),
    select: (response) => response?.data ?? null,
    staleTime: STALE_TIME,
    refetchInterval: COSTS_POLL_INTERVAL,
    // Decoration: a failed poll must never take a tab down with it.
    retry: 1,
    ...options,
  })
}

export function useBackofficeCostsMutations() {
  const queryClient = useQueryClient()

  const settle = (response) => {
    if (response?.data) queryClient.setQueryData(['backoffice', 'costs'], { data: response.data })
    queryClient.invalidateQueries({ queryKey: ['backoffice', 'costs-summary'] })
  }

  // None is replayed: a refresh asks every vendor (Cost Explorer bills per
  // request), and a replayed top-up would count the money twice.
  const refresh = useMutation({
    mutationFn: () => backofficeApi.refreshCosts(),
    retry: false,
    onSuccess: settle,
  })

  const saveThresholds = useMutation({
    mutationFn: ({ provider, thresholds }) => backofficeApi.updateCostThresholds(provider, { thresholds }),
    retry: false,
    onSuccess: settle,
  })

  const recordBalance = useMutation({
    mutationFn: ({ provider, mode, amount }) => backofficeApi.recordCostBalance(provider, { mode, amount }),
    retry: false,
    onSuccess: settle,
  })

  return { refresh, saveThresholds, recordBalance }
}
