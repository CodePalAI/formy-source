'use strict';

const { isFormyUrl } = require('./api');
const { describeFailure } = require('./errors');

/**
 * Sends the user's Formy API token with every request to Formy - and only to
 * Formy, so a request this app ever makes elsewhere cannot carry it out.
 */
const includeToken = (request, z, bundle) => {
  request.headers = request.headers || {};
  request.headers.Accept = 'application/json';

  if (!isFormyUrl(request.url)) {
    return request;
  }

  const token = bundle.authData && bundle.authData.api_key;
  if (token) {
    request.headers.Authorization = `Bearer ${String(token).trim()}`;
  }

  // Zapier answers a 429 with its own generic message before this app's
  // middleware runs. Formy's 429s say which limit was reached and for how
  // long, so they are explained below instead; the retry delay is the same.
  request.throwForThrottlingEarly = false;

  return request;
};

/**
 * Turns Formy's refusals into English errors a Zap author can act on.
 *
 * A request that opts out with `skipThrowForStatus` handles its own failures,
 * the way the connection test and the unsubscribe call do.
 */
const explainFailures = (response, z) => {
  if (response.skipThrowForStatus || response.status < 400) {
    return response;
  }

  throw describeFailure(response, z);
};

module.exports = {
  befores: [includeToken],
  afters: [explainFailures],
};
