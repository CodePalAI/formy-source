'use strict';

const { external } = require('./api');
const { ABILITIES, TOKEN_DOCS, describeFailure } = require('./errors');

/**
 * Connects a Formy account with a personal access token.
 *
 * `GET /external/validate` needs no ability, so the test proves the token is
 * real and names its owner for the connection label. A token that connects but
 * lacks an ability fails later, in the step that needs it, with a message that
 * names the abilities.
 */
const test = async (z) => {
  const response = await z.request({
    url: external('/validate'),
    skipThrowForStatus: true,
  });

  if (response.status === 401) {
    throw new z.errors.Error(
      'Formy did not accept this API token. Check that it was copied in full and has not been deleted.',
      'AuthenticationError',
      401,
    );
  }

  if (response.status >= 400) {
    throw describeFailure(response, z);
  }

  return response.data;
};

module.exports = {
  type: 'custom',
  fields: [
    {
      key: 'api_key',
      label: 'API token',
      type: 'password',
      required: true,
      helpText: `In Formy, open your account settings and the API tab, and create a token ([step by step](${TOKEN_DOCS})). Keep the abilities ${ABILITIES}: a new token has all of them unless you untick some.`,
    },
  ],
  test,
  // The test returns `{name, email}` of the token's owner.
  connectionLabel: '{{name}} ({{email}})',
};
