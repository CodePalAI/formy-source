<?php

use App\Integrations\OAuth\OAuthProviderService;
use App\Models\License;
use App\Models\User;
use App\Models\UserInvite;
use App\Models\Workspace;
use App\Rules\ValidReCaptcha;
use App\Service\Acquisition\SignupRefAttribution;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Tests\Helpers\OAuthBrowser;

beforeEach(function () {
    Cache::flush();
    Notification::fake();
    Http::preventStrayRequests();
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])]);
    config(['formy.allow_public_registration' => true]);
    User::factory()->create(['email' => 'existing-owner@example.com']);
});

function signupRefRegistration(array $extra = []): array
{
    return $extra + [
        'name' => 'Synthetic signup', 'email' => 'signup-ref@business-fixture.invalid',
        'password' => 'Abcd@1234', 'password_confirmation' => 'Abcd@1234', 'agree_terms' => true,
        'g-recaptcha-response' => 'synthetic',
    ];
}

function signupRefOAuthIdentity(): array
{
    return [
        'name' => 'Synthetic signup', 'email' => 'signup-ref@business-fixture.invalid',
        'email_verified' => true, 'provider_user_id' => 'synthetic-signup-ref',
        'access_token' => 'synthetic-access', 'refresh_token' => null, 'avatar' => null, 'scopes' => [],
    ];
}

function signupRefUser(): User
{
    return User::whereEmail('signup-ref@business-fixture.invalid')->sole();
}

it('classifies refs into allowlisted canonical values, withheld input, none and not sent', function (bool $sent, mixed $value, ?string $column, string $status, ?string $raw) {
    $capture = SignupRefAttribution::capture($sent, $value);
    expect($capture['signup_ref'])->toBe($column)
        ->and($capture['data'])->toMatchArray(['version' => 1, 'status' => $status, 'value' => $column, 'raw' => $raw])
        ->and(SignupRefAttribution::reported($capture['signup_ref']))->toBe($column ?? 'unknown');
})->with([
    'homepage hero' => [true, 'home_hero', 'home_hero', 'recorded', 'home_hero'],
    'AI-referral confirmation strip' => [true, 'ai_confirmation', 'ai_confirmation', 'recorded', 'ai_confirmation'],
    'template slug in a home ref' => [true, 'home_start_price-quote-form-template', 'home_start_price_quote_form_template', 'recorded', 'home_start_price-quote-form-template'],
    'form badge on the thank-you screen' => [true, 'badge_thank_you', 'badge_thank_you', 'recorded', 'badge_thank_you'],
    'hyphenated compare slug' => [true, 'compare_google-forms', 'compare_google_forms', 'recorded', 'compare_google-forms'],
    'template detail page' => [true, 'templates_detail', 'templates_detail', 'recorded', 'templates_detail'],
    'singular template family' => [true, 'template_detail', 'other_recorded', 'withheld', 'template_detail'],
    'facts page' => [true, 'about_facts', 'about_facts', 'recorded', 'about_facts'],
    'integrations directory' => [true, 'integrations_hero_primary', 'integrations_hero_primary', 'recorded', 'integrations_hero_primary'],
    'help center hub' => [true, 'help', 'help', 'recorded', 'help'],
    'help center article' => [true, 'help_add-calculated-field', 'help_add_calculated_field', 'recorded', 'help_add-calculated-field'],
    'changelog hub' => [true, 'changelog_index', 'changelog_index', 'recorded', 'changelog_index'],
    'changelog monthly digest' => [true, 'changelog_2026_10', 'changelog_2026_10', 'recorded', 'changelog_2026_10'],
    'workflow guides hub' => [true, 'guides', 'guides', 'recorded', 'guides'],
    'workflow guide' => [true, 'guides_employee-onboarding', 'guides_employee_onboarding', 'recorded', 'guides_employee-onboarding'],
    'developer docs hub' => [true, 'developers', 'developers', 'recorded', 'developers'],
    'developer doc' => [true, 'developers_signing-requests', 'developers_signing_requests', 'recorded', 'developers_signing-requests'],
    'case and whitespace' => [true, '  Pricing_Org_Quote ', 'pricing_org_quote', 'recorded', 'Pricing_Org_Quote'],
    'partner link' => [true, 'partner_Example-Office', 'partner_example_office', 'recorded', 'partner_Example-Office'],
    'customer referral link' => [true, 'referral_k7m2q9', 'referral_k7m2q9', 'recorded', 'referral_k7m2q9'],
    'unknown family' => [true, 'private-person', 'other_recorded', 'withheld', 'private-person'],
    'email address' => [true, 'person@example.test', 'other_recorded', 'withheld', 'person@example.test'],
    'url' => [true, 'https://evil.example/?ref=home_hero', 'other_recorded', 'withheld', 'https://evil.example/?ref=home_hero'],
    'double underscore' => [true, 'home__hero', 'other_recorded', 'withheld', 'home__hero'],
    'leading digit' => [true, '1home', 'other_recorded', 'withheld', '1home'],
    'repeated query value' => [true, ['home_hero', 'pricing_hero'], 'other_recorded', 'withheld', null],
    'control characters' => [true, "home_\u{0000}hero", 'other_recorded', 'withheld', 'home_hero'],
    'too long' => [true, 'home_'.str_repeat('a', 92), 'other_recorded', 'withheld', 'home_'.str_repeat('a', 92)],
    'empty' => [true, '', 'none', 'none', null],
    'null' => [true, null, 'none', 'none', null],
    'not sent' => [false, null, null, 'not_sent', null],
]);

