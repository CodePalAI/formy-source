'use strict';

const { external } = require('../api');

/**
 * Hidden: the source of the "Workspace" dropdown in every step.
 */
module.exports = {
  key: 'workspace_list',
  noun: 'Workspace',
  display: {
    label: 'List Workspaces',
    description: 'Triggers when Zapier lists your Formy workspaces for a dropdown.',
    hidden: true,
  },
  operation: {
    perform: async (z) => {
      const response = await z.request({ url: external('/workspaces') });
      const workspaces = Array.isArray(response.data) ? response.data : [];

      return workspaces.map((workspace) => ({ id: workspace.id, name: workspace.name }));
    },
    sample: { id: 7, name: 'My workspace' },
    outputFields: [
      { key: 'id', label: 'Workspace ID', type: 'integer' },
      { key: 'name', label: 'Workspace Name' },
    ],
  },
};
