<?php

use App\Models\Integration\FormIntegration;
use Illuminate\Support\Facades\Http;

dataset('external automation integrations', [
    'make' => ['make', 'https://www.make.com/scenario/12345/edit'],
    'pabbly' => ['pabbly', 'https://connect.pabbly.com/workflow/12345'],
    'albato' => ['albato', 'https://albato.com/automations/12345'],
]);

test('external automation integration fires its webhook with the submission payload', function (string $integrationId, string $providerUrl) {
    Http::fake([
        'https://example.com/*' => Http::response(['ok' => true], 200),
    ]);

    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'editable_submissions' => true,
        'properties' => [
            [
                'id' => 'name',
                'name' => 'שם מלא',
                'type' => 'text',
                'hidden' => false,
                'required' => true,
            ],
        ],
    ]);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => $integrationId,
        'logic' => null,
        'data' => [
            'webhook_url' => 'https://example.com/' . $integrationId . '-hook/test123',
            'provider_url' => $providerUrl,
        ],
    ])->assertSuccessful();

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    Http::assertSent(function ($request) use ($form, $integrationId) {
        $payload = json_decode($request->body(), true);

        return $request->url() === 'https://example.com/' . $integrationId . '-hook/test123'
            && $payload['form_id'] === $form->id
            && $payload['form_slug'] === $form->slug
            // Hebrew field labels must survive the JSON round trip unescaped.
            && $payload['data']['name']['name'] === 'שם מלא'
            && $payload['data']['name']['type'] === 'text'
            && !isset($payload['submission'])
            && !isset($payload['message']);
    });

    $integration = FormIntegration::where('integration_id', $integrationId)->firstOrFail();

    $this->assertDatabaseHas('form_integrations_events', [
        'integration_id' => $integration->id,
        'status' => 'success',
    ]);
})->with('external automation integrations');

test('external automation integration rejects private webhook urls', function (string $integrationId) {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    foreach ([
        'http://169.254.169.254/latest/meta-data/',
        'https://127.0.0.1/webhook',
        'https://localhost/webhook',
        'https://10.0.0.5/webhook',
    ] as $url) {
        $this->postJson(route('open.forms.integrations.create', $form), [
            'status' => 'active',
            'integration_id' => $integrationId,
            'logic' => null,
            'data' => [
                'webhook_url' => $url,
            ],
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['data.webhook_url']);
    }
})->with('external automation integrations');

test('external automation integration stores an optional provider url', function (string $integrationId, string $providerUrl) {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $withProvider = $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => $integrationId,
        'logic' => null,
        'data' => [
            'webhook_url' => 'https://example.com/hook/with-provider',
            'provider_url' => $providerUrl,
        ],
    ])->assertSuccessful();

    expect($withProvider->json('form_integration.data.webhook_url'))->toBe('https://example.com/hook/with-provider')
        ->and($withProvider->json('form_integration.data.provider_url'))->toBe($providerUrl);

    $withoutProvider = $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => $integrationId,
        'logic' => null,
        'data' => [
            'webhook_url' => 'https://example.com/hook/without-provider',
        ],
    ])->assertSuccessful();

    expect($withoutProvider->json('form_integration.data.webhook_url'))->toBe('https://example.com/hook/without-provider');
})->with('external automation integrations');
