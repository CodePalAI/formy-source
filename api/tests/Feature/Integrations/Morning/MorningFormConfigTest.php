<?php

use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/**
 * The activation gate and the preview endpoint.
 *
 * An issued Morning document cannot be edited or deleted, so "save as draft"
 * and "go live" have to be different decisions with different evidence.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();

    // Http::fake() appends stubs and the first match wins, so a later fake for
    // the same URL can never override this one. The provider response is held
    // in a property instead, and a test that needs a rejection swaps it.
    // `documents/preview` answers with exactly one field: the rendered PDF,
    // Base64-encoded. It carries no totals, so any test asserting an `amount`
    // here would be asserting against a body Morning never sends.
    $this->morningPreviewResponse = Http::response([
        'file' => base64_encode('%PDF-1.4 fake'),
    ], 200);

    Http::fake([
        'cache.greeninvoice.co.il/*' => Http::response(morningCurrencyBody(['USD']), 200),
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
        '*/documents/preview' => fn () => $this->morningPreviewResponse,
    ]);
});

function morningEnterpriseSetup(): array
{
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    return [$user, $workspace, $form, $connection];
}

function morningSampleValues(array $form): array
{
    return [
        collect($form['properties'])->firstWhere('type', 'email')['id'] => 'buyer@example.com',
        collect($form['properties'])->firstWhere('type', 'number')['id'] => '200',
    ];
}

function morningPayload(array $form, int $connectionId, array $overrides = []): array
{
    $emailField = collect($form['properties'])->firstWhere('type', 'email');
    $numberField = collect($form['properties'])->firstWhere('type', 'number');

    return array_replace_recursive([
        'preview_values' => morningSampleValues($form),
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_INACTIVE,
        'logic' => [],
        'oauth_id' => null,
        'data' => [
            'connection_id' => $connectionId,
            'document_type' => 305,
            'language' => 'he',
            'currency' => 'ILS',
            'currency_source' => 'fixed',
            'rate_strategy' => 'provider',
            'vat_type' => 0,
            'price_includes_vat' => false,
            'send_email' => false,
            'client' => [
                'email' => ['source' => 'field', 'field_id' => $emailField['id']],
            ],
            'income' => [
                'description' => ['source' => 'fixed', 'value' => 'Consulting'],
                'quantity' => ['source' => 'fixed', 'value' => '1'],
                'unit_price' => ['source' => 'field', 'field_id' => $numberField['id']],
            ],
        ],
    ], $overrides);
}

it('rejects an unknown document type', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $this->postJson(
        route('open.forms.integrations.create', $form),
        morningPayload($form->toArray(), $connection->id, ['data' => ['document_type' => 320]]),
    )->assertStatus(422)->assertJsonValidationErrors(['data.document_type']);
});

it('rejects a mapping that points at a field on another form', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $this->postJson(
        route('open.forms.integrations.create', $form),
        morningPayload($form->toArray(), $connection->id, [
            'data' => ['client' => ['email' => ['source' => 'field', 'field_id' => (string) Str::uuid()]]],
        ]),
    )->assertStatus(422)->assertJsonValidationErrors(['data.client.email.field_id']);
});

it('requires a client email mapping', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $payload = morningPayload($form->toArray(), $connection->id);
    unset($payload['data']['client']['email']);

    $this->postJson(route('open.forms.integrations.create', $form), $payload)
        ->assertStatus(422)
        ->assertJsonValidationErrors(['data.client.email']);
});

it('saves an incomplete configuration as a draft', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $payload = morningPayload($form->toArray(), $connection->id);
    unset($payload['data']['income']['unit_price']);

    $this->postJson(route('open.forms.integrations.create', $form), $payload)
        ->assertSuccessful();

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(1);
});

it('refuses to activate without a fresh provider preview', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $this->postJson(
        route('open.forms.integrations.create', $form),
        morningPayload($form->toArray(), $connection->id, ['status' => FormIntegration::STATUS_ACTIVE]),
    )
        ->assertStatus(422)
        ->assertJsonPath('reason', 'preview_required');

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('refuses to activate an incomplete configuration and says why', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $payload = morningPayload($form->toArray(), $connection->id, ['status' => FormIntegration::STATUS_ACTIVE]);
    unset($payload['data']['income']['unit_price']);

    $response = $this->postJson(route('open.forms.integrations.create', $form), $payload)
        ->assertStatus(422)
        ->assertJsonPath('reason', 'configuration_invalid');

    expect(collect($response->json('problems'))->pluck('code'))->toContain('unit_price_missing');
});

