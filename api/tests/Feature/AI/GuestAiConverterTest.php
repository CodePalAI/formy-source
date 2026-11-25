<?php

use App\Jobs\Form\GenerateGuestAiForm;
use App\Models\AdminAuditLog;
use App\Models\AI\AiUsageEvent;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\AI\AiGuestSession;
use App\Models\User;
use App\Rules\ValidReCaptcha;
use App\Service\AI\Guest\GuestAiCapabilities;
use App\Service\AI\Guest\GuestAiConversions;
use App\Service\AI\Guest\GuestAiIdentity;
use App\Service\AI\Guest\GuestAiSwitch;
use App\Service\AI\GuestAiAvailability;
use App\Service\Plans\PlanUsageCounter;
use Illuminate\Http\UploadedFile;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;

/*
 * The converter that works without an account: its gate, the capability a
 * guest reads the result with, and everything that stands between an upload
 * and a paid model call - the file rules, the CAPTCHA, the guest's own daily
 * limits and the day's budget for all guests.
 */

const GUEST_DEVICE = 'device-aaaaaaaaaaaaaaaa';

beforeEach(function () {
    Storage::fake();
    Cache::flush();
    Queue::fake();
    config([
        'formy.guest_ai.enabled' => true,
        'formy.guest_ai.assume_ready_in_tests' => true,
        'services.openai.api_key' => 'test-key',
        'services.re_captcha.secret_key' => 'captcha-secret',
        'services.re_captcha.site_key' => 'captcha-site',
        'app.front_url' => 'https://formy.co.il',
        'services.openai.document_reading.qpdf_binary' => '',
    ]);
    $this->captcha = ['success' => true, 'hostname' => 'formy.co.il'];
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => fn () => Http::response($this->captcha)]);
});

function guestPdf(int $pages = 2, string $name = 'טופס הרשמה.pdf'): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($pages));
}

function guestUpload($test, ?UploadedFile $file = null, array $fields = [], array $headers = [])
{
    return $test->post(route('forms.ai-guest.generate'), array_merge([
        'file' => $file ?? guestPdf(),
        'consent' => '1',
        'consent_version' => config('formy.guest_ai.consent_version'),
        'g-recaptcha-response' => 'solved-captcha',
    ], $fields), array_merge([
        'Accept' => 'application/json',
        GuestAiIdentity::DEVICE_HEADER => GUEST_DEVICE,
    ], $headers));
}

function guestRead($test, ?string $token)
{
    return $test->getJson(route('forms.ai-guest.show'), $token === null ? [] : [GuestAiCapabilities::HEADER => $token]);
}

it('keeps every guest route closed while the deployment flag is off', function () {
    config(['formy.guest_ai.assume_ready_in_tests' => false, 'formy.guest_ai.enabled' => false]);

    expect(GuestAiAvailability::CAPABILITY_HANDOFF_READY)->toBeTrue()
        ->and(GuestAiAvailability::status())->toBe(['enabled' => false, 'reason' => 'disabled']);

    guestUpload($this)->assertNotFound();
    guestRead($this, GuestAiCapabilities::issue()['token'])->assertNotFound();
    $this->getJson(route('forms.ai-guest.status'))->assertOk()
        ->assertJsonPath('enabled', false)
        ->assertJsonPath('reason', 'disabled')
        ->assertJsonPath('captcha.site_key', null);

    expect(AiFormCompletion::count())->toBe(0);
    Queue::assertNothingPushed();
});

it('names why the converter is closed, cheapest reason first', function (array $config, ?callable $arrange, string $reason, int $status) {
    config($config);
    if ($arrange !== null) {
        $arrange();
    }

    expect(GuestAiAvailability::status())->toBe(['enabled' => false, 'reason' => $reason]);
    guestUpload($this)->assertStatus($status);
})->with([
    'not deployed' => [['formy.guest_ai.enabled' => false], null, 'disabled', 404],
    'no provider' => [['services.openai.api_key' => null], null, 'provider_unavailable', 404],
    'no CAPTCHA it can verify' => [['services.re_captcha.secret_key' => null], null, 'captcha_unavailable', 404],
    'paused' => [[], fn () => app(GuestAiSwitch::class)->pause('abuse'), 'paused', 503],
    'out of budget' => [['formy.guest_ai.daily_conversions' => 0], null, 'budget_exhausted', 503],
]);

