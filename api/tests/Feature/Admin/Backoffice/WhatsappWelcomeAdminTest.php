<?php

use App\Models\AdminAuditLog;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Messaging\Welcome\WelcomeRunner;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Http;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

beforeEach(function () {
    Config::set('opnform.admin_emails', ['welcome-admin@example.com']);
    Config::set('opnform.moderator_emails', ['welcome-moderator@example.com']);
    Welcome::configureMeta();
    Http::preventStrayRequests();
});

function welcomeAdmin(?string $phone = '+972502345678'): User
{
    $admin = User::factory()->create(['email' => 'welcome-admin@example.com', 'name' => 'Admin Person']);
    $admin->forceFill(['phone' => $phone])->save();

    return $admin->refresh();
}

function welcomeAdminRule(string $intent): WhatsappWelcomeRule
{
    return WhatsappWelcomeRule::where('intent', $intent)->whereNull('template_slug')->sole();
}

it('keeps every endpoint to administrators', function (string $method, string $uri) {
    $this->json($method, $uri)->assertUnauthorized();

    foreach (['someone@example.com', 'welcome-moderator@example.com'] as $email) {
        $this->actingAs(User::factory()->create(['email' => $email]), 'api')
            ->json($method, $uri)
            ->assertForbidden();
    }
})->with([
    ['GET', '/admin/whatsapp-welcome/settings'],
    ['PUT', '/admin/whatsapp-welcome/settings'],
    ['GET', '/admin/whatsapp-welcome/rules'],
    ['POST', '/admin/whatsapp-welcome/rules'],
    ['PUT', '/admin/whatsapp-welcome/rules/1'],
    ['DELETE', '/admin/whatsapp-welcome/rules/2'],
    ['POST', '/admin/whatsapp-welcome/rules/1/test'],
    ['POST', '/admin/whatsapp-welcome/video-check'],
    ['GET', '/admin/whatsapp-welcome/sends'],
    ['POST', '/admin/whatsapp-welcome/sends/1/retry'],
]);

