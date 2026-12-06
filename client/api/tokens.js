import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

const BASE_PATH = '/settings/tokens'

export const tokensApi = rejectingThrows({
  // Token operations
  list: (options) => apiService.get(BASE_PATH, options),
  create: (data) => apiService.post(BASE_PATH, data),
  delete: (tokenId) => apiService.delete(`${BASE_PATH}/${pathSegment(tokenId)}`)
})