<?php

use App\Events\Auth\UserPhoneAdded;
use App\Models\Messaging\AccountMessagingConsent;
use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingSuppression;
use App\Models\Messaging\WhatsappWelcomeRule;
use App\Models\Messaging\WhatsappWelcomeSend;
use App\Models\User;
use App\Models\Workspace;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use App\Services\Messaging\Welcome\WelcomeRunner;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\Helpers\WhatsappWelcomeFixtures as Welcome;

beforeEach(function () {
    Notification::fake();
    Welcome::configureMeta();
    Http::preventStrayRequests();
    config(['formy.allow_public_registration' => true, 'formy.registration_phone' => 'required']);
    // A Tuesday morning in Jerusalem, so a test that moves the clock an hour
    // or a day on never lands in quiet hours by accident of when it runs.
    $this->travelTo(CarbonImmutable::parse('2026-10-13 10:00', 'Asia/Jerusalem'));
});

/** An account that reached the phone step and gave its number with the welcome notice. */
function welcomeRunnerAccount(array $attributes = [], string $phone = '0522345678', string $notice = 'welcome_v1'): User
{
    $user = User::factory()->create(['name' => 'Noa Levi', ...$attributes]);
    test()->actingAs($user, 'api')->postJson('/user/phone', ['phone' => $phone, 'whatsapp_notice' => $notice])->assertSuccessful();

    return $user->refresh();
}

function welcomeRunnerRun(): array
{
    return app(WelcomeRunner::class)->run();
}

function welcomeRunnerSend(User $user): WhatsappWelcomeSend
{
    return WhatsappWelcomeSend::where('user_id', $user->id)->sole();
}

function welcomeRunnerSentTemplate(): array
{
    $sent = collect(Http::recorded())->first(fn ($pair) => $pair[0]->url() === Welcome::SEND_URL);
    expect($sent)->not->toBeNull();

    return $sent[0]['template'];
}

describe('queueing', function () {
    it('queues the first number for the configured delay and sends it once due', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 120]);

        $user = welcomeRunnerAccount();
        $send = welcomeRunnerSend($user);
        expect($send->status)->toBe('pending')
            ->and($send->source)->toBe('phone_step')
            ->and($send->intent)->toBe('general')
            ->and($send->recipient_masked)->toBe('•••78')
            ->and($send->recipient_hash)->toBe(RecipientConsent::fingerprint(PhoneNumber::parse('+972522345678')))
            ->and($send->due_at->diffInSeconds(now(), true))->toBeGreaterThan(115);

        welcomeRunnerRun();
        expect($send->refresh()->status)->toBe('pending');
        Http::assertNothingSent();

        $this->travel(121)->seconds();
        expect(welcomeRunnerRun())->toBe(['sent' => 1]);

        $send->refresh();
        $delivery = MessagingDelivery::sole();
        expect($send->status)->toBe('sent')
            ->and($send->sent_at)->not->toBeNull()
            ->and($send->attempts)->toBe(1)
            ->and($send->messaging_delivery_id)->toBe($delivery->id)
            ->and($send->rule->is_default)->toBeTrue()
            ->and($delivery->user_id)->toBe($user->id)
            ->and($delivery->workspace_id)->toBeNull()
            ->and($delivery->purpose)->toBe('account_welcome');

        expect(welcomeRunnerSentTemplate())->toBe([
            'name' => 'formy_account_welcome',
            'language' => ['code' => 'he'],
            'components' => [
                ['type' => 'header', 'parameters' => [['type' => 'video', 'video' => [
                    'link' => 'https://formy.example.test/video/how-to/create-form-with-ai-portrait.42da57f3.mp4',
                ]]]],
                ['type' => 'body', 'parameters' => [
                    ['type' => 'text', 'text' => 'Noa'],
                    ['type' => 'text', 'text' => 'יוצרים טופס עם AI ומשנים אותו בשיחה'],
                ]],
                ['type' => 'button', 'sub_type' => 'url', 'index' => '0', 'parameters' => [
                    ['type' => 'text', 'text' => 'forms/create?utm_source=whatsapp&utm_medium=welcome&utm_campaign=general'],
                ]],
            ],
        ]);

        $this->travel(5)->minutes();
        welcomeRunnerRun();
        Http::assertSentCount(2);
    });

    it('records a skipped row when the welcome is off or the notice granted nothing', function (bool $live, string $notice, string $reason) {
        Welcome::fakeHttp();
        if ($live) {
            Welcome::live();
        }

        $send = welcomeRunnerSend(welcomeRunnerAccount(notice: $notice));

        expect($send->status)->toBe('skipped')->and($send->skip_reason)->toBe($reason);
    })->with([
        'welcome off' => [false, 'welcome_v1', 'mode_off'],
        'contact notice' => [true, 'contact_v1', 'consent_missing'],
        'unknown notice' => [true, 'welcome_v7', 'consent_missing'],
    ]);

    it('welcomes an account once, ever, whatever happens to its number', function () {
        Welcome::fakeHttp();
        Welcome::live();
        $user = welcomeRunnerAccount();
        config(['formy.registration_phone' => 'optional']);

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0532345678', 'whatsapp_notice' => 'welcome_v1'])->assertSuccessful();
        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => null])->assertSuccessful();
        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0542345678', 'whatsapp_notice' => 'welcome_v1'])->assertSuccessful();

        expect(WhatsappWelcomeSend::where('user_id', $user->id)->count())->toBe(1);
    });

    it('records an invited member who joined an existing workspace as invited', function () {
        Welcome::fakeHttp();
        Welcome::live();
        $team = Workspace::factory()->create(['created_at' => now()->subWeek()]);
        $user = User::factory()->create(['name' => 'Dana']);
        $user->workspaces()->attach($team->id, ['role' => 'user']);

        $this->actingAs($user, 'api')->postJson('/user/phone', ['phone' => '0522345678', 'whatsapp_notice' => 'welcome_v1']);
        $send = welcomeRunnerSend($user);
        $this->travel(2)->minutes();
        welcomeRunnerRun();

        expect($send->refresh()->intent)->toBe('invited')
            ->and($send->rule->intent)->toBe('invited')
            ->and(welcomeRunnerSentTemplate()['components'][2]['parameters'][0]['text'])
            ->toBe('home?utm_source=whatsapp&utm_medium=welcome&utm_campaign=invited');
    });

    it('sends the exact template rule, with its slug in the continue link', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount([
            'signup_intent' => 'template', 'signup_template_slug' => 'health-declaration-form-template', 'name' => '  רות   כהן ',
        ]);

        welcomeRunnerRun();

        $template = welcomeRunnerSentTemplate();
        expect($template['components'][0]['parameters'][0]['video']['link'])
            ->toBe('https://formy.example.test/video/how-to/digital-health-declaration-portrait.a7fbc589.mp4')
            ->and($template['components'][1]['parameters'][0]['text'])->toBe('רות')
            ->and($template['components'][1]['parameters'][1]['text'])->toBe('מכינים הצהרת בריאות דיגיטלית שההורים חותמים עליה מהטלפון')
            ->and($template['components'][2]['parameters'][0]['text'])
            ->toBe('forms/create?template=health-declaration-form-template&utm_source=whatsapp&utm_medium=welcome&utm_campaign=template');
    });
});

