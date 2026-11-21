<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Service\OAuth\OAuthFlowOrchestrator;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;

uses()->group('oauth');

/**
 * A provider can complete a sign-in and hand back no address at all.
 *
 * Facebook is the first provider that actually does this — its consent dialog
 * lets people untick the email permission and still return a successful
 * callback, and a phone-only Meta account has nothing to give. The payload
 * normaliser has always allowed it (Telegram integrations carry no email
 * either), so the *auth* flow is where it has to be refused.
 *
 * Before this guard the flow ran on to `strtolower(null)` and inserted an
 * account with an empty address: unusable, impossible to sign into, impossible
 * to register over because the address is taken, and a unique-constraint 500
 * for the next person it happened to. Refusing is the whole feature, so these
 * assert both halves — the response *and* that nothing was written.
 */

function authFlowWithoutEmail(array $overrides = []): Illuminate\Http\JsonResponse
{
    $orchestrator = app(OAuthFlowOrchestrator::class);

    // handleAuthenticationFlow is private, and reaching it through
    // processCallback would mean faking a provider token exchange to assert a
    // guard that runs before any of that matters.
    $method = (new ReflectionClass($orchestrator))->getMethod('handleAuthenticationFlow');
    $method->setAccessible(true);

    return $method->invoke($orchestrator, OAuthProviderService::Facebook, [
        // Shaped like what OAuthUserDataService::normalizeUserData() produces,
        // minus the address — that is the one thing under test.
        'name' => 'No Address Person',
        'provider_user_id' => 'fb-no-email',
        'email_verified' => true,
        'access_token' => 'access-token',
        'refresh_token' => null,
        'avatar' => null,
        'scopes' => [],
        ...$overrides,
    ], null, null);
}

beforeEach(function () {
    Cache::forget('formy:setup_done');
    Notification::fake();
    config(['formy.allow_public_registration' => true]);
});

it('refuses a sign-in that arrived without an address', function () {
    expect(authFlowWithoutEmail()->getStatusCode())->toBe(422);
});

it('names the provider and the way out, rather than failing silently', function () {
    $payload = authFlowWithoutEmail()->getData(true);

    expect($payload['error'])->toBe('oauth_email_missing')
        ->and($payload['message'])->toContain('Facebook');
});

it('creates no account at all', function () {
    $before = User::count();

    authFlowWithoutEmail();

    expect(User::count())->toBe($before);
});

it('treats an empty string the same as a missing key', function () {
    $before = User::count();

    expect(authFlowWithoutEmail(['email' => ''])->getStatusCode())->toBe(422)
        ->and(User::count())->toBe($before);
});

it('still lets a sign-in through when the address is present', function () {
    User::factory()->create(['email' => 'owner@example.com']);

    $response = authFlowWithoutEmail(['email' => 'has-address@example.com']);

    expect($response->getStatusCode())->not->toBe(422)
        ->and(User::whereEmail('has-address@example.com')->exists())->toBeTrue();
});

/**
 * The Hebrew copy was pasted into both locale files on the first pass. Every
 * other `oauth.*` entry in en/ is English, so a deployment running
 * APP_LOCALE=en would have shown Hebrew for this one message alone.
 */
it('says the same thing in each locale, in that locale', function () {
    $he = trans('messages.oauth.email_required', ['provider' => 'Facebook'], 'he');
    $en = trans('messages.oauth.email_required', ['provider' => 'Facebook'], 'en');

    expect($he)->not->toBe('messages.oauth.email_required')
        ->and($en)->not->toBe('messages.oauth.email_required')
        ->and($en)->not->toBe($he)
        // Both name the provider, which is the only thing the caller passes in.
        ->and($he)->toContain('Facebook')
        ->and($en)->toContain('Facebook')
        // No Hebrew left in the English copy.
        ->and(preg_match('/\p{Hebrew}/u', $en))->toBe(0);
});
