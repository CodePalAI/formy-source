import { uploadsApi } from "~/api/uploads"

function storeLocalFile(file, context, requestOptions) {
  const formData = new FormData()
  formData.append("file", file)
  if (context) {
    formData.append("field_id", context.fieldId)
    formData.append("answers", JSON.stringify(context.answers))
    return uploadsApi.uploadFormFile(context.formSlug, formData, requestOptions, context.submissionId)
  }
  return uploadsApi.uploadFile(formData, requestOptions)
}

export const storeFile = async (file, options = {}) => {
  // Snapshot before the first request: switching forms while S3 is uploading
  // must not complete the upload against a different form or field.
  const context = options.context ? {
    formSlug: options.context.formSlug,
    fieldId: options.context.fieldId,
    submissionId: options.context.submissionId ?? null,
    answers: JSON.parse(JSON.stringify(options.context.answers ?? {})),
  } : null
  if (context && (!context.formSlug || !context.fieldId)) {
    throw new Error("A form upload requires a form slug and a field ID.")
  }
  if (context && Object.prototype.hasOwnProperty.call(options.context, 'submissionId') && !/^[1-9]\d*$/.test(String(context.submissionId))) {
    throw new Error("An owner-edit upload requires an existing submission ID.")
  }
  const fileName = file.name
  const extension = fileName.split(".").pop()
  const requestOptions = { ...options.options, headers: { ...options.headers } }
  const withExtension = response => ({ ...response, extension })

  if (useFeatureFlag('storage.local')) {
    return storeLocalFile(file, context, requestOptions).then(withExtension)
  }

  const data = {
    ...options.data,
    file_name: fileName,
    file_size: file.size,
    bucket: options.bucket || "",
    content_type: options.contentType || file.type,
    visibility: options.visibility || "private",
    ...(context ? { field_id: context.fieldId, answers: context.answers } : {}),
  }
  const signedUpload = context
    ? uploadsApi.getFormSignedStorageUrl(context.formSlug, data, requestOptions, context.submissionId)
    : uploadsApi.getSignedStorageUrl(data, requestOptions)

  return signedUpload.then(response => {
    const body = new FormData()
    Object.entries(response.inputs).forEach(([key, value]) => body.append(key, value))
    body.append("file", file)

    return $fetch(response.url, {
      method: "POST",
      body,
      ...(requestOptions.signal ? { signal: requestOptions.signal } : {}),
    }).then(() => {
      const completion = {
        uuid: response.uuid,
        file_name: fileName,
        upload_token: response.upload_token,
        ...(context ? { field_id: context.fieldId, answers: context.answers } : {}),
      }
      return context
        ? uploadsApi.completeFormUpload(context.formSlug, completion, requestOptions, context.submissionId)
        : uploadsApi.completeUpload(completion, requestOptions)
    })
  }).then(withExtension)
}