it('activates once the exact configuration has been previewed', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();
    $payload = morningPayload($form->toArray(), $connection->id);

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertSuccessful()
        ->assertJsonPath('ok', true);

    $this->postJson(
        route('open.forms.integrations.create', $form),
        array_merge($payload, ['status' => FormIntegration::STATUS_ACTIVE]),
    )->assertSuccessful();

    expect(FormIntegration::where('form_id', $form->id)->first()->status)
        ->toBe(FormIntegration::STATUS_ACTIVE);
});

it('invalidates the preview when the configuration changes afterwards', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();
    $payload = morningPayload($form->toArray(), $connection->id);

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertSuccessful();

    $changed = morningPayload($form->toArray(), $connection->id, [
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['document_type' => 300],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), $changed)
        ->assertStatus(422)
        ->assertJsonPath('reason', 'preview_required');
});

it('blocks activation when the connection stops working after the preview', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();
    $payload = morningPayload($form->toArray(), $connection->id);

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertSuccessful();

    // The owner removed Formy inside Morning between previewing and saving.
    $connection->markInvalid('partner_cancelled', 'cancelled');

    $response = $this->postJson(
        route('open.forms.integrations.create', $form),
        array_merge($payload, ['status' => FormIntegration::STATUS_ACTIVE]),
    )->assertStatus(422)->assertJsonPath('reason', 'configuration_invalid');

    expect(collect($response->json('problems'))->pluck('code'))->toContain('connection_invalid')
        ->and(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('returns the rendered document and the request, never the customer email', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $response = $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $connection->id),
    )->assertSuccessful();

    // The numbers an admin checks come from the request Formy built, because
    // that is what will actually be sent; the PDF is the provider's own
    // rendering of it.
    expect($response->json('document.available'))->toBeTrue()
        ->and($response->json('document.mime'))->toBe('application/pdf')
        ->and(base64_decode($response->json('document.file')))->toStartWith('%PDF')
        ->and($response->json('request.unit_price'))->not->toBeNull()
        ->and(json_encode($response->json()))->not->toContain('@');
});

it('refuses to ship an oversized preview file to the browser', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    config()->set('morning.preview_max_file_bytes', 16);
    $this->morningPreviewResponse = Http::response(['file' => base64_encode(str_repeat('x', 512))], 200);

    $response = $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $connection->id),
    )->assertSuccessful();

    expect($response->json('document.available'))->toBeFalse()
        ->and($response->json('document.reason'))->toBe('too_large')
        // The preview still succeeds: the numbers are what matter.
        ->and($response->json('request.unit_price'))->not->toBeNull();
});

it('never creates or issues anything while previewing', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $connection->id),
    )->assertSuccessful();

    Http::assertNotSent(fn ($request) => str_contains($request->url(), '/documents')
        && !str_contains($request->url(), '/documents/preview'));
    Http::assertNotSent(fn ($request) => str_contains($request->url(), '/clients')
        && $request->method() === 'POST');
});

it('reports a mapping problem from the preview rather than calling the provider', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $payload = morningPayload($form->toArray(), $connection->id, [
        'data' => ['currency' => 'USD', 'rate_strategy' => 'fixed', 'rate_value' => '0'],
    ]);

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertStatus(422)
        ->assertJsonPath('ok', false)
        ->assertJsonPath('stage', 'configuration');

    Http::assertNotSent(fn ($request) => str_contains($request->url(), '/documents/preview'));
});

it('surfaces a provider rejection without activating anything', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $this->morningPreviewResponse = Http::response(['errorCode' => 1001, 'errorMessage' => 'bad'], 422);

    $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $connection->id),
    )
        ->assertStatus(422)
        ->assertJsonPath('ok', false)
        ->assertJsonPath('stage', 'provider');
});

it('refuses a preview for a connection in another workspace', function () {
    [$user, $workspace, $form] = morningEnterpriseSetup();
    $foreign = MorningConnection::factory()->verified()->create();

    $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $foreign->id),
    )
        ->assertStatus(422)
        ->assertJsonPath('stage', 'configuration');

    Http::assertNotSent(fn ($request) => str_contains($request->url(), '/documents/preview'));
});

it('rejects the preview as unknown input when the deployment flag is off', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();
    $payload = morningPayload($form->toArray(), $connection->id);

    config(['morning.enabled' => false]);

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertStatus(422)
        ->assertJsonValidationErrors(['integration_id']);
});

it('refuses a preview for a plan without the Morning feature', function () {
    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $connection->id),
    )->assertStatus(403);
});

it('asks for sample values instead of blaming every mapping', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $payload = morningPayload($form->toArray(), $connection->id);
    unset($payload['preview_values']);

    $response = $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertStatus(422)
        ->assertJsonPath('stage', 'sample');

    expect(collect($response->json('problems'))->pluck('code'))->toContain('sample_required');
});

