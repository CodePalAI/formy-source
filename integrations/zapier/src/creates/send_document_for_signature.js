'use strict';

const { external, openForm } = require('../api');
const { answerFields, collectAnswers } = require('../answers');
const { formField, workspaceField } = require('../fields');

/**
 * Send Document for Signature: one document, with the values the Zap maps
 * already filled in, to one person by email.
 *
 * Two requests, as in Formy's Make app. Formy refuses a signing request that
 * does not name the version of the document it was prepared against (428) or
 * names an older one (412), so the action first reads the form's current
 * `definition_revision` and sends it. If someone saves the form between the two
 * requests, the step stops with a message and nothing is sent; it is not
 * retried behind the user's back.
 */

const perform = async (z, bundle) => {
  const formId = bundle.inputData.form_id;

  const formResponse = await z.request({ url: openForm(formId) });
  const form = formResponse.data || {};

  const response = await z.request({
    url: external(`/forms/${encodeURIComponent(formId)}/signing-requests`),
    method: 'POST',
    body: {
      expected_form_revision: form.definition_revision,
      email: String(bundle.inputData.email || '').trim(),
      data: collectAnswers(bundle),
    },
  });
  const result = response.data || {};

  return {
    id: result.id,
    status: result.status,
    email: result.email,
    form_id: result.form_id !== undefined ? result.form_id : form.id,
    form_title: form.title,
    form_slug: result.form_slug || form.slug,
    submissions_url: form.submissions_url,
    data: result.data || {},
  };
};

module.exports = {
  key: 'send_document_for_signature',
  noun: 'Document',
  display: {
    label: 'Send Document for Signature',
    description:
      'Sends a form to one person to sign, with the values you map already filled in.',
  },
  operation: {
    inputFields: [
      workspaceField(),
      formField({
        search: 'find_form.id',
        helpText:
          "The form needs a signing round in Formy with a step that takes its recipient from an email field: Formy writes the signer email below into that field. A step with a fixed address goes to that address instead. [About signing requests](https://formy.co.il/developers/signing-requests)",
      }),
      {
        key: 'email',
        label: 'Signer email',
        type: 'string',
        required: true,
        helpText: 'Formy emails the signing link to this address.',
      },
      answerFields,
    ],
    perform,
    sample: {
      id: 1337,
      status: 'in_progress',
      email: 'dana@example.com',
      form_id: 42,
      form_title: 'Service agreement',
      form_slug: 'service-agreement',
      submissions_url: 'https://formy.co.il/forms/service-agreement/show/submissions',
    },
    outputFields: [
      { key: 'id', label: 'Submission ID', type: 'integer' },
      { key: 'status', label: 'Signing Status' },
      { key: 'email', label: 'Signer Email' },
      { key: 'form_id', label: 'Form ID', type: 'integer' },
      { key: 'form_title', label: 'Form Title' },
      { key: 'form_slug', label: 'Form Slug' },
      { key: 'submissions_url', label: 'Responses Page URL' },
    ],
  },
};

