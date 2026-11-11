'use strict';

/* globals describe, expect, it */

const { App, appTester, bundleWith, errorOf, formy } = require('./helpers');

const trigger = App.triggers.new_form_submission;
const HOOK = 'https://hooks.zapier.com/hooks/standard/1/abc/';

// What Formy posts for one new response (ZapierIntegration).
const delivery = {
  form_id: 42,
  form_title: 'צור קשר',
  form_slug: 'contact',
  data: {
    a1b2: { value: 'Dana Cohen', name: 'שם מלא', type: 'text' },
  },
  submission_id: 1234,
};

describe('New Form Submission', () => {
  it('subscribes the Zap to the chosen form and keeps what it needs to unsubscribe', async () => {
    formy()
      .post('/api/external/zapier/webhook', { form_id: '42', hookUrl: HOOK })
      .reply(200, { id: 7, form_id: 42, form_title: 'צור קשר', hook_url: HOOK });

    const subscription = await appTester(
      trigger.operation.performSubscribe,
      bundleWith({ workspace_id: '3', form_id: '42' }, { targetUrl: HOOK }),
    );

    expect(subscription).toEqual({ id: 7, form_id: 42, hookUrl: HOOK });
  });

  it('says so when Formy has not opened the trigger to this account', async () => {
    formy().post('/api/external/zapier/webhook').reply(404, {
      type: 'integration_unavailable',
      integration_id: 'zapier',
      message: 'לא זמין.',
    });

    const error = await errorOf(
      appTester(
        trigger.operation.performSubscribe,
        bundleWith({ form_id: '42' }, { targetUrl: HOOK }),
      ),
    );

    expect(error.message).toContain('not available for this Formy account yet');
  });

  it('unsubscribes with what the subscription kept, as query parameters', async () => {
    formy()
      .delete('/api/external/zapier/webhook')
      .query({ form_id: '42', hookUrl: HOOK })
      .reply(200, { removed: 1 });

    const result = await appTester(
      trigger.operation.performUnsubscribe,
      bundleWith({}, { subscribeData: { id: 7, form_id: 42, hookUrl: HOOK } }),
    );

    expect(result).toEqual({ removed: 1 });
  });

  it('lets a Zap be switched off after its form or row is already gone', async () => {
    formy().delete('/api/external/zapier/webhook').query(true).reply(404, { message: 'Not Found' });
    formy().delete('/api/external/zapier/webhook').query(true).reply(422, { message: 'x', errors: { form_id: ['?'] } });

    const bundle = bundleWith({}, { subscribeData: { form_id: 42, hookUrl: HOOK } });

    expect(await appTester(trigger.operation.performUnsubscribe, bundle)).toEqual({ removed: 0 });
    expect(await appTester(trigger.operation.performUnsubscribe, bundle)).toEqual({ removed: 0 });
  });

  it('still reports an unsubscribe Formy refused for another reason', async () => {
    formy().delete('/api/external/zapier/webhook').query(true).reply(403, { message: 'Forbidden' });

    const error = await errorOf(
      appTester(
        trigger.operation.performUnsubscribe,
        bundleWith({}, { subscribeData: { form_id: 42, hookUrl: HOOK } }),
      ),
    );

    expect(error.message).toContain('Formy refused this request');
  });

  it('turns a delivery into one record, keyed by the submission', async () => {
    const records = await appTester(
      trigger.operation.perform,
      bundleWith({ form_id: '42' }, { cleanedRequest: delivery }),
    );

    expect(records).toEqual([{ id: 1234, ...delivery }]);
  });

  it('ignores anything posted to the hook that is not a Formy delivery', async () => {
    const records = await appTester(
      trigger.operation.perform,
      bundleWith({ form_id: '42' }, { cleanedRequest: { hello: 'world' } }),
    );

    expect(records).toEqual([]);
  });

  it('loads the sample from the same shape a delivery has', async () => {
    formy()
      .get('/api/external/zapier/submissions/recent')
      .query({ form_id: '42' })
      .reply(200, [delivery]);

    const samples = await appTester(trigger.operation.performList, bundleWith({ form_id: '42' }));

    expect(samples).toEqual([{ id: 1234, ...delivery }]);
    expect(Object.keys(samples[0]).sort()).toEqual(
      Object.keys((await appTester(trigger.operation.perform, bundleWith({}, { cleanedRequest: delivery })))[0]).sort(),
    );
  });

  it('gives generated sample answers an id of their own', async () => {
    const generated = { ...delivery };
    delete generated.submission_id;

    formy().get('/api/external/zapier/submissions/recent').query(true).reply(200, [generated]);

    const [sample] = await appTester(trigger.operation.performList, bundleWith({ form_id: '42' }));

    expect(sample.id).toBe('sample-42');
  });

  it("labels each answer with its field's name", async () => {
    formy()
      .get('/api/external/forms/42/fields')
      .reply(200, [
        { id: 'a1b2', name: 'שם מלא', type: 'text', value: 'a1b2', label: 'שם מלא' },
        { id: 'c3d4', name: 'תמורה חודשית', type: 'number', value: 'c3d4', label: 'תמורה חודשית' },
      ]);

    const labels = trigger.operation.outputFields.find((field) => typeof field === 'function');
    const fields = await appTester(labels, bundleWith({ form_id: '42' }));

    expect(fields).toEqual([
      { key: 'data__a1b2__value', label: 'שם מלא' },
      { key: 'data__c3d4__value', label: 'תמורה חודשית' },
    ]);
  });

  it('maps answers without labels rather than failing when the fields cannot be read', async () => {
    formy().get('/api/external/forms/42/fields').reply(403, { message: 'Forbidden' });

    const labels = trigger.operation.outputFields.find((field) => typeof field === 'function');

    expect(await appTester(labels, bundleWith({ form_id: '42' }))).toEqual([]);
  });
});
