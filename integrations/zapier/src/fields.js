'use strict';

const { external, formFieldsUrl } = require('./api');

/**
 * Input fields and lookups shared by the trigger, the search and the action.
 */

const workspaceField = () => ({
  key: 'workspace_id',
  label: 'Workspace',
  required: true,
  dynamic: 'workspace_list.id.name',
  altersDynamicFields: true,
});

const formField = (extra = {}) => ({
  key: 'form_id',
  label: 'Form',
  required: true,
  // The label reads "Title (slug)": two forms with the same title are
  // otherwise indistinguishable in the dropdown.
  dynamic: 'form_list.id.label',
  altersDynamicFields: true,
  ...extra,
});

const listForms = async (z, workspaceId) => {
  const response = await z.request({
    url: external('/forms'),
    params: { workspace_id: workspaceId },
  });

  return Array.isArray(response.data) ? response.data : [];
};

/**
 * A form's answerable fields: `{id, name, type, required, hidden}`, layout
 * blocks already removed by Formy.
 */
const listFormFields = async (z, formId) => {
  const response = await z.request({ url: formFieldsUrl(formId) });

  return Array.isArray(response.data) ? response.data : [];
};

module.exports = { formField, listFormFields, listForms, workspaceField };
