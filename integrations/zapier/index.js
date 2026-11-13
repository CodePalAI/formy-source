'use strict';

const authentication = require('./src/authentication');
const { befores, afters } = require('./src/middleware');
const formList = require('./src/triggers/form_list');
const newFormSubmission = require('./src/triggers/new_form_submission');
const workspaceList = require('./src/triggers/workspace_list');
const findForm = require('./src/searches/find_form');
const sendDocumentForSignature = require('./src/creates/send_document_for_signature');

module.exports = {
  version: require('./package.json').version,
  platformVersion: require('zapier-platform-core').version,

  authentication,

  beforeRequest: [...befores],

  afterResponse: [...afters],

  // Empty values are dropped by the action itself, which needs to know which
  // answer fields were left for the signer (check D028).
  flags: { cleanInputData: false },

  triggers: {
    [workspaceList.key]: workspaceList,
    [formList.key]: formList,
    [newFormSubmission.key]: newFormSubmission,
  },

  searches: {
    [findForm.key]: findForm,
  },

  creates: {
    [sendDocumentForSignature.key]: sendDocumentForSignature,
  },
};
