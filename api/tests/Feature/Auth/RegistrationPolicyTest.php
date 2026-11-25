<?php

use App\Models\User;
use App\Service\Auth\RegistrationPolicy;
use Illuminate\Support\Facades\Cache;

uses()->group('auth', 'registration-policy');

/**
 * The rules that decide whether a brand-new account may be created.
 *
 * These used to be spelled out twice - once in RegisterController, once in
 * OAuthUserService - and the copies disagreed. The disagreement was invisible
 * in the test suite because the OAuth copy short-circuited on
 * `app()->environment() !== 'testing'`, so the branch that broke production was
 * literally never executed under test. There is no such escape hatch here: the
 * cases below run the same code the deployment runs.
 */

function registrationPolicy(): RegistrationPolicy
{
    return app(RegistrationPolicy::class);
}

beforeEach(function () {
    Cache::forget('formy:setup_done');
});

describe('hosted deployment (self-hosted flag on, public registration opted in)', function () {
    beforeEach(function () {
        // The exact shape formy.co.il runs in.
        config(['app.self_hosted' => true]);
        config(['formy.allow_public_registration' => true]);
    });

    it('accepts a new account even once the instance has users', function () {
        User::factory()->create();

        expect(registrationPolicy()->allowsNewAccount())->toBeTrue();
    });

    it('requires terms consent', function () {
        expect(registrationPolicy()->requiresTermsConsent())->toBeTrue();
    });
});

describe('managed cloud deployment (self-hosted flag off)', function () {
    beforeEach(function () {
        config(['app.self_hosted' => false]);
        config(['formy.allow_public_registration' => false]);
    });

    it('accepts a new account', function () {
        User::factory()->create();

        expect(registrationPolicy()->allowsNewAccount())->toBeTrue();
    });

    it('requires terms consent', function () {
        expect(registrationPolicy()->requiresTermsConsent())->toBeTrue();
    });
});

describe('closed self-hosted deployment', function () {
    beforeEach(function () {
        config(['app.self_hosted' => true]);
        config(['formy.allow_public_registration' => false]);
    });

    it('accepts the very first account, so the instance can be set up', function () {
        expect(registrationPolicy()->allowsNewAccount())->toBeTrue();
    });

    it('refuses an uninvited account once the instance has an owner', function () {
        User::factory()->create();

        expect(registrationPolicy()->allowsNewAccount())->toBeFalse();
    });

    it('accepts an invited account', function () {
        User::factory()->create();

        expect(registrationPolicy()->allowsNewAccount(hasInvite: true))->toBeTrue();
    });

    it('does not require terms consent for its own staff', function () {
        expect(registrationPolicy()->requiresTermsConsent())->toBeFalse();
    });

    /**
     * The controller used to gate on `array_key_exists('invite_token', $data)`
     * while WorkspaceInviteService treats an empty token as "no invite at all"
     * and quietly provisions a personal workspace. Sending one null field was
     * therefore enough to register on an instance whose operator had closed
     * registration.
     */
    it('does not accept a null invite token as an invitation', function () {
        User::factory()->create();

        expect(registrationPolicy()->allowsFromRegistrationPayload(['invite_token' => null]))->toBeFalse();
        expect(registrationPolicy()->allowsFromRegistrationPayload(['invite_token' => '']))->toBeFalse();
    });

    it('accepts a payload carrying a real invite token', function () {
        User::factory()->create();

        expect(registrationPolicy()->allowsFromRegistrationPayload(['invite_token' => 'a-real-token']))->toBeTrue();
    });
});
