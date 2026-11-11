'use strict';

/* globals describe, expect, it */

const { App, HEBREW, appTester, bundleWith, errorOf, formy, nock } = require('./helpers');

describe('authentication', () => {
  it('accepts a valid token and labels the connection with its owner', async () => {
    formy().get('/api/external/validate').reply(200, { name: 'Dana Cohen', email: 'dana@example.com' });

    const owner = await appTester(App.authentication.test, bundleWith());

    expect(owner).toEqual({ name: 'Dana Cohen', email: 'dana@example.com' });
    expect(App.authentication.connectionLabel).toBe('{{name}} ({{email}})');
  });

  it('explains a token Formy does not accept, in English', async () => {
    formy().get('/api/external/validate').reply(401, { message: 'לא מאומת.' });

    const error = await errorOf(appTester(App.authentication.test, bundleWith()));

    expect(error.message).toContain('Formy did not accept this API token');
    expect(error.message).not.toMatch(HEBREW);
  });

  it('reports a server failure during the test as one', async () => {
    formy().get('/api/external/validate').reply(503, {});

    const error = await errorOf(appTester(App.authentication.test, bundleWith()));

    expect(error.message).toContain('problem on its side');
  });

  it('never sends the token to a host other than Formy', async () => {
    nock('https://example.com', { badheaders: ['authorization'] }).get('/elsewhere').reply(200, {});

    const status = await appTester(
      async (z) => (await z.request({ url: 'https://example.com/elsewhere' })).status,
      bundleWith(),
    );

    expect(status).toBe(200);
  });

  it('asks for the token only in the connection, and links to where it is made', () => {
    const [field] = App.authentication.fields;

    expect(App.authentication.fields).toHaveLength(1);
    expect(field).toMatchObject({ key: 'api_key', type: 'password', required: true });
    expect(field.helpText).toMatch(/\[[^\]]+\]\(https:\/\/formy\.co\.il\/developers\/api#tokens\)/);
    expect(field.helpText).toContain('manage-integrations');
  });
});
