'use strict';

/* globals describe, expect, it */

const { App, appTester, bundleWith, formy } = require('./helpers');

describe('dropdowns', () => {
  it('lists the workspaces the token can see', async () => {
    formy()
      .get('/api/external/workspaces')
      .reply(200, [
        { id: 3, name: 'סוכנות הנדל"ן', label: 'סוכנות הנדל"ן', value: 3 },
        { id: 9, name: 'Studio', label: 'Studio', value: 9 },
      ]);

    const workspaces = await appTester(App.triggers.workspace_list.operation.perform, bundleWith());

    expect(workspaces).toEqual([
      { id: 3, name: 'סוכנות הנדל"ן' },
      { id: 9, name: 'Studio' },
    ]);
  });

  it("lists the chosen workspace's forms, labelled with their slug", async () => {
    formy()
      .get('/api/external/forms')
      .query({ workspace_id: '3' })
      .reply(200, [
        { id: 42, name: 'Contact', label: 'Contact (contact)', value: 42, slug: 'contact' },
        { id: 43, name: 'Contact', label: 'Contact (contact-2)', value: 43, slug: 'contact-2' },
      ]);

    const forms = await appTester(
      App.triggers.form_list.operation.perform,
      bundleWith({ workspace_id: '3' }),
    );

    expect(forms).toEqual([
      { id: 42, name: 'Contact', label: 'Contact (contact)' },
      { id: 43, name: 'Contact', label: 'Contact (contact-2)' },
    ]);
  });

  it('lists no forms before a workspace is chosen, without asking Formy', async () => {
    const forms = await appTester(App.triggers.form_list.operation.perform, bundleWith({}));

    expect(forms).toEqual([]);
  });
});