describe('the checks made again at send time', function () {
    it('skips with the reason when something changed before the send', function (string $change, string $reason) {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();
        $send = welcomeRunnerSend($user);

        match ($change) {
            'switched off' => Welcome::live(['mode' => 'off']),
            'deleted' => $user->delete(),
            'blocked' => $user->forceFill(['blocked_at' => now()])->save(),
            'number changed' => $user->forceFill(['phone' => '+972532345678'])->save(),
            'permission withdrawn' => AccountMessagingConsent::query()->update(['revoked_at' => now()]),
            'country' => Welcome::live(['allowed_countries' => ['US']]),
            'opted out' => MessagingSuppression::create([
                'channel' => 'whatsapp',
                'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('+972522345678')),
                'last_opt_out_at' => now(),
            ]),
        };
        welcomeRunnerRun();

        expect($send->refresh()->status)->toBe('skipped')
            ->and($send->skip_reason)->toBe($reason);
        Http::assertNothingSent();
    })->with([
        'the welcome was switched off' => ['switched off', 'mode_off'],
        'the account was deleted' => ['deleted', 'user_deleted'],
        'the account was blocked' => ['blocked', 'user_blocked'],
        'the number changed' => ['number changed', 'phone_changed'],
        'the permission was withdrawn' => ['permission withdrawn', 'consent_missing'],
        'the country is not allowed' => ['country', 'country_not_allowed'],
        'the number replied הסר' => ['opted out', 'opted_out'],
    ]);

    it('does not welcome a number that another account was welcomed on recently', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0, 'dedupe_days' => 30]);
        welcomeRunnerAccount(['email' => 'first@welcome-fixture.invalid']);
        welcomeRunnerRun();

        $second = welcomeRunnerAccount(['email' => 'second@welcome-fixture.invalid']);
        welcomeRunnerRun();

        expect(welcomeRunnerSend($second)->status)->toBe('skipped')
            ->and(welcomeRunnerSend($second)->skip_reason)->toBe('duplicate_phone');
        Http::assertSentCount(2);
    });

    it('holds a send back to the next window once the hourly cap is reached', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0, 'hourly_cap' => 1]);
        welcomeRunnerAccount(['email' => 'first@welcome-fixture.invalid']);
        welcomeRunnerRun();

        $second = welcomeRunnerAccount(['email' => 'second@welcome-fixture.invalid'], '0532345678');
        welcomeRunnerRun();

        $send = welcomeRunnerSend($second);
        expect($send->status)->toBe('pending')
            ->and($send->skip_reason)->toBe('capped')
            ->and($send->due_at->diffInMinutes(now(), true))->toBeGreaterThan(58)
            ->and($send->retryable())->toBeTrue();

        $this->travel(61)->minutes();
        welcomeRunnerRun();
        expect($send->refresh()->status)->toBe('sent');
    });

    it('waits out the night and Shabbat for a send that is already late, but not for one on time', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        // Friday 22:00 in Jerusalem.
        $this->travelTo(CarbonImmutable::parse('2026-10-16 22:00', 'Asia/Jerusalem'));
        $onTime = welcomeRunnerAccount(['email' => 'ontime@welcome-fixture.invalid']);
        welcomeRunnerRun();
        expect(welcomeRunnerSend($onTime)->status)->toBe('sent');

        // Held for half an hour (a cap, a retry): late is measured from when
        // it was first due, whatever due time the hold moved it to.
        $late = welcomeRunnerAccount(['email' => 'late@welcome-fixture.invalid'], '0532345678');
        WhatsappWelcomeSend::where('user_id', $late->id)->update(['created_at' => now()->subMinutes(30), 'due_at' => now()]);
        welcomeRunnerRun();

        $send = welcomeRunnerSend($late);
        expect($send->status)->toBe('pending')
            ->and($send->skip_reason)->toBe('quiet_hours')
            ->and($send->due_at->setTimezone('Asia/Jerusalem')->format('D H:i'))->toBe('Sat 20:00');
    });

    it('falls back to the default video and sentence when the rule video cannot be fetched', function () {
        Welcome::fakeHttp(['https://formy.example.test/video/how-to/send-form-for-signature-whatsapp*' => Http::response('', 404)]);
        Welcome::live(['delay_seconds' => 0]);
        welcomeRunnerAccount(['signup_intent' => 'signing']);

        welcomeRunnerRun();

        $template = welcomeRunnerSentTemplate();
        expect($template['components'][0]['parameters'][0]['video']['link'])->toEndWith('create-form-with-ai-portrait.42da57f3.mp4')
            ->and($template['components'][1]['parameters'][1]['text'])->toBe('יוצרים טופס עם AI ומשנים אותו בשיחה')
            ->and($template['components'][2]['parameters'][0]['text'])->toContain('utm_campaign=signing');
    });

    it('retries later when no video can be fetched at all', function () {
        Welcome::fakeHttp(['https://formy.example.test/video/*' => Http::response('', 404)]);
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();

        expect(welcomeRunnerRun())->toBe(['retrying' => 1]);
        expect(welcomeRunnerSend($user)->error_code)->toBe('video_unavailable');
        Http::assertNotSent(fn ($request) => $request->url() === Welcome::SEND_URL);
    });
});