it('keeps the guest routes apart from the authoring routes and their sign-in', function () {
    $routes = collect(app('router')->getRoutes()->getRoutes())
        ->filter(fn ($route) => str_starts_with((string) $route->getName(), 'forms.ai-guest.'))
        ->keyBy(fn ($route) => $route->getName());

    expect($routes->keys()->sort()->values()->all())->toBe(['forms.ai-guest.claim', 'forms.ai-guest.generate', 'forms.ai-guest.show', 'forms.ai-guest.status']);

    foreach ($routes->except('forms.ai-guest.claim') as $name => $route) {
        expect($route->gatherMiddleware())->not->toContain('auth.multi')->not->toContain('resolve.actor');
        if ($name !== 'forms.ai-guest.status') {
            expect($route->gatherMiddleware())->toContain(\App\Http\Middleware\EnsureGuestAiAvailable::class);
        }
    }
});

it('describes the open converter and its limits for the widget', function () {
    $this->getJson(route('forms.ai-guest.status'))->assertOk()
        ->assertHeader('Cache-Control', 'no-store, private')
        ->assertJson([
            'enabled' => true,
            'reason' => null,
            'limits' => [
                'files' => 1,
                'accepted_types' => ['application/pdf', 'image/jpeg', 'image/png'],
                'max_bytes' => 5 * 1024 * 1024,
                'max_pages' => 3,
                'per_device_daily' => 2,
            ],
            'preview_minutes' => 30,
            'claim_minutes' => 60,
            'consent_version' => '2026-10-17',
            'captcha' => ['provider' => 'recaptcha', 'site_key' => 'captcha-site'],
        ]);
});

it('accepts one document and hands back a capability that only its hash is kept of', function () {
    // Expiry is computed before the insert stamps created_at; without a frozen
    // clock a second boundary between them makes the 30 minutes read 29.98.
    $this->freezeSecond();
    $response = guestUpload($this)->assertCreated()->assertHeader('Cache-Control', 'no-store, private');
    $token = $response->json('capability');

    expect(GuestAiCapabilities::wellFormed($token))->toBeTrue();

    $completion = AiFormCompletion::sole();
    $session = AiGuestSession::sole();

    expect($completion->only(['type', 'guest', 'user_id', 'form_prompt', 'status']))->toBe([
        'type' => AiFormCompletion::TYPE_FORM,
        'guest' => true,
        'user_id' => null,
        'form_prompt' => '',
        'status' => AiFormCompletion::STATUS_PENDING,
    ])
        ->and($completion->ip)->toBe(GuestAiIdentity::ipKey('127.0.0.1'))->not->toContain('127.0.0.1')
        ->and($completion->generation_params)->toEqual(GuestAiConversions::generationParams())
        ->and($completion->context['document_units'])->toBe(2)
        ->and(Storage::exists($completion->context['attachments'][0]['path']))->toBeTrue()
        ->and($completion->context['attachments'][0]['path'])->toStartWith('tmp/ai-guest/')
        ->and($session->token_hash)->toBe(hash('sha256', $token))
        ->and(json_encode(DB::table('ai_guest_sessions')->get()))->not->toContain($token)
        ->and($session->device_hash)->toBe(GuestAiIdentity::deviceKey(GUEST_DEVICE))
        ->and($session->expires_at->diffInMinutes($session->created_at, true))->toEqual(30)
        ->and($session->claimable_until->diffInMinutes($session->created_at, true))->toEqual(60)
        ->and($response->json('expires_at'))->toBe($session->expires_at->toIso8601String());

    Queue::assertPushedOn('ai-guest', GenerateGuestAiForm::class);
});

it('reads the result only with its capability, from the header, while the preview lasts', function () {
    $token = guestUpload($this)->json('capability');
    $completion = AiFormCompletion::sole();

    guestRead($this, $token)->assertOk()
        ->assertJsonPath('status', 'pending')
        ->assertJsonPath('result', null);

    $completion->update(['status' => AiFormCompletion::STATUS_COMPLETED, 'result' => ['title' => 'טופס הרשמה', 'properties' => []]]);

    $read = guestRead($this, $token)->assertOk()
        ->assertJsonPath('status', 'completed')
        ->assertJsonPath('result.title', 'טופס הרשמה');

    expect(array_keys($read->json()))->toBe(['status', 'result', 'error_code', 'message', 'expires_at', 'claimable_until'])
        ->and($read->getContent())->not->toContain((string) $completion->ip);

    // A token anywhere but the header opens nothing.
    $this->getJson(route('forms.ai-guest.show', ['capability' => $token]))->assertNotFound();
    guestRead($this, GuestAiCapabilities::issue()['token'])->assertNotFound()->assertJsonPath('reason', 'unknown');
    guestRead($this, 'not-a-token')->assertNotFound();

    $this->travel(31)->minutes();
    guestRead($this, $token)->assertStatus(410)->assertJsonPath('reason', 'expired');
});

