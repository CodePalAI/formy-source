import { apiService } from './base'

/*
 * CashCow (קאש קאו) App Market: the calls made by ordinary signed-in Formy
 * pages — the connect popup and the workspace settings tab.
 *
 * The settings page CashCow frames (/cashcow/app) has no Formy user and
 * speaks with a store session instead; its client lives in
 * lib/cashcow/store-api.js.
 */

export const cashcowLinkApi = {
  preview: (state) => apiService.get(`/cashcow/link-requests/${encodeURIComponent(state)}`),
  approve: (state, workspaceId) => apiService.post(
    `/cashcow/link-requests/${encodeURIComponent(state)}/approve`,
    { workspace_id: workspaceId },
  ),
}

export const cashcowWorkspaceApi = {
  list: (workspaceId) => apiService.get(`/open/workspaces/${workspaceId}/cashcow-stores`),
  disconnect: (workspaceId, storeId) => apiService.delete(`/open/workspaces/${workspaceId}/cashcow-stores/${storeId}`),
}
