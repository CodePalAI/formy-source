import { PAYMENT_ROW_KEY } from './payments/owner-payment.js'
import { REPEATER_SNAPSHOT_KEY, REPEATER_SNAPSHOT_ROW_KEY } from './repeaterAnswer.js'
import { attachSubmissionVersion } from './submission-revision.js'

export function toSubmissionRow(record) {
  const row = {
    ...record?.data,
    is_signed: record?.is_signed === true,
    ...(record?.signing ? { signing_status: record.signing } : {}),
    ...(record?.payment ? { [PAYMENT_ROW_KEY]: record.payment } : {}),
  }
  const repeaters = record?.meta?.[REPEATER_SNAPSHOT_KEY]
  if (repeaters) row[REPEATER_SNAPSHOT_ROW_KEY] = repeaters
  return attachSubmissionVersion(row, record)
}
