import { apiService } from './base'

function formUploadPath(slug, submissionId) {
  return submissionId == null
    ? `/forms/${encodeURIComponent(slug)}`
    : `/open/forms/${encodeURIComponent(slug)}/submissions/${encodeURIComponent(submissionId)}`
}

export const uploadsApi = {
  // File upload operations
  uploadFile: (data, options) => apiService.post('/upload-file', data, options),
  uploadFormFile: (slug, data, options, submissionId = null) => apiService.post(`${formUploadPath(slug, submissionId)}/upload-file`, data, options),
  
  // Size-bounded direct-to-S3 uploads
  getSignedStorageUrl: (data, options) => apiService.post('/vapor/signed-storage-url', data, options),
  getFormSignedStorageUrl: (slug, data, options, submissionId = null) => apiService.post(`${formUploadPath(slug, submissionId)}/signed-storage-url`, data, options),
  completeUpload: (data, options) => apiService.post('/uploads/complete', data, options),
  completeFormUpload: (slug, data, options, submissionId = null) => apiService.post(`${formUploadPath(slug, submissionId)}/uploads/complete`, data, options),
}