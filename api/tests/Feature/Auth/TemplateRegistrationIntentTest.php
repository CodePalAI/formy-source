<?php

use App\Models\AdminAuditLog;
use App\Models\User;
use App\Integrations\OAuth\OAuthProviderService;
use App\Service\OAuth\OAuthContextService;
use App\Service\OAuth\OAuthUserDataService;
use App\Service\OAuth\OAuthUserService;
use App\Service\Marketing\MetaConversions;
use App\Events\Models\UserCreated;
use Illuminate\Auth\Events\Registered;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Tests\Helpers\AppleSignIn;
use Tests\Helpers\OAuthBrowser;
use App\Service\OAuth\OAuthFlowOrchestrator;

beforeEach(function () {
    Notification::fake();
    Queue::fake();
    Http::preventStrayRequests();
    config([
        'formy.allow_public_registration' => true, 'audit.enabled' => true,
        'audit.categories.auth' => true, 'audit.sample_rates.auth' => 1,
        'opnform.admin_emails' => [], 'opnform.moderator_emails' => [], 'opnform.template_editor_emails' => [],
    ]);
    User::factory()->create(['email' => 'existing-owner@example.com']);
});

function templateRegistrationFixture(array $extra = []): array
{
    return $extra + [
        'name' => 'Synthetic buyer', 'email' => 'buyer@business-fixture.invalid',
        'password' => 'Abcd@1234', 'password_confirmation' => 'Abcd@1234', 'agree_terms' => true,
    ];
}

it('records a bounded credentials registration declaration without attaching anonymous history', function () {
    $this->postJson('/register', templateRegistrationFixture([
        'template_intention' => '/register?template=restaurant-table-request-form-template&ref=compare_jotform&email=PRIVATE',
    ]), ['X-Formy-Visitor' => 'shared-visitor'])->assertSuccessful();
    $event = AdminAuditLog::where('action', 'auth.registered')->sole();
    expect($event->meta['template_registration'])->toEqual([
        'contract' => 'template-registration-v1', 'status' => 'public_template',
        'slug' => 'restaurant-table-request-form-template', 'ref' => 'compare_jotform', 'destination' => 'template',
    ]);
    expect(json_encode($event->meta['template_registration']))->not->toContain('PRIVATE');
});

it('keeps paid precedence distinct from the declared template', function () {
    $this->postJson('/register', templateRegistrationFixture([
        'template_intention' => '/register?template=restaurant-table-request-form-template&plan=pro&yearly=true',
    ]))->assertSuccessful();
    expect(AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration']['destination'])->toBe('checkout');
});

it('does not read a supplied OAuth state from an unrelated credentials route', function () {
    $state = OAuthBrowser::state([
        'intent' => 'auth', 'intention' => '/register?template=restaurant-table-request-form-template',
    ]);
    $this->postJson('/register', templateRegistrationFixture(['state' => $state]))->assertSuccessful();
    expect(AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration']['status'])->toBe('unknown');
    expect(app(OAuthContextService::class)->getContext($state))->not->toBeNull();
});

function templateOAuthBuyer(): array
{
    return [
        'name' => 'Synthetic buyer', 'email' => 'buyer@business-fixture.invalid',
        'email_verified' => true, 'provider_user_id' => 'synthetic-template-buyer',
        'access_token' => 'synthetic-access', 'refresh_token' => null, 'avatar' => null, 'scopes' => [],
    ];
}

it('records the actual redirect OAuth registration intent but not a returning login as registration', function () {
    $registered = [];
    $created = [];
    Event::listen(Registered::class, function ($event) use (&$registered) {
        $registered[] = $event->user->id;
    });
    Event::listen(UserCreated::class, function ($event) use (&$created) {
        $created[] = $event->user->id;
    });
    $meta = $this->spy(MetaConversions::class);
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
        ->with(OAuthProviderService::Google)->twice()->andReturn(templateOAuthBuyer());
    foreach ([true, false] as $new) {
        $state = OAuthBrowser::state([
            'intent' => 'auth', 'intention' => '/register?template=restaurant-table-request-form-template',
        ]);
        $this->postJson(route('oauth.callback', 'google'), ['code' => 'synthetic', 'state' => $state])
            ->assertSuccessful()->assertJsonPath('new_user', $new);
    }
    $event = AdminAuditLog::where('action', 'auth.registered')->sole();
    expect($event->meta['template_registration']['slug'])->toBe('restaurant-table-request-form-template')
        ->and($event->meta['template_registration']['destination'])->toBe('template');
    expect($registered)->toHaveCount(1)->and($created)->toHaveCount(1);
    expect(Queue::pushed(CallQueuedListener::class, fn ($job) => $job->class === \App\Listeners\Email\AnnounceUserRegistered::class
        && $job->data[0]->user->id === $event->actor_id))->toHaveCount(1);
    $meta->shouldHaveReceived('recordRegistration')->once();
    Notification::assertNothingSent();
});

/**
 * Apple returns through a form_post bridge before reaching oauth.callback.
 * registrationIntent() reads the template intent only on that route, so the
 * account must be created there and nowhere earlier, or the sign-up loses its
 * template, the post-signup template redirect and the tailored welcome.
 */
it('keeps the template intent of an Apple sign-up, which still completes on oauth.callback', function () {
    AppleSignIn::configure();
    $intention = '/register?template=restaurant-table-request-form-template&ref=compare_jotform';

    AppleSignIn::signIn(
        ['email' => 'x7k2abcd9q@privaterelay.appleid.com', 'is_private_email' => 'true'],
        ['name' => ['firstName' => 'Synthetic', 'lastName' => 'Buyer']],
        ['intention' => $intention],
    )->assertSuccessful()
        ->assertJsonPath('new_user', true)
        ->assertJsonPath('auth_intention', $intention);

    expect(AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration'])->toEqual([
        'contract' => 'template-registration-v1', 'status' => 'public_template',
        'slug' => 'restaurant-table-request-form-template', 'ref' => 'compare_jotform', 'destination' => 'template',
    ]);
    expect(User::whereEmail('x7k2abcd9q@privaterelay.appleid.com')->sole()->name)->toBe('Synthetic Buyer');
});

it('uses bounded widget auth context rather than an optional redirect state', function () {
    $registered = [];
    Event::listen(Registered::class, function ($event) use (&$registered) {
        $registered[] = $event->user->id;
    });
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')
        ->once()->andReturn(templateOAuthBuyer());
    $foreign = OAuthBrowser::state([
        'intent' => 'auth', 'intention' => '/register?template=different-template',
    ]);
    $expected = '/register?template=restaurant-table-request-form-template&plan=pro&yearly=true';
    $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
        'intent' => 'auth', 'credential' => 'synthetic', 'state' => $foreign,
        'intention' => $expected.'&email=PRIVATE',
    ])->assertSuccessful()->assertJsonPath('auth_intention', $expected);
    expect(AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration'])->toMatchArray([
        'slug' => 'restaurant-table-request-form-template', 'destination' => 'checkout',
    ]);
    expect(app(OAuthContextService::class)->getContext($foreign))->not->toBeNull()
        ->and(app(OAuthContextService::class)->getWidgetContext())->toBeNull();
    expect($registered)->toHaveCount(1);
    Notification::assertNothingSent();
});

