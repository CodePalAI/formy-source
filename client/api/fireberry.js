import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

/*
 * Formy for Fireberry: the calls an ordinary Formy page makes — the popup
 * that approves linking a Fireberry organization to a workspace, and the
 * one-time sign-in a component hands to formy.co.il ("edit in Formy").
 *
 * The components inside Fireberry never use this client: they speak with a
 * Fireberry session from their own origins (integrations/fireberry).
 */

/** The message the popup posts to the Fireberry component that opened it. */
export const FIREBERRY_APPROVED_MESSAGE = 'formy:fireberry:approved'

export const fireberryLinkApi = rejectingThrows({
  preview: (state) => apiService.get(`/fireberry/v1/link-requests/${pathSegment(state)}`),
  approve: (state, workspaceId) => apiService.post(
    `/fireberry/v1/link-requests/${pathSegment(state)}/approve`,
    { workspace_id: workspaceId },
  ),
})

export const fireberryHandoffApi = rejectingThrows({
  exchange: (token) => apiService.post('/auth/handoff/exchange', { token }),
})
