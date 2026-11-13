'use strict';

const { external } = require('../api');
const { describeFailure } = require('../errors');
const { formField, listFormFields, workspaceField } = require('../fields');

/**
 * New Form Submission: an instant (REST hook) trigger.
 *
 * Switching a Zap on subscribes Zapier's hook URL to the form; Formy keeps it
 * as an ordinary Zapier integration on that form - visible, pausable and
 * deletable in Formy - and POSTs each new response to it. Edited responses are
 * not sent: the trigger promises a new submission, and Zapier does not
 * de-duplicate hooks.
 *
 * The sample the Zap editor maps against (`performList`) comes from the same
 * code as a real delivery: Formy's newest completed response, or generated
 * answers before the form has any.
 */

const SUBSCRIPTION = external('/zapier/webhook');

// Hooks are not de-duplicated, but every record still needs an `id`. A real
// response has one; generated sample answers do not.
const withId = (submission, formId) => ({
  id:
    submission.submission_id !== undefined && submission.submission_id !== null
      ? submission.submission_id
      : `sample-${formId}`,
  ...submission,
});

const performSubscribe = async (z, bundle) => {
  const response = await z.request({
    url: SUBSCRIPTION,
    method: 'POST',
    body: { form_id: bundle.inputData.form_id, hookUrl: bundle.targetUrl },
  });
  const subscription = response.data || {};

  // Read back by performUnsubscribe, after the Zap's own settings may be gone.
  return {
    id: subscription.id,
    form_id: subscription.form_id !== undefined ? subscription.form_id : bundle.inputData.form_id,
    hookUrl: bundle.targetUrl,
  };
};

const performUnsubscribe = async (z, bundle) => {
  const subscription = bundle.subscribeData || {};
  const response = await z.request({
    url: SUBSCRIPTION,
    method: 'DELETE',
    // Query parameters rather than a body: proxies treat a DELETE body
    // inconsistently, and Formy reads both the same way.
    params: {
      form_id: subscription.form_id !== undefined ? subscription.form_id : bundle.inputData.form_id,
      hookUrl: subscription.hookUrl || bundle.targetUrl,
    },
    skipThrowForStatus: true,
  });

  // Nothing left to remove: the form was deleted, or someone removed the
  // integration in Formy. Switching the Zap off must still succeed.
  if (response.status === 404 || response.status === 422) {
    return { removed: 0 };
  }

  if (response.status >= 400) {
    throw describeFailure(response, z);
  }

  return response.data || { removed: 0 };
};

const perform = (z, bundle) => {
  const delivery = bundle.cleanedRequest;

  // Formy posts one response per request. Anything else reaching the hook URL
  // is not a delivery and must not run the Zap.
  if (!delivery || typeof delivery !== 'object' || delivery.form_id === undefined) {
    return [];
  }

  return [withId(delivery, delivery.form_id)];
};

const performList = async (z, bundle) => {
  const response = await z.request({
    url: external('/zapier/submissions/recent'),
    params: { form_id: bundle.inputData.form_id },
  });
  const samples = Array.isArray(response.data) ? response.data : [];

  return samples.map((submission) => withId(submission, bundle.inputData.form_id));
};

/**
 * Labels each answer by its field's name. A delivery keys answers by field id
 * (`data.<field id>.value`), and an id says nothing to someone mapping it.
 * Labels are a convenience: without them the answers still map.
 */
const answerOutputFields = async (z, bundle) => {
  if (!bundle.inputData.form_id) {
    return [];
  }

  try {
    const fields = await listFormFields(z, bundle.inputData.form_id);

    return fields
      .filter((field) => field && field.id)
      .map((field) => ({
        key: `data__${field.id}__value`,
        label: field.name || field.id,
      }));
  } catch (error) {
    return [];
  }
};

module.exports = {
  key: 'new_form_submission',
  noun: 'Submission',
  display: {
    label: 'New Form Submission',
    description: 'Triggers when a form receives a new submission.',
  },
  operation: {
    type: 'hook',
    inputFields: [
      workspaceField(),
      formField({
        helpText:
          'Each new submission to this form starts the Zap. Edits to submissions that already exist do not.',
      }),
    ],
    performSubscribe,
    performUnsubscribe,
    perform,
    performList,
    // Keys every account's submissions carry. Answers are per form, so they
    // come from the live sample and the labels above, not from here.
    sample: {
      id: 1234,
      submission_id: 1234,
      form_id: 42,
      form_title: 'Contact us',
      form_slug: 'contact-us',
    },
    outputFields: [
      { key: 'id', label: 'Submission ID' },
      { key: 'submission_id', label: 'Formy Submission ID' },
      { key: 'form_id', label: 'Form ID', type: 'integer' },
      { key: 'form_title', label: 'Form Title' },
      { key: 'form_slug', label: 'Form Slug' },
      { key: 'edit_link', label: 'Edit Link' },
      { key: 'pdf_url', label: 'PDF URL' },
      answerOutputFields,
    ],
  },
};
