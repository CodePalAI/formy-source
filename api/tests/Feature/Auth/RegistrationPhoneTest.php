<?php

use App\Events\Auth\UserPhoneAdded;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use App\Service\Auth\RegistrationPolicy;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    Notification::fake();
    config(['formy.allow_public_registration' => true]);
});

function phoneRegistrationPayload(array $extra = []): array
{
    return $extra + [
        'name' => 'Noa Levi',
        'email' => 'noa@phone-fixture.invalid',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
    ];
}

function registeredPhoneUser(): User
{
    return User::where('email', 'noa@phone-fixture.invalid')->sole();
}

describe('the registration phone mode', function () {
    it('reads the configured mode on a deployment that signs up the public', function (string $configured, string $expected) {
        config(['formy.registration_phone' => $configured]);

        expect(app(RegistrationPolicy::class)->phoneMode())->toBe($expected);
    })->with([
        ['off', 'off'],
        ['optional', 'optional'],
        ['required', 'required'],
        [' Required ', 'required'],
        ['mandatory', 'off'],
        ['', 'off'],
    ]);

    it('is off on a closed self-hosted instance whatever the environment says', function () {
        config([
            'formy.registration_phone' => 'required',
            'app.self_hosted' => true,
            'formy.allow_public_registration' => false,
        ]);

        expect(app(RegistrationPolicy::class)->phoneMode())->toBe('off');
    });

    it('is honoured on the hosted deployment, which is self-hosted with public registration', function () {
        config([
            'formy.registration_phone' => 'required',
            'app.self_hosted' => true,
            'formy.allow_public_registration' => true,
        ]);

        expect(app(RegistrationPolicy::class)->phoneMode())->toBe('required');
    });

    it('publishes the mode and the welcome state as feature flags', function (string $mode) {
        config(['formy.registration_phone' => $mode]);

        $this->getJson('/content/feature-flags')
            ->assertSuccessful()
            ->assertJsonPath('auth.registration_phone', $mode)
            ->assertJsonPath('auth.whatsapp_welcome', false);
    })->with(['off', 'optional', 'required']);

    it('is wired from the repository variable to the server environment, off unless set', function () {
        $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
        $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
        $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));
        preg_match('/variable "formy_registration_phone" \{(.*?)\n\}/s', $variables, $block);

        expect($block)->toHaveKey(1)
            ->and($block[1])->toContain('default     = "off"')
            ->toContain('contains(["off", "optional", "required"], var.formy_registration_phone)')
            ->and($common)->toContain('{ name = "FORMY_REGISTRATION_PHONE", value = var.formy_registration_phone }')
            ->and($workflow)->toContain("TF_VAR_formy_registration_phone: \${{ vars.FORMY_REGISTRATION_PHONE || 'off' }}")
            ->and(file_get_contents(base_path('.env.example')))->toContain("\nFORMY_REGISTRATION_PHONE=off\n");
    });
});