it('caps the retained raw value and accepts the longest allowed ref', function () {
    expect(SignupRefAttribution::canonical('home_'.str_repeat('a', 91)))->toBe('home_'.str_repeat('a', 91))
        ->and(SignupRefAttribution::canonical('home_'.str_repeat('a', 92)))->toBeNull();
    $capture = SignupRefAttribution::capture(true, str_repeat('x', 5000));
    expect($capture['signup_ref'])->toBe('other_recorded')->and($capture['data']['raw'])->toBeNull();
    $capture = SignupRefAttribution::capture(true, str_repeat('x', 300));
    expect(mb_strlen($capture['data']['raw']))->toBe(SignupRefAttribution::RAW_MAX_LENGTH);
});

it('falls back to the allowlisted template-intention ref only when the request names none', function () {
    $intention = '/register?template=price-quote-form-template&ref=compare_google-forms';
    expect(SignupRefAttribution::capture(true, null, $intention))->toMatchArray([
        'signup_ref' => 'compare_google_forms',
    ])->and(SignupRefAttribution::capture(true, null, $intention)['data'])->toMatchArray([
        'basis' => 'template_intention', 'raw' => 'compare_google-forms',
    ])->and(SignupRefAttribution::capture(false, null, $intention)['signup_ref'])->toBe('compare_google_forms')
        ->and(SignupRefAttribution::capture(true, 'home_hero', $intention)['signup_ref'])->toBe('home_hero')
        ->and(SignupRefAttribution::capture(true, null, '/register?ref=private-person')['signup_ref'])->toBe('none');
});

it('records the ref on a credentials signup next to first-touch acquisition, admin-only', function () {
    $this->postJson('/register', signupRefRegistration([
        'signup_ref' => 'home_hero',
        'acquisition' => ['landing_page' => '/', 'referrer' => 'https://www.google.co.il/'],
    ]))->assertSuccessful()->assertJsonMissingPath('user.signup_ref');
    $user = signupRefUser();
    expect($user->signup_ref)->toBe('home_hero')
        ->and($user->acquisition_channel)->toBe('organic')
        ->and($user->acquisition_data['normalizer_version'])->toBe(3)
        ->and($user->acquisition_data['signup_ref'])->toBe([
            'version' => 1, 'status' => 'recorded', 'basis' => 'request', 'value' => 'home_hero', 'raw' => 'home_hero',
        ])
        ->and($user->toArray())->not->toHaveKey('signup_ref');
});

it('never blocks a credentials signup over a malformed ref', function (mixed $value, string $expected) {
    $this->postJson('/register', signupRefRegistration(['signup_ref' => $value]))->assertSuccessful();
    expect(signupRefUser()->signup_ref)->toBe($expected);
})->with([
    'unknown' => ['private-person', 'other_recorded'],
    'array' => [['home_hero', 'x'], 'other_recorded'],
    'number' => [42, 'other_recorded'],
    'empty' => ['', 'none'],
    'null' => [null, 'none'],
]);

it('leaves an old client that sends no key unknown rather than none', function () {
    $this->postJson('/register', signupRefRegistration())->assertSuccessful();
    $user = signupRefUser();
    expect($user->signup_ref)->toBeNull()
        ->and($user->acquisition_data['signup_ref']['status'])->toBe('not_sent')
        ->and(SignupRefAttribution::reported($user->signup_ref))->toBe('unknown');
});

it('recovers a template-intent signup ref from the auth intention', function () {
    $this->postJson('/register', signupRefRegistration([
        'signup_ref' => null,
        'template_intention' => '/register?template=restaurant-table-request-form-template&ref=compare_jotform',
    ]))->assertSuccessful();
    expect(signupRefUser()->signup_ref)->toBe('compare_jotform')
        ->and(signupRefUser()->acquisition_data['signup_ref']['basis'])->toBe('template_intention');
});

it('keeps the AI-referral strip ref through a template-intent signup', function () {
    $intention = '/register?template=price-quote-form-template&ref=ai_confirmation';
    expect(SignupRefAttribution::capture(true, null, $intention))->toMatchArray([
        'signup_ref' => 'ai_confirmation',
    ])->and(SignupRefAttribution::capture(true, null, $intention)['data']['basis'])->toBe('template_intention');
});

it('records the ref on an invited signup', function () {
    $workspace = Workspace::factory()->create();
    $invite = UserInvite::inviteUser('signup-ref@business-fixture.invalid', User::ROLE_USER, $workspace);
    $this->postJson('/register', signupRefRegistration([
        'invite_token' => $invite->token, 'signup_ref' => 'pricing_org_quote',
    ]))->assertSuccessful();
    $user = signupRefUser();
    expect($user->signup_ref)->toBe('pricing_org_quote')
        ->and($user->workspaces->pluck('id'))->toContain($workspace->id);
});

