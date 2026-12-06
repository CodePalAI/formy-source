<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Notifications\VerifyEmail;
use App\Service\OAuth\OAuthUserService;
use App\Service\OAuth\OAuthContextService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\OAuthBrowser;

uses()->group('oauth', 'registration-policy');

/**
 * Creating an account through the Google button.
 *
 * This path was dead in production. OAuthUserService gated new accounts on
 * `config('app.self_hosted')` alone, and formy.co.il deliberately runs with
 * that flag on (it also drives ~15 unrelated behaviors) plus
 * FORMY_ALLOW_PUBLIC_REGISTRATION=true. Every new user who pressed "continue
 * with Google" got a 422. The suite never noticed because the same guard
 * short-circuited on `app()->environment() !== 'testing'`, so under test it was
 * skipped entirely. These cases configure the deployment explicitly instead.
 */

function googleSignUp(array $overrides = [], ?string $inviteToken = null): User
{
    return app(OAuthUserService::class)->findOrCreateUser([
        'name' => 'New Person',
        'email' => 'new-person@example.com',
        'provider_user_id' => 'google-9001',
        'email_verified' => true,
        ...$overrides,
    ], OAuthProviderService::Google, $inviteToken);
}

beforeEach(function () {
    Cache::forget('formy:setup_done');
    Notification::fake();
});

describe('on the hosted deployment', function () {
    beforeEach(function () {
        config(['app.self_hosted' => true]);
        config(['formy.allow_public_registration' => true]);
        // An existing owner, so this is not mistaken for first-run setup.
        User::factory()->create(['email' => 'owner@example.com']);
    });

    it('creates the account', function () {
        $user = googleSignUp();

        expect($user->exists)->toBeTrue()
            ->and($user->email)->toBe('new-person@example.com')
            ->and($user->new_user)->toBeTrue();
    });

    it('gives the new account a workspace', function () {
        expect(googleSignUp()->workspaces()->count())->toBe(1);
    });

    it('records the provider it signed up through', function () {
        expect(googleSignUp()->meta['signup_provider'])->toBe('google');
    });

    it('preserves the first touch held in redirect state, not the identity callback referrer', function () {
        $first = [
            'landing_page' => '/first',
            'referrer' => 'https://www.google.co.il/',
            'captured_at' => '2020-01-01T00:00:00Z',
        ];
        $state = OAuthBrowser::state(['intent' => 'auth', 'acquisition' => $first]);
        request()->merge(['state' => $state, 'acquisition' => ['landing_page' => '/register']]);
        request()->headers->set('referer', 'https://accounts.google.com/');

        $user = googleSignUp();
        expect($user->first_landing_page)->toBe('/first')
            ->and($user->first_referrer)->toBe($first['referrer'])
            ->and($user->acquisition_data['captured_at'])->toBe($first['captured_at'])
            ->and($user->acquisition_data['normalizer_version'])->toBe(3);
    });

    it('uses widget first touch for a new account and never rewrites it on a later sign-in', function () {
        $context = app(OAuthContextService::class);
        $context->storeWidgetContext(['acquisition' => [
            'landing_page' => '/login',
            'captured_at' => '2020-01-01T00:00:00Z',
            'referrer' => 'android-app://com.google.android.googlequicksearchbox/',
        ]]);
        $user = googleSignUp();
        $original = $user->getAttributes();
        expect($user->acquisition_data['classification_basis'])->toBe('google_app_proxy');

        $context->storeWidgetContext(['acquisition' => [
            'landing_page' => '/pricing',
            'utm_source' => 'facebook',
            'utm_medium' => 'paid_social',
        ]]);
        expect(googleSignUp()->id)->toBe($user->id);
        $user->refresh();
        foreach ([
            'acquisition_data', 'acquisition_channel', 'first_landing_page', 'first_referrer',
            'first_referrer_domain', 'first_utm_source', 'first_utm_medium', 'first_utm_campaign',
        ] as $key) {
            expect($user->getAttributes()[$key])->toBe($original[$key]);
        }
    });
});

describe('on a closed self-hosted instance', function () {
    beforeEach(function () {
        config(['app.self_hosted' => true]);
        config(['formy.allow_public_registration' => false]);
        User::factory()->create(['email' => 'owner@example.com']);
    });

    it('refuses an uninvited account', function () {
        expect(fn () => googleSignUp())
            ->toThrow(Symfony\Component\HttpKernel\Exception\HttpException::class);

        expect(User::whereEmail('new-person@example.com')->exists())->toBeFalse();
    });

    it('accepts an invited account, because the invite is the permission', function () {
        $invite = \App\Models\UserInvite::factory()->create([
            'email' => 'new-person@example.com',
            'status' => \App\Models\UserInvite::PENDING_STATUS,
        ]);

        expect(googleSignUp(inviteToken: $invite->token)->exists)->toBeTrue();
    });

    it('rolls the account back when the invite token is invalid', function () {
        expect(fn () => googleSignUp(inviteToken: 'not-a-real-invite'))
            ->toThrow(Illuminate\Http\Exceptions\HttpResponseException::class);

        expect(User::whereEmail('new-person@example.com')->exists())->toBeFalse();
    });
});

describe('the address the provider hands over', function () {
    beforeEach(function () {
        config(['app.self_hosted' => true]);
        config(['formy.allow_public_registration' => true]);
        User::factory()->create(['email' => 'owner@example.com']);
    });

    it('is trusted as verified when the provider vouches for it', function () {
        expect(googleSignUp(['email_verified' => true])->email_verified_at)->not->toBeNull();
    });

    /**
     * Google reports `email_verified: false` for some Workspace-managed
     * accounts, i.e. an address the signer may not actually control. Minting a
     * pre-verified Formy account from that is the very account-takeover the
     * existing-user branch of this service is careful to refuse, so the
     * new-user branch must not hand it out either.
     */
    it('is not treated as verified when the provider declines to vouch', function () {
        $user = googleSignUp(['email_verified' => false]);

        expect($user->exists)->toBeTrue()
            ->and($user->email_verified_at)->toBeNull();
    });

    it('is not treated as verified when the provider says nothing at all', function () {
        $data = [
            'name' => 'Quiet Provider',
            'email' => 'quiet@example.com',
            'provider_user_id' => 'google-9002',
        ];

        $user = app(OAuthUserService::class)
            ->findOrCreateUser($data, OAuthProviderService::Google);

        expect($user->email_verified_at)->toBeNull();
    });

    /**
     * An account that could not be marked verified still has to be able to
     * become verified, or it can never publish a form.
     */
    it('sends our own verification email when the account lands unverified', function () {
        $user = googleSignUp(['email_verified' => false]);

        Notification::assertSentTo($user, VerifyEmail::class);
    });

    it('sends no verification email when the provider already vouched', function () {
        googleSignUp(['email_verified' => true]);

        Notification::assertNothingSent();
    });
});