describe('POST /register', function () {
    it('ignores the phone entirely while the mode is off', function () {
        config(['formy.registration_phone' => 'off']);
        Event::fake([UserPhoneAdded::class]);

        $this->postJson('/register', phoneRegistrationPayload(['phone' => 'not a number', 'whatsapp_notice' => 'welcome_v1']))
            ->assertSuccessful();

        expect(registeredPhoneUser()->phone)->toBeNull()
            ->and(AccountMessagingConsent::count())->toBe(0);
        Event::assertNotDispatched(UserPhoneAdded::class);
    });

    it('lets an optional phone be left out', function () {
        config(['formy.registration_phone' => 'optional']);
        Event::fake([UserPhoneAdded::class]);

        $this->postJson('/register', phoneRegistrationPayload())->assertSuccessful();

        expect(registeredPhoneUser()->phone)->toBeNull();
        Event::assertNotDispatched(UserPhoneAdded::class);
    });

    it('still validates an optional phone that was given', function () {
        app()->setLocale('he');
        config(['formy.registration_phone' => 'optional']);

        $this->postJson('/register', phoneRegistrationPayload(['phone' => '123']))
            ->assertStatus(422)
            ->assertJsonPath('errors.phone.0', 'המספר לא נראה תקין. נסו בפורמט 050-123-4567.');

        expect(User::where('email', 'noa@phone-fixture.invalid')->exists())->toBeFalse();
    });

    it('answers a missing, invalid or landline number with the exact Hebrew message', function (mixed $phone, string $message) {
        app()->setLocale('he');
        config(['formy.registration_phone' => 'required']);

        $payload = phoneRegistrationPayload();
        if ($phone !== '__absent__') {
            $payload['phone'] = $phone;
        }

        $this->postJson('/register', $payload)
            ->assertStatus(422)
            ->assertJsonPath('errors.phone', [$message]);

        expect(User::where('email', 'noa@phone-fixture.invalid')->exists())->toBeFalse();
    })->with([
        'absent' => ['__absent__', 'צריך מספר נייד כדי להמשיך.'],
        'empty' => ['', 'צריך מספר נייד כדי להמשיך.'],
        'too short' => ['052', 'המספר לא נראה תקין. נסו בפורמט 050-123-4567.'],
        'letters' => ['phone please', 'המספר לא נראה תקין. נסו בפורמט 050-123-4567.'],
        'a list' => [['0522345678'], 'המספר לא נראה תקין. נסו בפורמט 050-123-4567.'],
        'an integer' => [522345678, 'המספר לא נראה תקין. נסו בפורמט 050-123-4567.'],
        'Tel Aviv landline' => ['03-555-1234', 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
        'VoIP' => ['077-234-5678', 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
    ]);

    it('names the WhatsApp video in the landline message only under the notice that promises it', function (?string $notice, string $message) {
        app()->setLocale('he');
        config(['formy.registration_phone' => 'required']);

        $this->postJson('/register', phoneRegistrationPayload(['phone' => '03-555-1234', 'whatsapp_notice' => $notice]))
            ->assertStatus(422)
            ->assertJsonPath('errors.phone', [$message]);
    })->with([
        'welcome notice' => ['welcome_v1', 'זה נראה כמו מספר קווי. כדי לקבל את הסרטון בוואטסאפ צריך מספר נייד.'],
        'contact notice' => ['contact_v1', 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
        'unknown notice' => ['welcome_v9', 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
        'no notice' => [null, 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
    ]);

    it('stores the number in E.164 however it was typed', function (string $typed) {
        config(['formy.registration_phone' => 'required']);

        $this->postJson('/register', phoneRegistrationPayload(['phone' => $typed]))->assertSuccessful();

        $user = registeredPhoneUser();
        expect($user->phone)->toBe('+972522345678')
            ->and($user->phone_added_at)->not->toBeNull()
            ->and($user->meta['phone_source'])->toBe('register');
    })->with([
        'dashes' => ['052-234-5678'],
        'Hebrew maqaf' => ["052\u{05BE}234\u{05BE}5678"],
        'en dashes' => ['052–234–5678'],
        'spaces and brackets' => ['(052) 234 5678'],
        'RTL marks from a Hebrew document' => ["\u{200F}052-2345678\u{200E}"],
        'Arabic-Indic digits' => ['٠٥٢٢٣٤٥٦٧٨'],
        'Extended Arabic-Indic digits' => ['۰۵۲۲۳۴۵۶۷۸'],
        'international' => ['+972 52-234-5678'],
        'international with 00' => ['00972522345678'],
    ]);

    it('records consent only for the welcome notice', function (?string $notice, bool $consented) {
        config(['formy.registration_phone' => 'required']);

        $payload = phoneRegistrationPayload(['phone' => '0522345678']);
        if ($notice !== null) {
            $payload['whatsapp_notice'] = $notice;
        }

        $this->postJson('/register', $payload, ['User-Agent' => 'PhoneFixtureBrowser/1.0'])->assertSuccessful();

        $user = registeredPhoneUser();
        expect($user->phone)->toBe('+972522345678')
            ->and(AccountMessagingConsent::count())->toBe($consented ? 1 : 0);

        if ($consented) {
            $consent = AccountMessagingConsent::sole();
            expect($consent->user_id)->toBe($user->id)
                ->and($consent->channel)->toBe('whatsapp')
                ->and($consent->purpose)->toBe('account_welcome')
                ->and($consent->notice_version)->toBe('welcome_v1')
                ->and($consent->source)->toBe('register')
                ->and($consent->recipient_hash)->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('+972522345678')))
                ->and($consent->user_agent)->toBe('PhoneFixtureBrowser/1.0')
                ->and($consent->ip)->not->toBeNull()
                ->and($consent->granted_at)->not->toBeNull()
                ->and($consent->revoked_at)->toBeNull();
        }
    })->with([
        'welcome notice' => ['welcome_v1', true],
        'contact notice' => ['contact_v1', false],
        'unknown notice' => ['welcome_v9', false],
        'no notice' => [null, false],
    ]);

    it('announces the new number once, after the account commits', function () {
        config(['formy.registration_phone' => 'required']);
        Event::fake([UserPhoneAdded::class]);

        $this->postJson('/register', phoneRegistrationPayload([
            'phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1',
        ]))->assertSuccessful();

        $user = registeredPhoneUser();
        Event::assertDispatchedTimes(UserPhoneAdded::class, 1);
        Event::assertDispatched(UserPhoneAdded::class, fn (UserPhoneAdded $event) => $event->userId === $user->id
            && $event->source === 'register');
    });

    it('returns the phone fields with the new account', function () {
        config(['formy.registration_phone' => 'required']);

        $this->postJson('/register', phoneRegistrationPayload(['phone' => '0522345678']))
            ->assertSuccessful()
            ->assertJsonPath('user.phone', '+972522345678')
            ->assertJsonPath('user.phone_display', '052-234-5678')
            ->assertJsonPath('user.needs_phone', false)
            ->assertJsonPath('user.whatsapp_welcome_preview', null);
    });
});

describe('needs_phone', function () {
    it('is false for an account that existed before the number was required', function () {
        $existing = User::factory()->create();
        config(['formy.registration_phone' => 'required']);

        $this->actingAs($existing, 'api')->getJson('/user')
            ->assertSuccessful()
            ->assertJsonPath('needs_phone', false)
            ->assertJsonPath('phone', null)
            ->assertJsonPath('phone_display', null);
    });

    it('marks every account created while the number is required', function () {
        config(['formy.registration_phone' => 'required']);

        $user = User::factory()->create();

        expect($user->meta['phone_policy'])->toBe('required')
            ->and($user->needsPhone())->toBeTrue();
    });

    it('does not mark accounts created while the number is optional or off', function (string $mode) {
        config(['formy.registration_phone' => $mode]);

        $user = User::factory()->create();
        config(['formy.registration_phone' => 'required']);

        expect(data_get($user->meta, 'phone_policy'))->toBeNull()
            ->and($user->needsPhone())->toBeFalse();
    })->with(['off', 'optional']);

    it('releases a held account when the mode is taken down to optional', function () {
        config(['formy.registration_phone' => 'required']);
        $user = User::factory()->create();
        expect($user->needsPhone())->toBeTrue();

        config(['formy.registration_phone' => 'optional']);

        expect($user->fresh()->needsPhone())->toBeFalse();
    });

    it('holds a new redirect OAuth account until it gives a number', function () {
        config(['formy.registration_phone' => 'required']);
        $this->mock(\App\Service\OAuth\OAuthUserDataService::class)->shouldReceive('extractFromRedirect')
            ->andReturn([
                'name' => 'Oren Google', 'email' => 'oren@phone-fixture.invalid', 'email_verified' => true,
                'provider_user_id' => 'synthetic-google-oren', 'access_token' => 'synthetic', 'refresh_token' => null,
                'avatar' => null, 'scopes' => [],
            ]);
        $state = \Tests\Helpers\OAuthBrowser::state(['intent' => 'auth']);

        $this->postJson(route('oauth.callback', 'google'), ['state' => $state, 'code' => 'synthetic-code'])
            ->assertSuccessful()
            ->assertJsonPath('new_user', true);

        $user = User::where('email', 'oren@phone-fixture.invalid')->sole();
        expect($user->needsPhone())->toBeTrue();
        $this->actingAs($user, 'api')->getJson('/user')->assertJsonPath('needs_phone', true);
    });

    it('holds a new One Tap account until it gives a number', function () {
        config(['formy.registration_phone' => 'required']);
        $this->mock(\App\Service\OAuth\OAuthUserDataService::class)->shouldReceive('extractFromWidget')
            ->andReturn([
                'name' => 'Tali OneTap', 'email' => 'tali@phone-fixture.invalid', 'email_verified' => true,
                'provider_user_id' => 'synthetic-onetap-tali', 'access_token' => 'synthetic', 'refresh_token' => null,
                'avatar' => null, 'scopes' => [],
            ]);

        $this->postJson(route('oauth.widget.callback', 'google_one_tap'), ['intent' => 'auth', 'credential' => 'synthetic'])
            ->assertSuccessful();

        expect(User::where('email', 'tali@phone-fixture.invalid')->sole()->needsPhone())->toBeTrue();
    });

    it('never holds a credentials sign-up, which gave its number on the form', function () {
        config(['formy.registration_phone' => 'required']);

        $this->postJson('/register', phoneRegistrationPayload(['phone' => '0522345678']))->assertSuccessful();

        expect(registeredPhoneUser()->meta['phone_policy'])->toBe('required')
            ->and(registeredPhoneUser()->needsPhone())->toBeFalse();
    });
});

describe('POST /user/phone', function () {
    it('requires a signed-in account', function () {
        $this->postJson('/user/phone', ['phone' => '0522345678'])->assertUnauthorized();
    });

    it('saves a first number, records the welcome consent and answers with GET /user', function () {
        config(['formy.registration_phone' => 'required']);
        $user = User::factory()->create();
        Event::fake([UserPhoneAdded::class]);

        $response = $this->actingAs($user, 'api')->postJson('/user/phone', [
            'phone' => '052-234-5678', 'whatsapp_notice' => 'welcome_v1',
        ])->assertSuccessful()
            ->assertJsonPath('phone', '+972522345678')
            ->assertJsonPath('phone_display', '052-234-5678')
            ->assertJsonPath('needs_phone', false)
            ->assertJsonPath('whatsapp_welcome_preview', null);

        $current = $this->actingAs($user, 'api')->getJson('/user')->assertSuccessful();
        expect(array_keys($response->json()))->toEqual(array_keys($current->json()));

        expect(AccountMessagingConsent::sole()->source)->toBe('phone_step');
        Event::assertDispatchedTimes(UserPhoneAdded::class, 1);
        Event::assertDispatched(UserPhoneAdded::class, fn ($event) => $event->userId === $user->id
            && $event->source === 'phone_step');
    });

    it('labels a number given outside the phone step as a settings change', function () {
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();

        $this->actingAs($user, 'api')->postJson('/user/phone', [
            'phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1',
        ])->assertSuccessful();

        expect(AccountMessagingConsent::sole()->source)->toBe('settings')
            ->and($user->fresh()->meta['phone_source'])->toBe('settings');
    });

    it('changes a number without a second announcement, withdrawing the old permission', function () {
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();
        $this->actingAs($user, 'api')->postJson('/user/phone', [
            'phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1',
        ])->assertSuccessful();
        Event::fake([UserPhoneAdded::class]);

        $this->actingAs($user, 'api')->postJson('/user/phone', [
            'phone' => '0532345678', 'whatsapp_notice' => 'welcome_v1',
        ])->assertSuccessful()->assertJsonPath('phone', '+972532345678');

        $old = AccountMessagingConsent::where('recipient_hash', RecipientConsent::fingerprint(PhoneNumber::parse('+972522345678')))->sole();
        $new = AccountMessagingConsent::where('recipient_hash', RecipientConsent::fingerprint(PhoneNumber::parse('+972532345678')))->sole();
        expect($old->revoked_at)->not->toBeNull()
            ->and($old->revoked_reason)->toBe('phone_changed')
            ->and($new->revoked_at)->toBeNull();
        Event::assertNotDispatched(UserPhoneAdded::class);
    });

    it('does not record permission for a changed number shown the contact notice', function () {
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();
        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1']);

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0532345678', 'whatsapp_notice' => 'contact_v1'])
            ->assertSuccessful();

        expect(AccountMessagingConsent::whereNull('revoked_at')->count())->toBe(0);
    });

    it('treats the same number again as no change', function () {
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();
        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1']);
        $addedAt = $user->fresh()->phone_added_at;
        Event::fake([UserPhoneAdded::class]);
        $this->travel(5)->minutes();

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '+972 52 234 5678', 'whatsapp_notice' => 'welcome_v1'])
            ->assertSuccessful();

        expect($user->fresh()->phone_added_at->equalTo($addedAt))->toBeTrue()
            ->and(AccountMessagingConsent::count())->toBe(1);
        Event::assertNotDispatched(UserPhoneAdded::class);
    });

    it('cannot remove the number while one is required', function (?string $phone) {
        app()->setLocale('he');
        config(['formy.registration_phone' => 'required']);
        $user = User::factory()->create();
        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678'])->assertSuccessful();

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => $phone])
            ->assertStatus(422)
            ->assertJsonPath('errors.phone', ['צריך מספר נייד כדי להמשיך.']);

        expect($user->fresh()->phone)->toBe('+972522345678');
    })->with([null, '']);

    it('removes the number and its permission when one is optional', function () {
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();
        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1']);

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => null])
            ->assertSuccessful()
            ->assertJsonPath('phone', null)
            ->assertJsonPath('phone_display', null);

        expect(AccountMessagingConsent::sole()->revoked_reason)->toBe('phone_removed')
            ->and(data_get($user->fresh()->meta, 'phone_source'))->toBeNull();
    });

    it('rejects an invalid or landline number with the exact Hebrew message', function (string $phone, string $message) {
        app()->setLocale('he');
        config(['formy.registration_phone' => 'required']);
        $user = User::factory()->create();

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => $phone])
            ->assertStatus(422)
            ->assertJsonPath('errors.phone', [$message]);

        expect($user->fresh()->phone)->toBeNull();
    })->with([
        ['12345', 'המספר לא נראה תקין. נסו בפורמט 050-123-4567.'],
        ['02-6234567', 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
    ]);

    it('names the WhatsApp video in the landline message only under the welcome notice', function (string $notice, string $message) {
        app()->setLocale('he');
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '02-6234567', 'whatsapp_notice' => $notice])
            ->assertStatus(422)
            ->assertJsonPath('errors.phone', [$message]);
    })->with([
        'welcome notice' => ['welcome_v1', 'זה נראה כמו מספר קווי. כדי לקבל את הסרטון בוואטסאפ צריך מספר נייד.'],
        'contact notice' => ['contact_v1', 'זה נראה כמו מספר קווי. צריך מספר נייד.'],
    ]);

    it('allows ten attempts a minute', function () {
        $this->withMiddleware(\Illuminate\Routing\Middleware\ThrottleRequests::class);
        config(['formy.registration_phone' => 'optional']);
        $user = User::factory()->create();

        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => 'nope'])->assertStatus(422);
        }

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678'])->assertStatus(429);
        expect($user->fresh()->phone)->toBeNull();
    });

    it('refuses an impersonated session, which cannot give consent for the account holder', function () {
        $user = User::factory()->create();
        $token = auth('api')->claims(['admin_impersonating' => true, 'impersonator_id' => 999])->login($user);

        $this->withToken($token)->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1'])
            ->assertForbidden();

        expect($user->fresh()->phone)->toBeNull()
            ->and(AccountMessagingConsent::count())->toBe(0);
    });
});

describe('AccountPhone', function () {
    it('does not announce a number whose write rolled back', function () {
        Event::fake([UserPhoneAdded::class]);
        $user = User::factory()->create();

        try {
            DB::transaction(function () use ($user) {
                app(AccountPhone::class)->save($user, PhoneNumber::parse('0522345678'), 'welcome_v1', 'register');

                throw new RuntimeException('registration failed after the number');
            });
        } catch (RuntimeException) {
        }

        expect($user->fresh()->phone)->toBeNull()
            ->and(AccountMessagingConsent::count())->toBe(0);
        Event::assertNotDispatched(UserPhoneAdded::class);
    });

    it('shows a foreign number in international form', function () {
        expect(AccountPhone::display('+14155552671'))->toBe('+1 415-555-2671')
            ->and(AccountPhone::display('+972522345678'))->toBe('052-234-5678')
            ->and(AccountPhone::display(null))->toBeNull();
    });
});