it('stops the guest reading a result once it has been claimed', function () {
    $token = guestUpload($this)->json('capability');
    AiGuestSession::sole()->update(['claimed_at' => now(), 'claimed_by_user_id' => User::factory()->create()->id]);

    guestRead($this, $token)->assertStatus(410)->assertJsonPath('reason', 'claimed');
});

it('says why a conversion failed', function () {
    $token = guestUpload($this)->json('capability');
    AiFormCompletion::sole()->update(['status' => 'failed', 'error' => 'לא הצלחנו', 'error_code' => 'generation_failed']);

    guestRead($this, $token)->assertOk()
        ->assertJsonPath('status', 'failed')
        ->assertJsonPath('error_code', 'generation_failed')
        ->assertJsonPath('message', 'לא הצלחנו')
        ->assertJsonPath('result', null);
});

it('never reads a completion with no owner by the address it came from', function () {
    $orphan = AiFormCompletion::create(['form_prompt' => 'old', 'ip' => '127.0.0.1', 'status' => 'completed', 'result' => json_encode(['title' => 'secret'])]);

    $this->getJson(route('forms.ai.show', $orphan))->assertUnauthorized();
    $this->actingAs(User::factory()->create(), 'api')->getJson(route('forms.ai.show', $orphan))->assertForbidden();

    $owner = User::factory()->create();
    $owned = AiFormCompletion::create(['form_prompt' => 'mine', 'ip' => '10.0.0.1', 'user_id' => $owner->id, 'status' => 'completed']);
    $this->actingAs($owner, 'api')->getJson(route('forms.ai.show', $owned))->assertOk();

    // The owner deleted: the row stays, and nobody reads it by address.
    $owned->forceFill(['user_id' => null])->save();
    $this->actingAs(User::factory()->create(), 'api')->getJson(route('forms.ai.show', $owned))->assertForbidden();
    expect($owned->fresh()->isReadableBy(null))->toBeFalse();
});

it('reads a local actor’s completions by identity, as it always did', function () {
    Queue::fake();
    $user = User::factory()->create(['email' => 'local@formy.test']);
    $this->createUserWorkspace($user);
    config(['formy.actor_provider' => 'local', 'formy.local_actor.email' => $user->email, 'formy.pricing_enabled' => false]);

    $id = $this->postJson(route('forms.ai.generate'), ['form_prompt' => 'טופס יצירת קשר'])->assertSuccessful()->json('ai_form_completion_id');

    expect(AiFormCompletion::findOrFail($id)->user_id)->toBe($user->id);
    $this->getJson(route('forms.ai.show', $id))->assertOk();
});

it('takes only one PDF, JPG or PNG within the size and page limits', function (Closure $file, int $status, ?string $reason) {
    $response = guestUpload($this, $file())->assertStatus($status);

    if ($reason !== null) {
        $response->assertJsonPath('reason', $reason);
    }

    expect(AiFormCompletion::count())->toBe(0)
        ->and(Storage::allFiles('tmp/ai-guest'))->toBe([]);
    Http::assertNothingSent();
})->with([
    'a Word document' => [fn () => UploadedFile::fake()->createWithContent('form.docx', DocumentFixtures::docx('שם מלא')), 422, null],
    'over 5MB' => [fn () => UploadedFile::fake()->create('big.pdf', 5121, 'application/pdf'), 422, null],
    'text dressed as a PDF' => [fn () => UploadedFile::fake()->createWithContent('form.pdf', 'just text'), 422, null],
    'four pages' => [fn () => guestPdf(4), 422, 'too_long'],
    'a screenshot too tall to read in three slices' => [fn () => UploadedFile::fake()->createWithContent('long.png', DocumentFixtures::screenshot(400, 6000)), 422, 'too_long'],
]);

it('accepts a photo, counted as the slices it will be read in', function () {
    guestUpload($this, UploadedFile::fake()->createWithContent('scan.png', DocumentFixtures::screenshot(800, 1000)))->assertCreated();

    expect(AiFormCompletion::sole()->context['document_units'])->toBe(1);
});

it('asks Google about the CAPTCHA only once the cheap checks pass, and refuses a token solved elsewhere', function (array $google) {
    $this->captcha = $google;

    guestUpload($this)->assertStatus(422)->assertJsonPath('reason', 'captcha');

    expect(AiFormCompletion::count())->toBe(0)
        ->and(Cache::get('guest-ai:conversions:' . now('Asia/Jerusalem')->toDateString()))->toBeNull();
    Http::assertSent(fn ($request) => $request['secret'] === 'captcha-secret' && ! isset($request['remoteip']));
})->with([
    'unsolved' => [['success' => false]],
    'solved on another site' => [['success' => true, 'hostname' => 'evil.example']],
    'no hostname' => [['success' => true]],
]);