it('does not emit registration for a race-loser user resolution or an integration callback', function (bool $integration) {
    $user = $this->createUser(['email' => 'buyer@business-fixture.invalid']);
    $registered = [];
    Event::listen(Registered::class, function ($event) use (&$registered) {
        $registered[] = $event->user->id;
    });
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')->once()->andReturn(templateOAuthBuyer());
    if ($integration) {
        $this->actingAs($user);
    } else {
        $user->new_user = false;
        $this->mock(OAuthUserService::class)->shouldReceive('findOrCreateUser')->once()->andReturn($user);
    }
    $state = OAuthBrowser::state([
        'intent' => $integration ? 'integration' : 'auth', 'intention' => '/register?template=restaurant-table-request-form-template',
        OAuthFlowOrchestrator::CONTEXT_INITIATOR_KEY => $integration ? $user->id : null,
    ]);
    $response = $this->postJson(route('oauth.callback', 'google'), ['code' => 'synthetic', 'state' => $state])->assertSuccessful();
    if (!$integration) {
        $response->assertJsonPath('new_user', false);
    }
    expect($registered)->toBeEmpty()
        ->and(AdminAuditLog::where('action', 'auth.registered')->count())->toBe(0);
})->with([false, true]);

it('keeps actual invitation precedence ahead of both paid and template declarations', function () {
    $invite = \App\Models\UserInvite::factory()->create([
        'email' => 'buyer@business-fixture.invalid', 'status' => \App\Models\UserInvite::PENDING_STATUS,
    ]);
    $this->postJson('/register', templateRegistrationFixture([
        'invite_token' => $invite->token,
        'template_intention' => '/register?template=restaurant-table-request-form-template&plan=pro&yearly=true',
    ]))->assertSuccessful();
    expect(AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration']['destination'])->toBe('invited');
});

it('leaves malformed or private registration context unknown or unavailable without retaining rejected identifiers', function (mixed $intention, string $status) {
    $this->postJson('/register', templateRegistrationFixture([
        'template_intention' => $intention, 'state' => ['unrelated' => 'state'],
    ]))->assertSuccessful();
    $meta = AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration'];
    expect($meta['status'])->toBe($status)->and($meta)->not->toHaveKey('slug');
})->with([
    [['template' => 'private'], 'unknown'],
    ['/forms/private/edit?template=restaurant-table-request-form-template', 'unknown'],
    ['/register?template=unavailable-template', 'unavailable'],
]);

it('keeps a returning One Tap account pending at 2FA without a second registration or full token', function () {
    $this->createUser(['email' => 'buyer@business-fixture.invalid']);
    $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')->once()->andReturn(templateOAuthBuyer());
    $this->mock(\App\Service\Auth\TwoFactorAuthService::class, function ($mock) {
        $mock->shouldReceive('requiresVerification')->once()->andReturn(true);
        $mock->shouldReceive('storePendingAuth')->once()->andReturn('synthetic-pending');
    });
    $intention = '/register?template=restaurant-table-request-form-template&plan=pro&yearly=true';
    $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
        'intent' => 'auth', 'credential' => 'synthetic', 'intention' => $intention,
    ])->assertStatus(422)->assertJsonPath('requires_2fa', true)
        ->assertJsonPath('auth_intention', $intention)->assertJsonMissingPath('token');
    $this->assertGuest('api');
    expect(AdminAuditLog::where('action', 'auth.registered')->count())->toBe(0);
});

