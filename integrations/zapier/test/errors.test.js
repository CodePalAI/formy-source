'use strict';

/* globals describe, expect, it */

const { HEBREW, appTester, bundleWith, errorOf, formy } = require('./helpers');

// Any request to Formy goes through the same middleware, so these drive it
// with an ad hoc call and read the error it raises.
const failWith = (status, body, headers = {}) => {
  formy().get('/api/external/forms').query(true).reply(status, body, headers);

  return errorOf(
    appTester(
      (z) => z.request({ url: 'https://formy.co.il/api/external/forms', params: { workspace_id: 1 } }),
      bundleWith(),
    ),
  );
};

describe("Formy's refusals, in English", () => {
  it('asks to reconnect when the token stops working, which pauses the Zap', async () => {
    const error = await failWith(401, { message: 'לא מאומת.' });

    expect(error.name).toBe('ExpiredAuthError');
    expect(error.message).toContain('Reconnect Formy with a new token');
  });

  it('tells a used-up signed-document allowance apart from a missing ability', async () => {
    const allowance = await failWith(403, {
      type: 'plan_limit',
      code: 'signed_submissions',
      message: 'הגעתם למכסה.',
    });
    const ability = await failWith(403, { message: 'Invalid ability provided.' });

    expect(allowance.message).toContain('signed-document allowance');
    expect(ability.message).toContain('workspaces-read, forms-read, forms-write and manage-integrations');
  });

  it('tells an account the app is not open to apart from a missing form', async () => {
    const unavailable = await failWith(404, {
      type: 'integration_unavailable',
      integration_id: 'zapier',
      message: 'האפליקציה עדיין לא פתוחה.',
    });
    const missing = await failWith(404, { message: 'Not Found' });

    expect(unavailable.message).toContain('not available for this Formy account yet');
    expect(missing.message).toContain('could not find that form');
  });

  it('explains each refusal of a signing request by its code', async () => {
    const changed = await failWith(412, { code: 'form_revision_conflict', message: 'הטופס השתנה.' });
    const unversioned = await failWith(428, { code: 'form_revision_required', message: 'חסרה גרסה.' });
    const noRound = await failWith(422, { code: 'no_recipient_step', message: 'אין סבב חתימות.' });
    const nowhere = await failWith(422, { code: 'routes_nowhere', message: 'לא מנותב.' });

    expect(changed.message).toBe(
      'The document changed in Formy while it was being sent, so nothing was sent. Run this step again.',
    );
    expect(unversioned.message).toContain('did not receive the version');
    expect(noRound.message).toContain('has no signing round');
    expect(nowhere.message).toContain('Check every step of the signing round');
  });

  it('names the values Formy rejected, by field', async () => {
    const email = await failWith(422, { message: 'x', errors: { email: ['כתובת לא תקינה'] } });
    const answers = await failWith(422, { message: 'x', errors: { 'data.a1b2': ['לא קיים'] } });
    const will = await failWith(422, { message: 'x', errors: { signing_document_type: ['צוואה'] } });
    const other = await failWith(422, { message: 'x', errors: { something_else: ['?'] } });

    expect(email.message).toBe('The signer email is not a valid email address.');
    expect(answers.message).toContain('Some prefilled answers could not be used');
    expect(will.message).toContain('such as wills');
    expect(other.message).toBe('Formy did not accept the values sent. Check the fields of this step.');
  });

  it('asks Zapier to wait out the hourly invitation limit, for as long as Formy says', async () => {
    const error = await failWith(
      429,
      { code: 'invite_cap_reached', message: 'הגעתם למספר ההזמנות המרבי.' },
      { 'Retry-After': '2700' },
    );

    expect(error.name).toBe('ThrottledError');
    expect(error.delay).toBe(2700);
    expect(error.message).toContain('hourly limit of signing invitations');
  });

  it('asks Zapier to wait out the request limit', async () => {
    const error = await failWith(429, { message: 'Too Many Attempts.' }, { 'Retry-After': '42' });

    expect(error.name).toBe('ThrottledError');
    expect(error.delay).toBe(42);
  });

  it('says a server failure is on Formy’s side', async () => {
    const error = await failWith(500, { message: 'Server Error' });

    expect(error.message).toContain('problem on its side');
  });

  it("never passes Formy's Hebrew message through", async () => {
    const errors = await Promise.all([
      failWith(403, { message: 'אין הרשאה.' }),
      failWith(404, { message: 'לא נמצא.' }),
      failWith(422, { message: 'שגיאה.', code: 'something_new' }),
      failWith(409, { message: 'התנגשות.' }),
    ]);

    for (const error of errors) {
      expect(error.message).not.toMatch(HEBREW);
    }
  });
});