describe('settings and health', function () {
    it('shows the defaults, what is ready, the notices and the admin number for tests', function () {
        $response = $this->actingAs(welcomeAdmin(), 'api')->getJson('/admin/whatsapp-welcome/settings')->assertOk();

        expect($response->json('settings'))->toMatchArray([
            'mode' => 'off', 'sms_fallback' => false, 'delay_seconds' => 60, 'hourly_cap' => 60, 'daily_cap' => 300, 'dedupe_days' => 30,
            'allowed_countries' => [],
        ])->and($response->json('settings.quiet_hours'))->toMatchArray([
            'enabled' => true, 'timezone' => 'Asia/Jerusalem', 'night_start' => '21:00', 'night_end' => '08:00',
            'shabbat' => true, 'shabbat_start' => '16:00', 'shabbat_end' => '20:00',
        ])->and($response->json('readiness.live'))->toBeFalse()
            ->and(collect($response->json('readiness.checks'))->pluck('ok', 'key')->all())
            ->toBe(['template' => true, 'sender' => true, 'webhook' => true])
            ->and($response->json('counts_7d'))->toBe(['queued' => 0, 'sent' => 0, 'delivered' => 0, 'read' => 0, 'failed' => 0, 'skipped' => 0, 'sms_sent' => 0])
            ->and($response->json('notices.welcome_v1'))->toBe('נשלח לכם לוואטסאפ סרטון הדרכה קצר מ-Formy. בלי ספאם, ואפשר להפסיק בכל רגע בתשובה "הסר".')
            ->and($response->json('admin_phone_display'))->toBe('050-234-5678');
    });

    it('switches the welcome live, clamps what it stores and audits the change', function () {
        $admin = welcomeAdmin();

        $this->actingAs($admin, 'api')->putJson('/admin/whatsapp-welcome/settings', [
            'mode' => 'live', 'hourly_cap' => 20, 'allowed_countries' => ['il', 'US'],
            'quiet_hours' => ['night_start' => '22:30'],
        ])->assertOk()
            ->assertJsonPath('settings.mode', 'live')
            ->assertJsonPath('settings.hourly_cap', 20)
            ->assertJsonPath('settings.allowed_countries', ['IL', 'US'])
            ->assertJsonPath('settings.quiet_hours.night_start', '22:30')
            ->assertJsonPath('settings.quiet_hours.night_end', '08:00');

        $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/settings')
            ->assertJsonPath('settings.mode', 'live')
            ->assertJsonPath('readiness.live', true);
        expect(AdminAuditLog::where('action', 'whatsapp_welcome.settings.update')->sole()->meta['after']['mode'])->toBe('live');
    });

    it('rejects values outside their range', function (array $payload, string $field) {
        $this->actingAs(welcomeAdmin(), 'api')->putJson('/admin/whatsapp-welcome/settings', $payload)
            ->assertStatus(422)
            ->assertJsonValidationErrors([$field]);
    })->with([
        [['mode' => 'on'], 'mode'],
        [['hourly_cap' => 0], 'hourly_cap'],
        [['dedupe_days' => 1000], 'dedupe_days'],
        [['quiet_hours' => ['night_start' => '25:00']], 'quiet_hours.night_start'],
        [['allowed_countries' => ['Israel']], 'allowed_countries.0'],
    ]);

    it('says the welcome is live to the app only when the mode and the lane both are', function () {
        $admin = welcomeAdmin();
        $this->getJson('/content/feature-flags')->assertJsonPath('auth.whatsapp_welcome', false);

        $this->actingAs($admin, 'api')->putJson('/admin/whatsapp-welcome/settings', ['mode' => 'live'])->assertOk();
        $this->getJson('/content/feature-flags')->assertJsonPath('auth.whatsapp_welcome', true);

        config(['messaging.meta.welcome_template' => null]);
        $this->getJson('/content/feature-flags')->assertJsonPath('auth.whatsapp_welcome', false);
    });
});

