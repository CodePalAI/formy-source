'use strict';

const { listForms } = require('../fields');

/**
 * Hidden: the source of the "Form" dropdown, for the workspace chosen above it.
 */
module.exports = {
  key: 'form_list',
  noun: 'Form',
  display: {
    label: 'List Forms',
    description: 'Triggers when Zapier lists the forms of a Formy workspace for a dropdown.',
    hidden: true,
  },
  operation: {
    perform: async (z, bundle) => {
      if (!bundle.inputData.workspace_id) {
        return [];
      }

      const forms = await listForms(z, bundle.inputData.workspace_id);

      return forms.map((form) => ({ id: form.id, name: form.name, label: form.label }));
    },
    sample: { id: 42, name: 'Contact us', label: 'Contact us (contact-us)' },
    outputFields: [
      { key: 'id', label: 'Form ID', type: 'integer' },
      { key: 'name', label: 'Form Title' },
      { key: 'label', label: 'Form Title and Slug' },
    ],
  },
};