it('requires the consent the widget shows, in its current wording', function () {
    guestUpload($this, fields: ['consent' => '0'])->assertUnprocessable()->assertJsonValidationErrors('consent');
    guestUpload($this, fields: ['consent_version' => '2025-01-01'])->assertUnprocessable()->assertJsonValidationErrors('consent_version');
    guestUpload($this, fields: ['g-recaptcha-response' => ''])->assertUnprocessable()->assertJsonValidationErrors('g-recaptcha-response');

    expect(AiGuestSession::count())->toBe(0);
});

it('holds a device to its daily conversions and a network to its roomier limit', function () {
    config(['formy.guest_ai.per_ip_daily' => 3, 'formy.guest_ai.per_ip_burst' => 100]);

    guestUpload($this)->assertCreated();
    guestUpload($this)->assertCreated();
    guestUpload($this)->assertStatus(429)->assertJsonPath('reason', 'device_limit')
        ->assertJsonPath('message', trans('messages.guest_ai.device_limit', ['count' => 2]));

    guestUpload($this, headers: [GuestAiIdentity::DEVICE_HEADER => 'device-bbbbbbbbbbbbbbbb'])->assertCreated();
    guestUpload($this, headers: [GuestAiIdentity::DEVICE_HEADER => 'device-cccccccccccccccc'])->assertStatus(429)->assertJsonPath('reason', 'ip_limit');

    expect(AiFormCompletion::count())->toBe(3);

    // A new Israel day starts every limit over.
    $this->travelTo(now('Asia/Jerusalem')->addDay()->startOfDay()->addMinute());
    guestUpload($this)->assertCreated();
});

it('counts an IPv6 subscriber by their /64', function () {
    expect(GuestAiIdentity::ipKey('2001:db8:1:2::1'))->toBe(GuestAiIdentity::ipKey('2001:db8:1:2:ffff::9'))
        ->and(GuestAiIdentity::ipKey('2001:db8:1:3::1'))->not->toBe(GuestAiIdentity::ipKey('2001:db8:1:2::1'))
        ->and(GuestAiIdentity::ipKey('::ffff:203.0.113.7'))->toBe(GuestAiIdentity::ipKey('203.0.113.7'))
        ->and(GuestAiIdentity::deviceKey('short'))->toBeNull()
        ->and(GuestAiIdentity::deviceKey(str_repeat('a', 16)))->toHaveLength(64);
});

it('stops a burst of uploads from one network, accepted or not', function () {
    config(['formy.guest_ai.per_ip_burst' => 3]);
    $this->withMiddleware(\Illuminate\Routing\Middleware\ThrottleRequests::class);

    guestUpload($this, fields: ['consent' => '0'])->assertUnprocessable();
    guestUpload($this, fields: ['consent' => '0'])->assertUnprocessable();
    guestUpload($this)->assertCreated();
    guestUpload($this)->assertStatus(429)->assertJsonPath('reason', 'burst_limit');
});

it('stops at the day’s count of conversions, for every guest together', function () {
    config(['formy.guest_ai.daily_conversions' => 1]);

    guestUpload($this)->assertCreated();
    guestUpload($this, headers: [GuestAiIdentity::DEVICE_HEADER => 'device-bbbbbbbbbbbbbbbb'])
        ->assertStatus(503)->assertJsonPath('reason', 'budget_exhausted');

    expect(AiFormCompletion::count())->toBe(1);
});

it('stops when what guests spent today, and what is still running, reaches the budget', function () {
    config(['formy.guest_ai.daily_budget_usd' => 0.80, 'formy.guest_ai.reserve_usd' => 0.30]);
    $logged = new ArrayObject();
    Log::listen(fn (MessageLogged $event) => $logged->append($event));

    AiUsageEvent::query()->insert(['operation' => 'form', 'is_guest' => true, 'model' => 'gpt-6.1-sol', 'outcome' => 'ok', 'duration_ms' => 1, 'cost_micros' => 300_000, 'created_at' => now()]);
    AiUsageEvent::query()->insert(['operation' => 'form', 'is_guest' => false, 'model' => 'gpt-6.1-sol', 'outcome' => 'ok', 'duration_ms' => 1, 'cost_micros' => 9_000_000, 'created_at' => now()]);

    // $0.30 spent and $0.30 held for this one: fits $0.80. The next would
    // need $0.30 more on top of the first one's reservation: it does not.
    guestUpload($this)->assertCreated();
    guestUpload($this, headers: [GuestAiIdentity::DEVICE_HEADER => 'device-bbbbbbbbbbbbbbbb'])
        ->assertStatus(503)->assertJsonPath('reason', 'budget_exhausted');
    guestUpload($this, headers: [GuestAiIdentity::DEVICE_HEADER => 'device-cccccccccccccccc'])->assertStatus(503);

    $alerts = collect($logged->getArrayCopy())->filter(fn ($line) => $line->message === 'GuestAiBudgetExhausted');

    expect($alerts)->toHaveCount(1)
        ->and($alerts->first()->level)->toBe('critical')
        ->and(AiFormCompletion::count())->toBe(1);
});