describe('rules', function () {
    it('lists the seeded rules with the default first and the URLs they send', function () {
        $response = $this->actingAs(welcomeAdmin(), 'api')->getJson('/admin/whatsapp-welcome/rules')->assertOk();

        expect($response->json('data'))->toHaveCount(7)
            ->and($response->json('data.0'))->toMatchArray([
                'intent' => 'default', 'is_default' => true, 'enabled' => true,
                'topic' => 'יוצרים טופס עם AI ומשנים אותו בשיחה',
                'video_url' => '/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
                'video_absolute_url' => 'https://formy.example.test/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
                'poster_absolute_url' => 'https://formy.example.test/video/how-to/create-form-with-ai-portrait.42da57f3.jpg',
                'continue_path' => 'forms/create',
            ])
            ->and(collect($response->json('data'))->pluck('template_slug')->filter()->values()->all())->toEqualCanonicalizing([
                'health-declaration-form-template', 'rental-agreement-form-template', 'work-completion-confirmation-form-template',
            ]);
    });

    it('adds a rule after checking its video, and audits it', function () {
        Welcome::fakeHttp();
        $admin = welcomeAdmin();

        $response = $this->actingAs($admin, 'api')->postJson('/admin/whatsapp-welcome/rules', [
            'intent' => 'ai',
            'topic' => 'בונים טופס עם בינה מלאכותית ומפרסמים אותו',
            'video_url' => '/video/how-to/publish-and-share-form.f9d1b0ce.mp4',
            'poster_url' => '/video/how-to/publish-and-share-form.f9d1b0ce.jpg',
            'continue_path' => '/forms/create',
        ])->assertCreated()
            ->assertJsonPath('data.intent', 'ai')
            ->assertJsonPath('data.continue_path', 'forms/create')
            ->assertJsonPath('data.video_check.ok', true)
            ->assertJsonPath('data.video_check.bytes', 1227211)
            ->assertJsonPath('data.updated_by.id', $admin->id);

        expect(WhatsappWelcomeRule::find($response->json('data.id'))->match_key)->toBe('ai:*')
            ->and(AdminAuditLog::where('action', 'whatsapp_welcome.rule.create')->exists())->toBeTrue();
    });

    it('refuses a rule Meta could not send', function (array $payload, string $field, ?string $video = null) {
        Welcome::fakeHttp(match ($video) {
            'missing' => ['https://formy.example.test/video/missing.mp4' => Http::response('', 404)],
            'quicktime' => ['https://formy.example.test/video/clip.mov' => Http::response('', 200, ['Content-Type' => 'video/quicktime'])],
            'big' => ['https://formy.example.test/video/big.mp4' => Http::response('', 200, [
                'Content-Type' => 'video/mp4', 'Content-Length' => (string) (17 * 1024 * 1024),
            ])],
            default => [],
        });

        $this->actingAs(welcomeAdmin(), 'api')->postJson('/admin/whatsapp-welcome/rules', array_merge([
            'intent' => 'ai',
            'topic' => 'בונים טופס',
            'video_url' => '/video/how-to/publish-and-share-form.f9d1b0ce.mp4',
            'continue_path' => 'forms/create',
        ], $payload))->assertStatus(422)->assertJsonValidationErrors([$field]);
    })->with([
        'a plain http video' => [['video_url' => 'http://cdn.example.test/a.mp4'], 'video_url'],
        'a video that is missing' => [['video_url' => '/video/missing.mp4'], 'video_url', 'missing'],
        'a video that is not an MP4' => [['video_url' => '/video/clip.mov'], 'video_url', 'quicktime'],
        'a video over 16 MB' => [['video_url' => '/video/big.mp4'], 'video_url', 'big'],
        'a topic over 120 characters' => [['topic' => str_repeat('א', 121)], 'topic'],
        'a topic on two lines' => [['topic' => "בונים\nטופס"], 'topic'],
        'a continue link to another site' => [['continue_path' => 'https://evil.example/'], 'continue_path'],
        'a template slug on a non-template rule' => [['template_slug' => 'health-declaration-form-template'], 'template_slug'],
        'a template that is not public' => [['intent' => 'template', 'template_slug' => 'not-a-real-template'], 'template_slug'],
        'a second rule for an intent' => [['intent' => 'signing'], 'intent'],
        'another default rule' => [['intent' => 'default'], 'intent'],
    ]);

    it('edits a rule and switches a non-default one off', function () {
        $rule = welcomeAdminRule('signing');

        $this->actingAs(welcomeAdmin(), 'api')->putJson("/admin/whatsapp-welcome/rules/{$rule->id}", [
            'topic' => 'שולחים מסמך לחתימה מרחוק', 'enabled' => false,
        ])->assertOk()->assertJsonPath('data.topic', 'שולחים מסמך לחתימה מרחוק')->assertJsonPath('data.enabled', false);
    });

    it('never switches off, re-aims or deletes the default rule', function () {
        $admin = welcomeAdmin();
        $default = WhatsappWelcomeRule::where('is_default', true)->sole();

        $this->actingAs($admin, 'api')->putJson("/admin/whatsapp-welcome/rules/{$default->id}", ['enabled' => false])
            ->assertStatus(422)->assertJsonValidationErrors(['enabled']);
        $this->actingAs($admin, 'api')->putJson("/admin/whatsapp-welcome/rules/{$default->id}", ['intent' => 'ai'])
            ->assertStatus(422)->assertJsonValidationErrors(['intent']);
        $this->actingAs($admin, 'api')->deleteJson("/admin/whatsapp-welcome/rules/{$default->id}")->assertStatus(422);

        expect($default->fresh()->enabled)->toBeTrue();
    });

    it('deletes any other rule', function () {
        $rule = welcomeAdminRule('invited');

        $this->actingAs(welcomeAdmin(), 'api')->deleteJson("/admin/whatsapp-welcome/rules/{$rule->id}")->assertOk();

        expect(WhatsappWelcomeRule::find($rule->id))->toBeNull();
    });

    it('checks a video on request', function () {
        Welcome::fakeHttp();

        $this->actingAs(welcomeAdmin(), 'api')->postJson('/admin/whatsapp-welcome/video-check', [
            'url' => '/video/how-to/view-responses-download-pdf-portrait.52de5422.mp4',
        ])->assertOk()->assertJsonPath('ok', true)->assertJsonPath('content_type', 'video/mp4')->assertJsonPath('bytes', 1227211);
    });
});

