import { apiService } from './base'

export const supportApi = {
  create: (data) => apiService.post('/support/contact', data, { retry: 0, timeout: 15000 }),
}