it('previews against a saved completed submission', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $numberField = collect($form->properties)->firstWhere('type', 'number');

    $submission = $form->submissions()->create([
        'data' => [$emailField['id'] => 'saved@example.com', $numberField['id'] => '75'],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    $payload = morningPayload($form->toArray(), $connection->id);
    unset($payload['preview_values']);
    $payload['preview_submission_id'] = $submission->id;

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertSuccessful()
        ->assertJsonPath('ok', true)
        ->assertJsonPath('request.unit_price', '75.00');
});

it('refuses to preview against a partial submission', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();

    $emailField = collect($form->properties)->firstWhere('type', 'email');

    $submission = $form->submissions()->create([
        'data' => [$emailField['id'] => 'saved@example.com'],
        'status' => \App\Models\Forms\FormSubmission::STATUS_PARTIAL,
    ]);

    $payload = morningPayload($form->toArray(), $connection->id);
    unset($payload['preview_values']);
    $payload['preview_submission_id'] = $submission->id;

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertStatus(404);
});

it('refuses to preview against another form\'s submission', function () {
    [$user, $workspace, $form, $connection] = morningEnterpriseSetup();
    $otherForm = $this->createForm($user, $workspace);

    $submission = $otherForm->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
    ]);

    $payload = morningPayload($form->toArray(), $connection->id);
    unset($payload['preview_values']);
    $payload['preview_submission_id'] = $submission->id;

    $this->postJson(route('open.forms.integrations.morning.preview', $form), $payload)
        ->assertStatus(404);
});

// --- who may configure this at all ---------------------------------------

it('refuses to save a Morning integration for a non-admin form editor', function () {
    [, $workspace, $form, $connection] = morningEnterpriseSetup();

    $editor = App\Models\User::factory()->create();
    $editor->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    $this->actingAs($editor);

    // `manageIntegrations` is the right bar for a Slack webhook and the wrong
    // one here: choosing the connection decides which business a tax document
    // is issued in the name of.
    $this->postJson(
        route('open.forms.integrations.create', $form),
        morningPayload($form->toArray(), $connection->id),
    )->assertStatus(403);

    expect(FormIntegration::where('form_id', $form->id)->count())->toBe(0);
});

it('refuses to preview for a non-admin form editor', function () {
    [, $workspace, $form, $connection] = morningEnterpriseSetup();

    $editor = App\Models\User::factory()->create();
    $editor->workspaces()->sync([$workspace->id => ['role' => 'user']], false);
    $this->actingAs($editor);

    // Preview creates nothing, but it searches the customer's Morning client
    // list on their credentials.
    $this->postJson(
        route('open.forms.integrations.morning.preview', $form),
        morningPayload($form->toArray(), $connection->id),
    )->assertStatus(403);
});

/**
 * Tearing a Morning integration down is as consequential as standing it up.
 *
 * `IssueMorningDocuments` only sees rows whose `integration_id` is still
 * `morning` and whose status is still active, so both routes below stop
 * invoices from being issued without emitting a single row, log line or
 * alert. The customer finds out at the end of the month.
 */
function morningActiveIntegration($form, MorningConnection $connection): FormIntegration
{
    return FormIntegration::create([
        'form_id' => $form->id,
        'status' => FormIntegration::STATUS_ACTIVE,
        'integration_id' => 'morning',
        'data' => ['connection_id' => $connection->id],
        'logic' => [],
    ]);
}

function morningNonAdminEditor($workspace): App\Models\User
{
    $editor = App\Models\User::factory()->create();
    $editor->workspaces()->sync([$workspace->id => ['role' => 'user']], false);

    return $editor;
}

it('refuses to delete a Morning integration for a non-admin form editor', function () {
    [, $workspace, $form, $connection] = morningEnterpriseSetup();
    $integration = morningActiveIntegration($form, $connection);

    $this->actingAs(morningNonAdminEditor($workspace));

    $this->deleteJson(
        route('open.forms.integrations.destroy', [$form, $integration->id]),
    )->assertStatus(403);

    expect($integration->fresh()->trashed())->toBeFalse();
});

it('refuses to overwrite a Morning integration with another type for a non-admin editor', function () {
    [, $workspace, $form, $connection] = morningEnterpriseSetup();
    $integration = morningActiveIntegration($form, $connection);

    $this->actingAs(morningNonAdminEditor($workspace));

    // The Morning guards used to key off the *submitted* integration id, so
    // posting a free integration at a Morning row's id skipped every one of
    // them and rewrote the row in place.
    $this->putJson(
        route('open.forms.integrations.update', [$form, $integration->id]),
        [
            'integration_id' => 'webhook',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => ['webhook_url' => 'https://example.com/hook'],
        ],
    )->assertStatus(403);

    expect($integration->fresh()->integration_id)->toBe('morning');
});

