<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\OAuthProvider;
use App\Service\OAuth\OAuthFlowOrchestrator;

/**
 * Signing in with Google grants `openid profile email` and nothing else, so a
 * connected account can exist that Sheets and Drive can never write through.
 * The editor stopped offering those accounts, but the editor is not the only
 * way in: a tab left open before the fix, or a direct call, would otherwise
 * store an integration whose only possible outcome is a background failure
 * nobody sees.
 */
function signInOnlyGoogleAccount($user): OAuthProvider
{
    return OAuthProvider::factory()->for($user)->signInOnly()->create([
        'email' => 'billing@example.com',
    ]);
}

function saveSheetsIntegration($test, $form, OAuthProvider $provider)
{
    return $test->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => $provider->id,
        'data' => [],
    ]);
}

it('refuses an account that was only ever connected for signing in', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $provider = signInOnlyGoogleAccount($user);

    saveSheetsIntegration($this, $form, $provider)
        ->assertStatus(422)
        ->assertJsonValidationErrors('oauth_id');

    expect($form->integrations()->count())->toBe(0);
});

it('names the account and what to do, rather than claiming none is connected', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $provider = signInOnlyGoogleAccount($user);

    $message = saveSheetsIntegration($this, $form, $provider)
        ->assertStatus(422)
        ->json('errors.oauth_id.0');

    expect($message)->toContain('billing@example.com');
});

it('lets an account that holds the file permission through validation', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $provider = OAuthProvider::factory()->for($user)->create();

    // Whatever Google then says about the credentials is a separate story; the
    // guard's job is to stop rejecting accounts that are genuinely permitted.
    $response = saveSheetsIntegration($this, $form, $provider);

    expect($response->status())->not->toBe(422);
});

it('rejects a list of account ids instead of crashing on it', function () {
    // Laravel's `exists` rule happily validates an array, so an array of ids
    // reached the guard and resolved to a Collection where a model was
    // expected — a 500 rather than a validation error.
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $provider = OAuthProvider::factory()->for($user)->create();

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'google_sheets',
        'logic' => null,
        'oauth_id' => [$provider->id, $provider->id],
        'data' => [],
    ])->assertStatus(422)->assertJsonValidationErrors('oauth_id');
});

it('never fires for a provider that asks the same of both intents', function () {
    // Stripe and Telegram do not distinguish signing in from connecting, so
    // there is no permission that could be missing — and a guard written as
    // "does it hold every integration scope" would have failed them outright
    // whenever their stored scope list was empty.
    foreach ([OAuthProviderService::Stripe, OAuthProviderService::Telegram, OAuthProviderService::GoogleOneTap] as $service) {
        $driver = $service->getDriver();

        $integrationOnly = array_diff(
            $driver->getScopesForIntent(OAuthFlowOrchestrator::INTENT_INTEGRATION),
            $driver->getScopesForIntent(OAuthFlowOrchestrator::INTENT_AUTH)
        );

        expect($integrationOnly)->toBe([], "{$service->value} unexpectedly has integration-only scopes");
    }
});

it('is exactly the Google file permission that must be asked for separately', function () {
    $driver = OAuthProviderService::Google->getDriver();

    $integrationOnly = array_values(array_diff(
        $driver->getScopesForIntent(OAuthFlowOrchestrator::INTENT_INTEGRATION),
        $driver->getScopesForIntent(OAuthFlowOrchestrator::INTENT_AUTH)
    ));

    expect($integrationOnly)->toBe(['https://www.googleapis.com/auth/drive.file']);
});

it('leaves integrations that need no account alone', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'email',
        'logic' => null,
        'data' => [
            'send_to' => 'test@test.com',
            'sender_name' => 'Formy',
            'subject' => 'New form submission',
            'email_content' => 'Hello',
            'include_submission_data' => true,
            'include_hidden_fields_submission_data' => false,
            'reply_to' => null,
        ],
    ])->assertSuccessful();
});
