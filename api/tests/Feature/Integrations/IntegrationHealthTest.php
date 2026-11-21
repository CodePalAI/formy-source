<?php

use App\Models\Integration\FormIntegration;
use Illuminate\Support\Facades\Http;

/**
 * The integrations list has to answer "is this actually doing anything", and
 * the answer has to be reachable without opening a modal per row.
 */
function healthForm(object $test): array
{
    $user = $test->actingAsProUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'שם מלא', 'type' => 'text', 'hidden' => false, 'required' => true],
        ],
    ]);

    return [$user, $form];
}

it('reports the last run on the integrations list', function () {
    Http::fake(['https://example.com/*' => Http::response(['ok' => true], 200)]);
    [, $form] = healthForm($this);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'webhook',
        'logic' => null,
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ])->assertSuccessful();

    // Never run yet: explicitly null, so the client can say "waiting for the
    // first submission" rather than implying a successful delivery.
    $this->getJson(route('open.forms.integrations.index', $form))
        ->assertSuccessful()
        ->assertJsonPath('0.last_event', null);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    $payload = $this->getJson(route('open.forms.integrations.index', $form))
        ->assertSuccessful()
        ->json();

    expect($payload[0]['last_event']['status'])->toBe('success')
        ->and($payload[0]['last_event']['created_at'])->not->toBeNull();
});

it('says a run was skipped rather than calling it a success', function () {
    Http::fake(['https://example.com/*' => Http::response(['ok' => true], 200)]);
    [, $form] = healthForm($this);

    // Logic that cannot match: the integration runs, decides not to fire, and
    // used to record a green success indistinguishable from a delivery.
    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'webhook',
        'logic' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'identifier' => 'name',
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => 'name', 'type' => 'text'],
                    'value' => 'a value nobody submitted',
                ],
            ]],
        ],
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    Http::assertNothingSent();

    $payload = $this->getJson(route('open.forms.integrations.index', $form))->json();

    expect($payload[0]['last_event']['status'])->toBe('skipped')
        ->and($payload[0]['last_event']['reason'])->toBe('conditions_not_met');
});

it('pauses and resumes any integration without resubmitting its settings', function () {
    Http::fake(['https://example.com/*' => Http::response(['ok' => true], 200)]);
    [, $form] = healthForm($this);

    $integrationId = $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'webhook',
        'logic' => null,
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ])->assertSuccessful()->json('form_integration.id');

    $this->putJson(
        route('open.forms.integrations.status', [$form, $integrationId]),
        ['status' => 'inactive']
    )->assertSuccessful()
        ->assertJsonPath('form_integration.status', 'inactive');

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    Http::assertNothingSent();

    $this->putJson(
        route('open.forms.integrations.status', [$form, $integrationId]),
        ['status' => 'active']
    )->assertSuccessful()
        ->assertJsonPath('form_integration.status', 'active');

    // The settings survived the round trip untouched.
    expect(FormIntegration::findOrFail($integrationId)->data->webhook_url)
        ->toBe('https://example.com/hook');
});

it('can still switch off an integration whose settings would no longer validate', function () {
    [, $form] = healthForm($this);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        // A URL the create/update endpoint would reject today. Switching a
        // running integration off must never depend on its settings still
        // being valid.
        'data' => ['webhook_url' => 'not-a-url'],
    ]);

    $this->putJson(
        route('open.forms.integrations.status', [$form, $integration->id]),
        ['status' => 'inactive']
    )->assertSuccessful();

    expect($integration->fresh()->status)->toBe(FormIntegration::STATUS_INACTIVE);
});

it('rejects a status that is not a status', function () {
    [, $form] = healthForm($this);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ]);

    $this->putJson(
        route('open.forms.integrations.status', [$form, $integration->id]),
        ['status' => 'deleted']
    )->assertStatus(422)->assertJsonValidationErrors('status');
});

it('refuses to flip another workspace integration', function () {
    [, $form] = healthForm($this);
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => ['webhook_url' => 'https://example.com/hook'],
    ]);

    $this->actingAs($this->createProUser(), 'api');

    $this->putJson(
        route('open.forms.integrations.status', [$form, $integration->id]),
        ['status' => 'inactive']
    )->assertForbidden();

    expect($integration->fresh()->status)->toBe(FormIntegration::STATUS_ACTIVE);
});