it('refuses new conversions while too many are waiting', function () {
    config(['formy.guest_ai.max_pending' => 1, 'formy.guest_ai.per_ip_burst' => 100]);

    guestUpload($this)->assertCreated();
    guestUpload($this, headers: [GuestAiIdentity::DEVICE_HEADER => 'device-bbbbbbbbbbbbbbbb'])
        ->assertStatus(503)->assertJsonPath('reason', 'busy');
});

it('pauses and resumes from the command line', function () {
    $this->artisan('formy:guest-ai', ['action' => 'pause', '--reason' => 'abuse wave'])->assertSuccessful();

    expect(app(GuestAiSwitch::class)->state()['reason'])->toBe('abuse wave');
    guestUpload($this)->assertStatus(503)->assertJsonPath('reason', 'paused');
    $this->getJson(route('forms.ai-guest.status'))->assertJsonPath('reason', 'paused');

    $this->artisan('formy:guest-ai', ['action' => 'resume'])->assertSuccessful();
    guestUpload($this)->assertCreated();

    $this->artisan('formy:guest-ai', ['action' => 'explode'])->assertExitCode(2);
});

it('lets only admins pause and resume, and audits both', function () {
    $this->getJson('/admin/guest-ai')->assertUnauthorized();
    $this->actingAs(User::factory()->create(), 'api')->postJson('/admin/guest-ai/pause')->assertForbidden();

    $admin = User::factory()->create(['email' => 'guest-ai-admin@example.test']);
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAs($admin, 'api');

    $this->postJson('/admin/guest-ai/pause', ['reason' => 'cost spike'])->assertOk()
        ->assertJsonPath('status.reason', 'paused')
        ->assertJsonPath('pause.reason', 'cost spike')
        ->assertJsonPath('pause.paused_by', $admin->id);
    $this->getJson('/admin/guest-ai')->assertOk()->assertJsonPath('today.conversion_cap', 100);
    $this->postJson('/admin/guest-ai/resume')->assertOk()->assertJsonPath('status.enabled', true);

    expect(AdminAuditLog::query()->pluck('action')->all())->toBe(['guest_ai.paused', 'guest_ai.resumed']);
});

it('never charges anyone’s plan for a guest conversion', function () {
    guestUpload($this)->assertCreated();

    expect(DB::table('plan_usage_counters')->where('metric', PlanUsageCounter::METRIC_AI_GENERATIONS)->count())->toBe(0)
        ->and(AiFormCompletion::sole()->wasCharged())->toBeFalse();
});

it('logs the capability nowhere', function () {
    $lines = new ArrayObject();
    Log::listen(fn (MessageLogged $event) => $lines->append($event));

    $token = guestUpload($this)->json('capability');
    guestRead($this, $token)->assertOk();

    foreach ($lines as $line) {
        expect($line->message . json_encode($line->context, JSON_PARTIAL_OUTPUT_ON_ERROR))
            ->not->toContain($token)
            ->not->toContain('127.0.0.1')
            ->not->toContain('טופס הרשמה');
    }
});

it('keeps the capability and the device id out of Sentry', function () {
    $event = \Sentry\Event::createEvent();
    $event->setRequest(['url' => 'https://api.formy.co.il/forms/ai-guest/completion', 'headers' => [
        'X-Formy-Guest-Capability' => ['fgc_secret'],
        'x-formy-guest-device' => ['device-aaaaaaaaaaaaaaaa'],
        'Accept' => ['application/json'],
    ]]);

    $headers = \App\Service\Observability\SentryUrlScrubber::scrubEvent($event)->getRequest()['headers'];

    expect($headers['X-Formy-Guest-Capability'])->toBe(['[redacted]'])
        ->and($headers['x-formy-guest-device'])->toBe(['[redacted]'])
        ->and($headers['Accept'])->toBe(['application/json']);
});