describe('failures', function () {
    it('retries a connection error or a 5xx at one minute, ten minutes and an hour, then gives up', function (string $failure) {
        Welcome::fakeHttp([Welcome::SEND_URL => $failure === 'connection'
            ? fn () => throw new ConnectionException('timed out')
            : Http::response(['error' => ['code' => 1, 'message' => 'temporarily unavailable']], 503)]);
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();
        $send = welcomeRunnerSend($user);

        foreach ([60, 600, 3600] as $wait) {
            expect(welcomeRunnerRun())->toBe(['retrying' => 1]);
            $send->refresh();
            expect($send->status)->toBe('pending')
                ->and($send->due_at->diffInSeconds(now(), true))->toBeGreaterThanOrEqual($wait - 1);
            $this->travel($wait + 1)->seconds();
        }

        welcomeRunnerRun();
        expect($send->refresh()->status)->toBe('failed')
            ->and($send->skip_reason)->toBe('retries_exhausted')
            ->and($send->attempts)->toBe(4)
            ->and($send->retryable())->toBeTrue();
    })->with(['server error' => ['5xx'], 'connection error' => ['connection']]);

    it('records a send Meta accepted behind an unknown outcome instead of sending it twice', function () {
        Welcome::fakeHttp([Welcome::SEND_URL => Http::response([], 500)]);
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();
        welcomeRunnerRun();
        $send = welcomeRunnerSend($user);
        $delivery = MessagingDelivery::sole();
        expect($delivery->status)->toBe('unknown')->and($send->messaging_delivery_id)->toBe($delivery->id);

        app(DeliveryLedger::class)->recordMetaStatus([
            'waba_id' => '223456', 'sender_phone_number_id' => '323456',
            'provider_message_id' => Welcome::MESSAGE_ID, 'recipient_hash' => $delivery->recipient_hash,
            'correlation_uuid' => $delivery->uuid, 'status' => 'delivered', 'occurred_at' => now()->timestamp,
        ]);
        $this->travel(2)->minutes();
        welcomeRunnerRun();

        expect($send->refresh()->status)->toBe('sent');
        Http::assertSentCount(2);
    });

    it('fails a number that is not on WhatsApp for good', function () {
        Welcome::fakeHttp([Welcome::SEND_URL => Http::response(['error' => ['code' => 131026, 'message' => 'undeliverable']], 400)]);
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();

        welcomeRunnerRun();

        expect(welcomeRunnerSend($user)->status)->toBe('failed')
            ->and(welcomeRunnerSend($user)->skip_reason)->toBe('not_on_whatsapp')
            ->and(welcomeRunnerSend($user)->error_code)->toBe('131026');
    });

    it('fails on a template error and shows it on the health strip', function () {
        Welcome::fakeHttp([Welcome::SEND_URL => Http::response(['error' => ['code' => 132001, 'message' => 'template does not exist']], 400)]);
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();

        welcomeRunnerRun();

        expect(welcomeRunnerSend($user)->skip_reason)->toBe('template_error');
        expect(app(\App\Services\Messaging\Welcome\WelcomeHealth::class)->readiness()['last_error'])
            ->toMatchArray(['code' => '132001', 'reason' => 'template_error']);
    });

    it('carries a failure Meta reports on the callback onto the welcome', function (string $code, string $status, ?string $reason) {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();
        welcomeRunnerRun();
        $delivery = MessagingDelivery::sole();

        app(DeliveryLedger::class)->recordMetaStatus([
            'waba_id' => '223456', 'sender_phone_number_id' => '323456',
            'provider_message_id' => $delivery->provider_message_id, 'recipient_hash' => $delivery->recipient_hash,
            'correlation_uuid' => $delivery->uuid, 'status' => 'failed', 'occurred_at' => now()->timestamp,
            'error_code' => $code,
        ]);
        welcomeRunnerRun();

        $send = welcomeRunnerSend($user);
        expect($send->status)->toBe($status)->and($send->skip_reason)->toBe($reason)->and($send->error_code)->toBe($code);
    })->with([
        'not on WhatsApp' => ['131026', 'failed', 'not_on_whatsapp'],
        'frequency limit' => ['131049', 'pending', null],
    ]);

    it('tries a frequency-limited welcome once more a day later, and only once', function () {
        Welcome::fakeHttp([Welcome::SEND_URL => Http::response(['error' => ['code' => 131049, 'message' => 'not delivered']], 400)]);
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();

        welcomeRunnerRun();
        $send = welcomeRunnerSend($user);
        expect($send->status)->toBe('pending')->and($send->due_at->diffInHours(now(), true))->toBeGreaterThan(23);

        $this->travel(25)->hours();
        welcomeRunnerRun();
        expect($send->refresh()->status)->toBe('failed')->and($send->error_code)->toBe('131049');
        Http::assertSentCount(4);
    });

    it('puts a row a worker died on back in the queue', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();
        WhatsappWelcomeSend::where('user_id', $user->id)->update(['status' => 'sending', 'updated_at' => now()->subMinutes(20)]);

        welcomeRunnerRun();
        expect(welcomeRunnerSend($user)->status)->toBe('pending');

        $this->travel(2)->minutes();
        welcomeRunnerRun();
        expect(welcomeRunnerSend($user)->status)->toBe('sent');
    });
});

describe('the scheduled command', function () {
    it('runs every minute without overlapping', function () {
        $event = collect(app(\Illuminate\Console\Scheduling\Schedule::class)->events())
            ->first(fn ($event) => str_contains((string) $event->command, 'formy:whatsapp:send-welcomes'));

        expect($event)->not->toBeNull()
            ->and($event->expression)->toBe('* * * * *')
            ->and($event->withoutOverlapping)->toBeTrue();
    });

    it('sends what is due', function () {
        Welcome::fakeHttp();
        Welcome::live(['delay_seconds' => 0]);
        $user = welcomeRunnerAccount();

        $this->artisan('formy:whatsapp:send-welcomes')->expectsOutput('sent: 1')->assertSuccessful();

        expect(welcomeRunnerSend($user)->status)->toBe('sent');
    });
});
