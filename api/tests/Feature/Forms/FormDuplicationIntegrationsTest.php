<?php

use App\Models\Integration\FormIntegration;
use App\Service\Forms\FormIntegrationDuplicator;

/*
|--------------------------------------------------------------------------
| Duplicating a form's integrations
|--------------------------------------------------------------------------
|
| `duplicate()` is `$form->replicate()`, which copies columns and no
| relations, so every integration used to be silently dropped. Copying them
| all back is equally wrong: some rows are handles on state that lives
| outside this database, and two forms holding one handle is worse than a
| missing integration. Each test below pins one half of that trade.
|
*/

function duplicationFixture(): array
{
    $user = test()->actingAsUser();
    $workspace = test()->createUserWorkspace($user);

    return [$user, $workspace, test()->createForm($user, $workspace)];
}

function makeIntegration(int $formId, string $integrationId, array $attributes = []): FormIntegration
{
    return FormIntegration::create(array_merge([
        'form_id' => $formId,
        'integration_id' => $integrationId,
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [],
    ], $attributes));
}

it('carries self-contained integrations onto the duplicate', function () {
    [, , $form] = duplicationFixture();

    $logic = ['operatorIdentifier' => 'and', 'children' => []];
    makeIntegration($form->id, 'email', [
        'logic' => $logic,
        'data' => ['send_to' => 'ops@example.test', 'subject' => 'New answer'],
    ]);
    makeIntegration($form->id, 'webhook', [
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => ['webhook_url' => 'https://hooks.example.test/abc'],
    ]);

    $newFormId = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->json('new_form.id');

    $copies = FormIntegration::where('form_id', $newFormId)->get()->keyBy('integration_id');

    expect($copies)->toHaveCount(2);

    expect($copies['email']->data->send_to)->toBe('ops@example.test')
        ->and($copies['email']->data->subject)->toBe('New answer')
        ->and($copies['email']->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and((array) $copies['email']->logic)->toBe($logic);

    // A switched-off integration stays switched off; duplicating a form is
    // not an instruction to turn anything on.
    expect($copies['webhook']->data->webhook_url)->toBe('https://hooks.example.test/abc')
        ->and($copies['webhook']->status)->toBe(FormIntegration::STATUS_INACTIVE);
});

it('leaves the source form owning its own integration rows', function () {
    [, , $form] = duplicationFixture();
    $source = makeIntegration($form->id, 'email', ['data' => ['send_to' => 'ops@example.test']]);

    $newFormId = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->json('new_form.id');

    // The failure this guards is a copy that re-parents the original row
    // instead of writing a new one, which would silently disconnect the
    // source form from its own notifications.
    expect($source->fresh()->form_id)->toBe($form->id)
        ->and($form->integrations()->count())->toBe(1)
        ->and(FormIntegration::where('form_id', $newFormId)->pluck('id'))
        ->not->toContain($source->id);
});

it('says nothing when every integration copied cleanly', function () {
    [, , $form] = duplicationFixture();
    makeIntegration($form->id, 'slack', ['data' => ['slack_webhook_url' => 'https://hooks.slack.test/x']]);

    $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonMissingPath('integration_copy_notice');
});

it('skips integrations whose row is a handle on something outside this database', function () {
    [, , $form] = duplicationFixture();

    // Zapier rows are created by Zapier's own platform and unsubscribed by
    // matching `data->hook_url` against the form that owns them. Zapier only
    // ever knew about the source form, so a copied row is unreachable by that
    // teardown: it keeps firing into a hook nobody is listening on, and
    // nothing marks it as orphaned.
    makeIntegration($form->id, 'zapier', ['data' => ['hook_url' => 'https://hooks.zapier.test/1']]);
    // The Sheets row addresses one spreadsheet by id. Copying it points two
    // forms with independently editable columns at a single sheet.
    //
    // Built with events suppressed because creating this row is itself the
    // hazard: `FormIntegrationCreated` reaches Google and provisions a real
    // spreadsheet. That is the whole argument for `skip` — were the copy
    // written through the same path, duplicating a form would silently
    // create a spreadsheet in the user's Drive from a queued listener.
    FormIntegration::withoutEvents(fn () => makeIntegration($form->id, 'google_sheets', [
        'data' => ['spreadsheet_id' => 'sheet-123', 'url' => 'https://docs.google.test/sheet-123', 'columns' => []],
    ]));
    makeIntegration($form->id, 'email', ['data' => ['send_to' => 'ops@example.test']]);

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])->assertSuccessful();

    $copies = FormIntegration::where('form_id', $response->json('new_form.id'))
        ->pluck('integration_id')
        ->all();

    expect($copies)->toBe(['email']);

    expect($response->json('integration_copy_notice.skipped'))
        ->toEqualCanonicalizing(['zapier', 'google_sheets'])
        ->and($response->json('integration_copy_notice.deactivated'))->toBe([]);
});