describe('test sends', function () {
    it('sends to the admin\'s own number by default and records why it was allowed', function () {
        Welcome::fakeHttp();
        $admin = welcomeAdmin();
        $rule = welcomeAdminRule('signing');

        $this->actingAs($admin, 'api')->postJson("/admin/whatsapp-welcome/rules/{$rule->id}/test")
            ->assertOk()
            ->assertJsonPath('data.kind', 'test')
            ->assertJsonPath('data.status', 'sent')
            ->assertJsonPath('data.recipient_masked', '•••78');

        $consent = AccountMessagingConsent::sole();
        expect($consent->user_id)->toBe($admin->id)
            ->and($consent->source)->toBe('admin_test')
            ->and($consent->recipient_hash)->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('+972502345678')));
        Http::assertSent(fn ($request) => $request->url() === Welcome::SEND_URL
            && $request['to'] === '972502345678'
            && $request['template']['components'][1]['parameters'][0]['text'] === 'Admin');
    });

    it('sends to an entered number while the welcome is off, more than once', function () {
        Welcome::fakeHttp();
        $admin = welcomeAdmin(null);
        $rule = WhatsappWelcomeRule::where('is_default', true)->sole();

        foreach ([1, 2] as $attempt) {
            $this->actingAs($admin, 'api')->postJson("/admin/whatsapp-welcome/rules/{$rule->id}/test", ['phone' => '053-234-5678'])
                ->assertOk()->assertJsonPath('data.status', 'sent');
        }

        expect(WhatsappWelcomeSend::where('kind', 'test')->count())->toBe(2);
    });

    it('asks for a number when the admin has none, and refuses a landline', function () {
        $admin = welcomeAdmin(null);
        $rule = welcomeAdminRule('signing');

        $this->actingAs($admin, 'api')->postJson("/admin/whatsapp-welcome/rules/{$rule->id}/test")
            ->assertStatus(422)->assertJsonValidationErrors(['phone']);
        $this->actingAs($admin, 'api')->postJson("/admin/whatsapp-welcome/rules/{$rule->id}/test", ['phone' => '03-555-1234'])
            ->assertStatus(422)->assertJsonValidationErrors(['phone']);
    });

    it('does not message a number that opted out, even for a test', function () {
        Welcome::fakeHttp();
        $admin = welcomeAdmin();
        MessagingSuppression::create([
            'channel' => 'whatsapp',
            'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('+972502345678')),
            'last_opt_out_at' => now(),
        ]);

        $this->actingAs($admin, 'api')->postJson('/admin/whatsapp-welcome/rules/'.welcomeAdminRule('signing')->id.'/test')
            ->assertOk()->assertJsonPath('data.status', 'skipped')->assertJsonPath('data.skip_reason', 'opted_out');
        Http::assertNotSent(fn ($request) => $request->url() === Welcome::SEND_URL);
    });
});

