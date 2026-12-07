'use strict';

/* globals afterEach, beforeAll, afterAll, expect */

const nock = require('nock');
const zapier = require('zapier-platform-core');

const App = require('../index');

const appTester = zapier.createAppTester(App);

const FORMY = 'https://formy.co.il';
const TOKEN = '12|zapier-test-token';

const bundleWith = (inputData = {}, extra = {}) => ({
  authData: { api_key: TOKEN },
  inputData,
  ...extra,
});

// Formy's API, answering only requests that carry the token the way the app
// sends it.
const formy = () =>
  nock(FORMY, {
    reqheaders: {
      authorization: `Bearer ${TOKEN}`,
      accept: 'application/json',
    },
  });

/**
 * The parsed `{message, code, status}` of a `z.errors.Error`, or the message
 * of any other error.
 */
const errorOf = async (promise) => {
  try {
    await promise;
  } catch (error) {
    let parsed = null;
    try {
      parsed = JSON.parse(error.message);
    } catch (notJson) {
      parsed = null;
    }

    return {
      name: error.name,
      message: parsed && parsed.message !== undefined ? parsed.message : error.message,
      code: parsed ? parsed.code : undefined,
      status: parsed ? parsed.status : undefined,
      delay: parsed ? parsed.delay : undefined,
    };
  }

  throw new Error('Expected the call to fail');
};

const HEBREW = /[\u0590-\u05FF]/;

beforeAll(() => {
  nock.disableNetConnect();
});

afterEach(() => {
  const pending = nock.pendingMocks();
  nock.cleanAll();
  expect(pending).toEqual([]);
});

afterAll(() => {
  nock.enableNetConnect();
});

module.exports = { App, FORMY, HEBREW, TOKEN, appTester, bundleWith, errorOf, formy, nock };