it('records the ref on an AppSumo signup', function () {
    $license = License::create([
        'license_key' => 'signup-ref-license', 'license_provider' => 'appsumo',
        'status' => License::STATUS_ACTIVE, 'meta' => ['tier' => 1],
    ]);
    $this->postJson('/register', signupRefRegistration([
        'appsumo_license' => encrypt($license->id), 'signup_ref' => 'pricing_hero',
    ]))->assertSuccessful();
    expect(signupRefUser()->signup_ref)->toBe('pricing_hero')
        ->and($license->fresh()->user_id)->toBe(signupRefUser()->id);
});

it('classifies the ref when an OAuth redirect starts and records it on the new account', function () {
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
        ->with(OAuthProviderService::Google)->andReturn(signupRefOAuthIdentity());
    $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', [
        'intent' => 'auth', 'signup_ref' => 'Home_Templates_Price-Quote', 'acquisition' => ['landing_page' => '/'],
    ])->assertSuccessful())->json('state');
    expect(app(OAuthContextService::class)->getContext($state)['signup_ref'])->toMatchArray([
        'signup_ref' => 'home_templates_price_quote',
    ]);
    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic'])
        ->assertSuccessful()->assertJsonPath('new_user', true);
    $user = signupRefUser();
    expect($user->signup_ref)->toBe('home_templates_price_quote')
        ->and($user->meta['signup_provider'])->toBe('google')
        ->and($user->acquisition_data['signup_ref']['raw'])->toBe('Home_Templates_Price-Quote');
});

it('credits a partner or referring customer on credentials, OAuth and One Tap signups', function (string $method, string $sent, string $expected) {
    if ($method === 'credentials') {
        $this->postJson('/register', signupRefRegistration(['signup_ref' => $sent]))->assertSuccessful();
    } elseif ($method === 'oauth') {
        $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')->andReturn(signupRefOAuthIdentity());
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'auth', 'signup_ref' => $sent])->assertSuccessful())->json('state');
        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic'])
            ->assertSuccessful()->assertJsonPath('new_user', true);
    } else {
        $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')->andReturn(signupRefOAuthIdentity());
        $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
            'intent' => 'auth', 'credential' => 'synthetic', 'signup_ref' => $sent,
        ])->assertSuccessful()->assertJsonPath('new_user', true);
    }
    $user = signupRefUser();
    expect($user->signup_ref)->toBe($expected)
        ->and($user->acquisition_data['signup_ref']['status'])->toBe('recorded')
        ->and(SignupRefAttribution::reported($user->signup_ref))->toBe($expected);
})->with([
    'partner by email' => ['credentials', 'partner_example_office', 'partner_example_office'],
    'partner by Google redirect' => ['oauth', 'Partner_Example-Office', 'partner_example_office'],
    'customer referral by One Tap' => ['one_tap', 'referral_k7m2q9', 'referral_k7m2q9'],
]);

it('uses a template-intent OAuth ref and leaves pre-capture redirect state unknown', function (array $context, ?string $expected) {
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')->andReturn(signupRefOAuthIdentity());
    if (array_key_exists('signup_ref', $context)) {
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'auth', ...$context])->assertSuccessful())->json('state');
    } else {
        $state = OAuthBrowser::state(['intent' => 'auth', ...$context]);
    }
    $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic'])->assertSuccessful();
    expect(signupRefUser()->signup_ref)->toBe($expected);
})->with([
    'template intention' => [[
        'signup_ref' => null, 'intention' => '/register?template=restaurant-table-request-form-template&ref=compare_tally',
    ], 'compare_tally'],
    'template detail intention' => [[
        'signup_ref' => null, 'intention' => '/register?template=restaurant-table-request-form-template&ref=templates_detail',
    ], 'templates_detail'],
    'no ref on the page' => [['signup_ref' => null], 'none'],
    'context stored before capture shipped' => [['intention' => '/register'], null],
]);

it('records a Google One Tap ref from widget context, not a stray redirect state', function () {
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')->once()->andReturn(signupRefOAuthIdentity());
    $foreign = $this->postJson('/oauth/connect/google', ['intent' => 'auth', 'signup_ref' => 'compare_tofsy'])
        ->assertSuccessful()->json('state');
    $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
        'intent' => 'auth', 'credential' => 'synthetic', 'state' => $foreign, 'signup_ref' => 'home_hero',
    ])->assertSuccessful()->assertJsonPath('new_user', true);
    expect(signupRefUser()->signup_ref)->toBe('home_hero')
        ->and(app(OAuthContextService::class)->getWidgetContext())->toBeNull();
});

it('does not rewrite the signup ref when an existing account signs in with OAuth', function () {
    $this->postJson('/register', signupRefRegistration(['signup_ref' => 'home_hero']))->assertSuccessful();
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')->andReturn(signupRefOAuthIdentity());
    $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
        'intent' => 'auth', 'credential' => 'synthetic', 'signup_ref' => 'pricing_hero',
    ]);
    expect(signupRefUser()->signup_ref)->toBe('home_hero');
});