it('copies morning switched off so activation is decided again for the new form', function () {
    config(['morning.enabled' => true]);

    [, , $form] = duplicationFixture();
    makeIntegration($form->id, 'morning', ['data' => ['connection_id' => 42, 'document_type' => 320]]);

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])->assertSuccessful();

    $copy = FormIntegration::where('form_id', $response->json('new_form.id'))->sole();

    // The configuration is expensive to rebuild, so it survives. Going live
    // does not: MorningActivationGuard requires a workspace admin plus a
    // preview proving the provider accepts *this* form's configuration, and
    // neither was ever established for the copy. Both runners gate on status.
    expect($copy->integration_id)->toBe('morning')
        ->and($copy->status)->toBe(FormIntegration::STATUS_INACTIVE)
        ->and($copy->data->connection_id)->toBe(42);

    expect($response->json('integration_copy_notice.deactivated'))->toBe(['morning']);
});

it('reports an already-inactive morning row as copied rather than deactivated', function () {
    config(['morning.enabled' => true]);

    [, , $form] = duplicationFixture();
    makeIntegration($form->id, 'morning', [
        'status' => FormIntegration::STATUS_INACTIVE,
        'data' => ['connection_id' => 42],
    ]);

    // Nothing was switched off, so warning the user that something was would
    // be a lie — and a notice that cries wolf stops being read.
    $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful()
        ->assertJsonMissingPath('integration_copy_notice');
});

it('skips an integration the registry refuses to describe', function () {
    config(['morning.enabled' => true]);

    [, , $form] = duplicationFixture();
    makeIntegration($form->id, 'morning', ['data' => ['connection_id' => 42]]);

    // The kill switch drops the entry from the registry entirely. A row left
    // behind from before the switch was flipped must not be recreated on a
    // second form by an install that has disowned the integration.
    config(['morning.enabled' => false]);

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])->assertSuccessful();

    expect(FormIntegration::where('form_id', $response->json('new_form.id'))->count())->toBe(0)
        ->and($response->json('integration_copy_notice.skipped'))->toBe(['morning']);
});

it('does not resurrect a deleted integration through a copy', function () {
    [, , $form] = duplicationFixture();
    makeIntegration($form->id, 'email', ['data' => ['send_to' => 'ops@example.test']])->delete();

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])->assertSuccessful();

    expect(FormIntegration::withTrashed()->where('form_id', $response->json('new_form.id'))->count())->toBe(0);
});

it('defaults an unrecognised duplication policy to skipping', function () {
    // Fail closed: a typo in the registry must not silently promote an
    // integration to "copy me verbatim".
    $policy = (new ReflectionClass(FormIntegrationDuplicator::class))->getMethod('policyFor');
    $policy->setAccessible(true);

    expect($policy->invoke(new FormIntegrationDuplicator(), 'definitely-not-an-integration'))
        ->toBe(FormIntegrationDuplicator::POLICY_SKIP);
});

it('copies the other automation integrations, which only look like zapier', function () {
    [, , $form] = duplicationFixture();

    // The registry alone would put these in Zapier's bucket, because they are
    // configured on the provider's site too. They are not the same: the row
    // itself is created through Formy's own integration API from a webhook URL
    // — pasted by the user for two of them, registered by Make's app for the
    // third — and nothing outside holds a reference to it. So a copy is
    // ordinary self-contained configuration, exactly like the `webhook` type.
    foreach (['make', 'albato', 'pabbly'] as $index => $integrationId) {
        makeIntegration($form->id, $integrationId, [
            'data' => [
                'webhook_url' => 'https://hooks.example.test/' . $integrationId,
                'provider_url' => 'https://' . $integrationId . '.test/flow/' . $index,
            ],
        ]);
    }

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])->assertSuccessful();

    $copies = FormIntegration::where('form_id', $response->json('new_form.id'))
        ->get()
        ->keyBy('integration_id');

    expect($copies)->toHaveCount(3)
        ->and($copies['make']->data->webhook_url)->toBe('https://hooks.example.test/make')
        ->and($copies['pabbly']->status)->toBe(FormIntegration::STATUS_ACTIVE);

    $response->assertJsonMissingPath('integration_copy_notice');
});

it('skips n8n and activepieces rows, which their connectors subscribe and unsubscribe', function () {
    [, , $form] = duplicationFixture();

    // Formy's n8n node and Activepieces piece create these rows through
    // `/external/{platform}/webhook` and remove them by matching the form and
    // hook URL when the workflow is switched off. The workflow only knows the
    // source form, so a copy would keep posting the new form's responses into
    // it after nothing could switch it off - Zapier's problem exactly.
    foreach (['n8n', 'activepieces'] as $integrationId) {
        makeIntegration($form->id, $integrationId, [
            'data' => ['webhook_url' => 'https://hooks.example.test/' . $integrationId],
        ]);
    }

    $response = $this->postJson(route('open.forms.duplicate', $form->id), ['expected_revision' => $form->definition_revision])->assertSuccessful();

    expect(FormIntegration::where('form_id', $response->json('new_form.id'))->count())->toBe(0)
        ->and($response->json('integration_copy_notice.skipped'))
        ->toEqualCanonicalizing(['n8n', 'activepieces']);
});
