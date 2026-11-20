<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\User;
use App\Service\Auth\SignupIntentResolver;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\OAuthBrowser;

beforeEach(function () {
    Notification::fake();
    config(['formy.allow_public_registration' => true]);
});

function signupIntentPayload(array $extra = []): array
{
    return $extra + [
        'name' => 'Intent Fixture',
        'email' => 'intent@intent-fixture.invalid',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
    ];
}

function signupIntentUser(string $email = 'intent@intent-fixture.invalid'): User
{
    return User::where('email', $email)->sole();
}

it('records what a credentials sign-up came for', function (array $extra, string $intent, ?string $slug) {
    $this->postJson('/register', signupIntentPayload($extra))->assertSuccessful();

    $user = signupIntentUser();
    expect($user->signup_intent)->toBe($intent)
        ->and($user->signup_template_slug)->toBe($slug);
})->with([
    'a public template' => [
        ['template_intention' => '/register?template=health-declaration-form-template&ref=templates_detail'],
        'template', 'health-declaration-form-template',
    ],
    'a template slug that is not a public template' => [
        ['template_intention' => '/register?template=no-such-template-anywhere'],
        'general', null,
    ],
    'a signing landing page' => [
        ['acquisition' => ['landing_page' => '/features/send-for-signature', 'referrer' => 'https://www.google.co.il/']],
        'signing', null,
    ],
    'a signing page below the prefix' => [
        ['acquisition' => ['landing_page' => '/signing/abc123/']],
        'signing', null,
    ],
    'a page that only starts with the same letters' => [
        ['acquisition' => ['landing_page' => '/signing-legal-research']],
        'general', null,
    ],
    'a checkout plan' => [
        ['template_intention' => '/register?plan=pro&yearly=true'],
        'plan', null,
    ],
    'an AI assistant' => [
        ['acquisition' => ['landing_page' => '/pricing', 'referrer' => 'https://chatgpt.com/']],
        'ai', null,
    ],
    'nothing in particular' => [[], 'general', null],
]);

it('lets the most specific intent win', function () {
    $this->postJson('/register', signupIntentPayload([
        'template_intention' => '/register?template=rental-agreement-form-template&plan=pro',
        'acquisition' => ['landing_page' => '/features/digital-signature', 'referrer' => 'https://chatgpt.com/'],
    ]))->assertSuccessful();

    expect(signupIntentUser()->signup_intent)->toBe('template')
        ->and(signupIntentUser()->signup_template_slug)->toBe('rental-agreement-form-template');
});

it('records an invited member as invited whatever else the request carries', function () {
    $invite = $this->createUserInvite(['email' => 'intent@intent-fixture.invalid', 'token' => 'synthetic-invite-token']);

    $this->postJson('/register', signupIntentPayload([
        'invite_token' => $invite->token,
        'template_intention' => '/register?template=health-declaration-form-template',
    ]))->assertSuccessful();

    expect(signupIntentUser()->signup_intent)->toBe('invited')
        ->and(signupIntentUser()->signup_template_slug)->toBeNull();
});

it('reads the template from the OAuth intention', function () {
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
        ->with(OAuthProviderService::Google)->andReturn([
            'name' => 'Intent Google', 'email' => 'google@intent-fixture.invalid', 'email_verified' => true,
            'provider_user_id' => 'synthetic-intent-google', 'access_token' => 'synthetic', 'refresh_token' => null,
            'avatar' => null, 'scopes' => [],
        ]);
    $state = OAuthBrowser::state([
        'intent' => 'auth', 'intention' => '/register?template=work-completion-confirmation-form-template',
    ]);

    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])->assertSuccessful();

    $user = signupIntentUser('google@intent-fixture.invalid');
    expect($user->signup_intent)->toBe('template')
        ->and($user->signup_template_slug)->toBe('work-completion-confirmation-form-template');
});

it('reads a checkout plan from the One Tap intention', function () {
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')->andReturn([
        'name' => 'Intent OneTap', 'email' => 'onetap@intent-fixture.invalid', 'email_verified' => true,
        'provider_user_id' => 'synthetic-intent-onetap', 'access_token' => 'synthetic', 'refresh_token' => null,
        'avatar' => null, 'scopes' => [],
    ]);

    $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
        'intent' => 'auth', 'credential' => 'synthetic', 'intention' => '/register?plan=basic',
    ])->assertSuccessful();

    expect(signupIntentUser('onetap@intent-fixture.invalid')->signup_intent)->toBe('plan');
});

it('gives an account created outside a sign-up request the general intent and never overrides one set', function () {
    $plain = User::factory()->create();
    $preset = new User(['name' => 'Preset', 'email' => 'preset@intent-fixture.invalid', 'password' => bcrypt('Abcd@1234')]);
    $preset->signup_intent = SignupIntentResolver::INVITED;
    $preset->save();

    expect($plain->signup_intent)->toBe('general')
        ->and($preset->fresh()->signup_intent)->toBe('invited');
});

it('keeps what the account came for out of the payload its owner receives', function () {
    $this->postJson('/register', signupIntentPayload([
        'template_intention' => '/register?template=health-declaration-form-template',
    ]))->assertSuccessful()
        ->assertJsonMissingPath('user.signup_intent')
        ->assertJsonMissingPath('user.signup_template_slug');
});
