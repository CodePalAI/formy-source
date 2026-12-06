import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

/*
 * CashCow (קאש קאו) App Market: the calls made by ordinary signed-in Formy
 * pages — the connect popup and the workspace settings tab.
 *
 * The settings page CashCow frames (/cashcow/app) has no Formy user and
 * speaks with a store session instead; its client lives in
 * lib/cashcow/store-api.js.
 */

export const cashcowLinkApi = rejectingThrows({
  preview: (state) => apiService.get(`/cashcow/link-requests/${pathSegment(state)}`),
  approve: (state, workspaceId) => apiService.post(
    `/cashcow/link-requests/${pathSegment(state)}/approve`,
    { workspace_id: workspaceId },
  ),
})

export const cashcowWorkspaceApi = rejectingThrows({
  list: (workspaceId) => apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/cashcow-stores`),
  disconnect: (workspaceId, storeId) => apiService.delete(`/open/workspaces/${pathSegment(workspaceId)}/cashcow-stores/${pathSegment(storeId)}`),
})
