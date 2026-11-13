'use strict';

const { listForms, workspaceField } = require('../fields');

/**
 * Find Form: the forms of a workspace whose title matches.
 *
 * Formy lists a workspace's forms in one response, so the match happens here:
 * exact titles first, then titles that contain the text, ignoring case and
 * surrounding spaces. Finding nothing is an empty result, not an error.
 */

const normalise = (value) =>
  String(value === undefined || value === null ? '' : value)
    .normalize('NFC')
    .trim()
    .toLocaleLowerCase();

const toForm = (form) => ({
  id: form.id,
  name: form.name,
  slug: form.slug,
  visibility: form.visibility,
  url: form.url,
});

const perform = async (z, bundle) => {
  const wanted = normalise(bundle.inputData.title);
  if (wanted === '') {
    return [];
  }

  const forms = await listForms(z, bundle.inputData.workspace_id);
  const exact = forms.filter((form) => normalise(form.name) === wanted);
  const partial = forms.filter((form) => {
    const title = normalise(form.name);

    return title !== wanted && title.includes(wanted);
  });

  return [...exact, ...partial].map(toForm);
};

module.exports = {
  key: 'find_form',
  noun: 'Form',
  display: {
    label: 'Find Form',
    description: 'Finds a form in a workspace by its title.',
  },
  operation: {
    inputFields: [
      workspaceField(),
      {
        key: 'title',
        label: 'Form title',
        required: true,
        helpText:
          'Matches the whole title first, then titles that contain this text. Capital letters and surrounding spaces are ignored.',
      },
    ],
    perform,
    sample: {
      id: 42,
      name: 'Service agreement',
      slug: 'service-agreement',
      visibility: 'public',
      url: 'https://formy.co.il/forms/service-agreement',
    },
    outputFields: [
      { key: 'id', label: 'Form ID', type: 'integer' },
      { key: 'name', label: 'Form Title' },
      { key: 'slug', label: 'Form Slug' },
      { key: 'visibility', label: 'Visibility' },
      { key: 'url', label: 'Form URL' },
    ],
  },
};