it('lets a workspace admin remove a Morning integration', function () {
    [, , $form, $connection] = morningEnterpriseSetup();
    $integration = morningActiveIntegration($form, $connection);

    // The teardown guard must not lock admins out of their own kill switch.
    $this->deleteJson(
        route('open.forms.integrations.destroy', [$form, $integration->id]),
    )->assertSuccessful();

    expect($integration->fresh()->trashed())->toBeTrue();
});

it('does not gate teardown of non-Morning integrations behind workspace admin', function () {
    [, $workspace, $form] = morningEnterpriseSetup();
    $webhook = FormIntegration::create([
        'form_id' => $form->id,
        'status' => FormIntegration::STATUS_ACTIVE,
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => 'https://example.com/hook'],
        'logic' => [],
    ]);

    $this->actingAs(morningNonAdminEditor($workspace));

    $this->deleteJson(
        route('open.forms.integrations.destroy', [$form, $webhook->id]),
    )->assertSuccessful();
});

/**
 * Trashing a form cascades to its integrations. Restoring it has to cascade
 * back, or the cascade is a silent one-way teardown: nothing in the product
 * restores a `FormIntegration`, so a restored form would come back looking
 * healthy while its Morning row stayed soft-deleted forever — no issuance
 * row, no telemetry, no alert, and the history screen empty because
 * `Form::morningIssuances()` joins through `form_integrations`.
 */
it('brings a Morning integration back when the form is restored from trash', function () {
    [, , $form, $connection] = morningEnterpriseSetup();
    $integration = morningActiveIntegration($form, $connection);

    $this->deleteJson(route('open.forms.destroy', $form), [
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();
    expect($integration->fresh()->trashed())->toBeTrue();

    $trashed = App\Models\Forms\Form::withTrashed()->findOrFail($form->id);
    $this->postJson(route('open.forms.restore', $form->slug), [
        'expected_revision' => $trashed->definition_revision,
    ])->assertSuccessful();

    $restored = $integration->fresh();
    expect($restored->trashed())->toBeFalse()
        ->and($restored->status)->toBe(FormIntegration::STATUS_ACTIVE)
        ->and($form->fresh()->integrations()->count())->toBe(1);
});

it('leaves an integration that was deleted on its own deleted when the form is restored', function () {
    [, , $form, $connection] = morningEnterpriseSetup();
    $integration = morningActiveIntegration($form, $connection);
    $webhook = FormIntegration::create([
        'form_id' => $form->id,
        'status' => FormIntegration::STATUS_ACTIVE,
        'integration_id' => 'webhook',
        'data' => ['webhook_url' => 'https://example.com/hook'],
        'logic' => [],
    ]);

    // Deleted deliberately, before and independently of the form.
    $this->deleteJson(route('open.forms.integrations.destroy', [$form, $webhook->id]))
        ->assertSuccessful();
    $this->travel(2)->seconds();

    $this->deleteJson(route('open.forms.destroy', $form), [
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $trashed = App\Models\Forms\Form::withTrashed()->findOrFail($form->id);
    $this->postJson(route('open.forms.restore', $form->slug), [
        'expected_revision' => $trashed->definition_revision,
    ])->assertSuccessful();

    expect($integration->fresh()->trashed())->toBeFalse()
        ->and($webhook->fresh()->trashed())->toBeTrue();
});

it('keeps the Morning issuance ledger when a trashed form is deleted for good', function () {
    [, $workspace, $form, $connection] = morningEnterpriseSetup();
    $integration = morningActiveIntegration($form, $connection);
    $issuance = App\Models\Morning\MorningDocumentIssuance::factory()->create([
        'form_integration_id' => $integration->id,
        'workspace_id' => $workspace->id,
        'morning_connection_id' => $connection->id,
    ]);

    $this->deleteJson(route('open.forms.destroy', $form), [
        'expected_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $trashed = App\Models\Forms\Form::withTrashed()->findOrFail($form->id);
    $this->deleteJson(route('open.forms.force-delete', $form->slug), [
        'expected_revision' => $trashed->definition_revision,
    ])->assertSuccessful();

    // `morning_document_issuances.form_integration_id` cascades on a hard
    // delete, so the integration row must only ever be soft-deleted. The
    // proof a document exists outlives the form it was issued from.
    expect(App\Models\Morning\MorningDocumentIssuance::whereKey($issuance->id)->exists())->toBeTrue()
        ->and(FormIntegration::withTrashed()->whereKey($integration->id)->exists())->toBeTrue();
});