it('roundtrips the exact feature comparison or quote reference with its public template', function (string $ref, string $template, string $method) {
    $intention = '/register?template='.$template.'&ref='.$ref;
    $buyer = array_replace(templateOAuthBuyer(), ['email' => 'employment-owner@business.test']);

    if ($method === 'credentials') {
        $this->postJson('/register', templateRegistrationFixture([
            'email' => $buyer['email'],
            'template_intention' => $intention,
        ]))->assertSuccessful();
    } elseif ($method === 'redirect') {
        $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
            ->with(OAuthProviderService::Google)->once()->andReturn($buyer);
        $state = OAuthBrowser::state(['intent' => 'auth', 'intention' => $intention]);
        $this->postJson(route('oauth.callback', 'google'), ['code' => 'synthetic', 'state' => $state])
            ->assertSuccessful()->assertJsonPath('auth_intention', $intention);
    } else {
        $this->mock(OAuthUserDataService::class)->shouldReceive('extractFromWidget')
            ->once()->andReturn($buyer);
        $this->postJson(route('oauth.widget.callback', 'google_one_tap'), [
            'intent' => 'auth', 'credential' => 'synthetic', 'intention' => $intention,
        ])->assertSuccessful()->assertJsonPath('auth_intention', $intention);
    }

    expect(AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration'])->toMatchArray([
        'status' => 'public_template',
        'slug' => $template,
        'ref' => $ref,
        'destination' => 'template',
    ]);
})->with([
    ['features_send_for_signature', 'employment-agreement-form-template'],
    ['features_send_for_signature_final', 'employment-agreement-form-template'],
    ['compare_microsoft-forms', 'employment-agreement-form-template'],
    ['tools_price_quote_generator', 'price-quote-form-template'],
    ['templates_form101_season', 'employment-agreement-form-template'],
    ['templates_form101_season', 'employee-equipment-handover-form-template'],
    ['templates_detail', 'employment-agreement-form-template'],
])
    ->with(['credentials', 'redirect', 'widget']);

it('does not persist a feature or comparison reference without a public template selection', function (string $ref, string $selection, string $status) {
    $this->postJson('/register', templateRegistrationFixture([
        'email' => 'employment-owner@business.test',
        'template_intention' => '/register?ref='.$ref.$selection,
    ]))->assertSuccessful();

    $metadata = AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration'];
    expect($metadata['status'])->toBe($status)
        ->and($metadata)->not->toHaveKey('ref')
        ->and($metadata)->not->toHaveKey('slug');
})->with(['features_send_for_signature', 'features_send_for_signature_final', 'compare_microsoft-forms', 'tools_price_quote_generator', 'templates_form101_season', 'templates_detail'])
    ->with([
        ['', 'not_selected'],
        ['&plan=pro&yearly=true', 'not_selected'],
        ['&template=unavailable-template', 'unavailable'],
    ]);

it('does not accept arbitrary or repeated feature or comparison references', function (string $reference) {
    $this->postJson('/register', templateRegistrationFixture([
        'email' => 'employment-owner@business.test',
        'template_intention' => '/register?template=employment-confirmation-letter-template&ref='.$reference,
    ]))->assertSuccessful();

    $metadata = AdminAuditLog::where('action', 'auth.registered')->sole()->meta['template_registration'];
    expect($metadata['slug'])->toBe('employment-confirmation-letter-template')
        ->and($metadata)->not->toHaveKey('ref');
})->with([
    'features_send_for_signature_private',
    'features_send_for_signature_final_private',
    'features_send_for_signature&ref=features_send_for_signature_final',
    'compare_microsoft-forms_private',
    'compare_microsoft-forms&ref=compare_microsoft-forms',
    'tools_price_quote_generator_private',
    'tools_price_quote_generator&ref=tools_price_quote_generator',
    'templates_form101_season_private',
    'templates_form101_season&ref=templates_form101_season',
    'template_detail',
    'templates_detail_private',
]);
