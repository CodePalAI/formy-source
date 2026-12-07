<?php

use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Models\User;
use Illuminate\Support\Facades\Gate;

/**
 * A Google account the user connected. Built here rather than with the
 * upstream `createOAuthProvider` helper, which writes an `avatar` column the
 * table has never had.
 */
function connectedOAuthProvider(User $owner, string $subject): OAuthProvider
{
    return OAuthProvider::factory()->create([
        'user_id' => $owner->id,
        'provider_user_id' => $subject,
        'email' => $owner->email,
    ]);
}

/**
 * A connected account that an integration on the owner's form still uses.
 *
 * @return array{0: User, 1: OAuthProvider}
 */
function oauthProviderInUse($test, string $subject): array
{
    $owner = $test->createUser();
    $form = $test->createForm($owner, $test->createUserWorkspace($owner));
    $provider = connectedOAuthProvider($owner, $subject);
    FormIntegration::factory()->for($form)->create(['oauth_id' => $provider->id]);

    return [$owner, $provider];
}

it('refuses a stranger with a plain 403 before saying where a connection is used', function () {
    [, $provider] = oauthProviderInUse($this, 'google-owner-in-use');
    $stranger = $this->createUser();
    $inUse = trans('messages.policy.oauth_in_use_by_integration');

    $decision = Gate::forUser($stranger)->inspect('delete', $provider);

    expect($decision->denied())->toBeTrue()
        ->and($decision->status())->toBeNull()
        ->and($decision->message())->not->toBe($inUse);

    $this->actingAsUser($stranger);
    $response = $this->deleteJson(route('settings.providers.destroy', $provider))->assertForbidden();

    expect($response->json('message'))->not->toBe($inUse)
        ->and(OAuthProvider::query()->whereKey($provider->id)->exists())->toBeTrue();
});

it('still tells the owner why a connection in use cannot be removed', function () {
    [$owner, $provider] = oauthProviderInUse($this, 'google-owner-explained');

    $decision = Gate::forUser($owner)->inspect('delete', $provider);

    expect($decision->denied())->toBeTrue()
        ->and($decision->status())->toBe(400)
        ->and($decision->message())->toBe(trans('messages.policy.oauth_in_use_by_integration'));
});

it('lets only the owner remove a connection nothing uses', function () {
    $owner = $this->createUser();
    $provider = connectedOAuthProvider($owner, 'google-owner-unused');

    expect(Gate::forUser($owner)->inspect('delete', $provider)->allowed())->toBeTrue()
        ->and(Gate::forUser($this->createUser())->inspect('delete', $provider)->allowed())->toBeFalse();
});