describe('the log', function () {
    it('lists welcomes with the account, the rule and what Meta reported, filtered', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $admin = welcomeAdmin();
        $user = Welcome::account(['email' => 'logged@welcome-fixture.invalid']);
        event(new \App\Events\Auth\UserPhoneAdded($user->id, 'register'));
        app(WelcomeRunner::class)->run();
        $skipped = Welcome::account(['email' => 'skipped@welcome-fixture.invalid'], '+972532345678', consent: false);
        event(new \App\Events\Auth\UserPhoneAdded($skipped->id, 'settings'));

        $all = $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/sends')->assertOk();
        expect($all->json('data'))->toHaveCount(2)
            ->and($all->json('data.1'))->toMatchArray(['status' => 'sent', 'intent' => 'general', 'recipient_masked' => '•••78', 'retryable' => false])
            ->and($all->json('data.1.user'))->toMatchArray(['id' => $user->id, 'email' => 'logged@welcome-fixture.invalid'])
            ->and($all->json('data.1.rule.intent'))->toBe('default')
            ->and($all->json('data.1.delivery.status'))->toBe('accepted')
            ->and($all->json('data.0'))->toMatchArray(['status' => 'skipped', 'skip_reason' => 'consent_missing']);

        expect($this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/sends?status=skipped')->json('data'))->toHaveCount(1)
            ->and($this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/sends?intent=signing')->json('data'))->toHaveCount(0)
            ->and($this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/sends?from='.now()->addDay()->toDateString())->json('data'))->toHaveCount(0);
    });

    it('shows delivered and read once Meta reports them on the callback', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $user = Welcome::account();
        event(new \App\Events\Auth\UserPhoneAdded($user->id, 'register'));
        app(WelcomeRunner::class)->run();
        $delivery = \App\Models\Messaging\MessagingDelivery::sole();

        $payload = json_encode(['object' => 'whatsapp_business_account', 'entry' => [[
            'id' => '223456',
            'changes' => [['field' => 'messages', 'value' => [
                'metadata' => ['phone_number_id' => '323456'],
                'statuses' => [[
                    'id' => $delivery->provider_message_id, 'status' => 'read', 'timestamp' => (string) now()->timestamp,
                    'recipient_id' => '972522345678', 'biz_opaque_callback_data' => $delivery->uuid,
                ]],
            ]]],
        ]]]);
        $this->call('POST', '/webhooks/meta/whatsapp', [], [], [], [
            'CONTENT_TYPE' => 'application/json',
            'HTTP_X_HUB_SIGNATURE_256' => 'sha256='.hash_hmac('sha256', $payload, 'meta-welcome-fake-secret'),
        ], $payload)->assertOk();

        $admin = welcomeAdmin();
        $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/sends?status=read')
            ->assertOk()
            ->assertJsonPath('data.0.delivery.status', 'read')
            ->assertJsonCount(1, 'data');
        $this->actingAs($admin, 'api')->getJson('/admin/whatsapp-welcome/settings')
            ->assertJsonPath('counts_7d.delivered', 1)
            ->assertJsonPath('counts_7d.read', 1);
    });

    it('sends a failed welcome again on request, but not one that went out', function () {
        $admin = welcomeAdmin();
        $user = Welcome::account();
        $failed = WhatsappWelcomeSend::create([
            'uuid' => (string) \Illuminate\Support\Str::uuid(), 'user_id' => $user->id,
            'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse($user->phone)), 'recipient_masked' => '•••78',
            'intent' => 'general', 'status' => 'failed', 'skip_reason' => 'retries_exhausted', 'attempts' => 4, 'due_at' => now(),
        ]);

        $this->actingAs($admin, 'api')->postJson("/admin/whatsapp-welcome/sends/{$failed->id}/retry")
            ->assertOk()->assertJsonPath('data.status', 'pending')->assertJsonPath('data.attempts', 0);
        expect($failed->fresh()->requested_by)->toBe($admin->id);

        $failed->forceFill(['status' => 'sent'])->save();
        $this->actingAs($admin, 'api')->postJson("/admin/whatsapp-welcome/sends/{$failed->id}/retry")->assertStatus(409);
    });
});
