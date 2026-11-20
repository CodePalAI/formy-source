export function readEmailLedger(payload) {
  if (!Array.isArray(payload?.data) || !Number.isInteger(payload?.meta?.total) || payload.meta.total < 0) {
    throw new Error('The email log response is incomplete.')
  }
  return payload
}

export function readEmailMessage(payload, expectedUuid) {
  if (payload?.uuid !== expectedUuid || typeof payload?.to_email !== 'string' || typeof payload?.status !== 'string' || !Array.isArray(payload?.events)) {
    throw new Error('The email detail response does not match the requested message.')
  }
  return payload
}

export function readEmailSummary(payload) {
  if (!payload?.counts || !payload?.rates || !payload?.engagement || !Array.isArray(payload?.top_templates)) {
    throw new Error('The email delivery summary is incomplete.')
  }
  return payload
}
