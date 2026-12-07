/**
 * Shared map from a submission field type to the cell component that renders
 * its value. Used by both the desktop table (`OpenTable.vue`) and the mobile
 * card list (`SubmissionCards.vue`) so a value is drawn identically on every
 * breakpoint.
 */

import OpenText from "./components/OpenText.vue"
import OpenRichText from "./components/OpenRichText.vue"
import OpenUrl from "./components/OpenUrl.vue"
import OpenSelect from "./components/OpenSelect.vue"
import OpenMatrix from "./components/OpenMatrix.vue"
import OpenDate from "./components/OpenDate.vue"
import OpenFile from "./components/OpenFile.vue"
import OpenCheckbox from "./components/OpenCheckbox.vue"
import OpenPayment from "./components/OpenPayment.vue"
import OpenPaymentStatus from "./components/OpenPaymentStatus.vue"
import OpenSubmissionStatus from "./components/OpenSubmissionStatus.vue"
import OpenComputed from "./components/OpenComputed.vue"
import OpenSigningStatus from "./components/OpenSigningStatus.vue"
import OpenRepeater from "./components/OpenRepeater.vue"
import { resolveFormLanguage } from "~/lib/forms/form-language.js"
import { paymentOf } from "~/lib/forms/payments/owner-payment.js"
import { isProviderPaymentBlock } from "~/lib/forms/payments/resolvePaymentAmount.js"

export const submissionFieldComponents = {
  text: OpenText,
  rich_text: OpenRichText,
  number: OpenText,
  rating: OpenText,
  scale: OpenText,
  slider: OpenText,
  select: OpenSelect,
  matrix: OpenMatrix,
  multi_select: OpenSelect,
  date: OpenDate,
  files: OpenFile,
  checkbox: OpenCheckbox,
  url: OpenUrl,
  email: OpenText,
  phone_number: OpenText,
  signature: OpenFile,
  payment: OpenPayment,
  barcode: OpenText,
  status: OpenSubmissionStatus,
  ip_address: OpenText,
  computed: OpenComputed,
  signing_status: OpenSigningStatus,
  repeater: OpenRepeater,
}

/**
 * Per-type props that only some cell components accept. Kept out of the shared
 * binding so the others don't get stray attributes on their root element.
 */
export const extraCellProps = (column, submission, form) => {
  // A computed duration is worded ("יומיים, שעתיים ו-30 דקות"), so the cell has
  // to be told which language the form is authored in — otherwise every
  // workspace reads Hebrew regardless of the form.
  if (column?.type === 'computed') return { locale: resolveFormLanguage(form) }

  // A group answer is keyed by child field id, and those ids mean nothing
  // without the definition that named them. The response carries the
  // definitions it was collected under, so the cell needs the row itself.
  if (column?.type === 'repeater') return { submission }

  // A provider payment block collects no answer. Its cell shows the payment
  // the server verified, which the row carries beside the answers.
  if (isProviderPaymentBlock(column)) return { payment: paymentOf(submission) }

  // File / signature cells open a preview modal, which needs the form (to
  // re-mint expired signed URLs) and the submission row (for the details).
  if (!columnCarriesUploads(column)) return {}

  return { form, submission }
}

/**
 * Whether a column holds uploaded files rather than a plain value.
 *
 * A `url` field with `file_upload` collects a file: its answer is a list of
 * stored file names, delivered by the API as `{ file_url, file_name }` just
 * like a `files` answer. Rendered as a plain url it became an `<a href>`
 * pointing at a bare file name — a link to nowhere, and the only copy of a
 * respondent's upload the form owner could see.
 *
 * Mirrors `SubmissionFilePathService::carriesUploads()` on the API side.
 */
export const columnCarriesUploads = (column) =>
  ['files', 'signature'].includes(column?.type)
    || (column?.type === 'url' && Boolean(column?.file_upload))

/**
 * The cell component for a column. Prefer this over indexing the map by type:
 * one field type renders two different ways depending on what it collects.
 */
export const resolveSubmissionFieldComponent = (column) => {
  if (columnCarriesUploads(column)) return OpenFile
  if (isProviderPaymentBlock(column)) return OpenPaymentStatus

  return submissionFieldComponents[column?.type] || submissionFieldComponents.text
}
