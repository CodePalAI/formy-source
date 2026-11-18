<?php

use App\Models\User;
use App\Rules\ValidReCaptcha;
use App\Service\Acquisition\AcquisitionAttributionService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;

beforeEach(function () {
    Cache::flush();
    Notification::fake();
    Http::preventStrayRequests();
    Http::fake([ValidReCaptcha::RECAPTCHA_VERIFY_URL => Http::response(['success' => true])]);
});

afterEach(function () {
    Carbon::setTestNow();
});

it('records missing or invalid capture without manufacturing a direct observation', function (?array $payload, string $status) {
    $result = app(AcquisitionAttributionService::class)->normalize($payload);
    expect($result['acquisition_channel'] ?? null)->toBeNull()
        ->and($result['first_landing_page'] ?? null)->toBeNull()
        ->and($result['acquisition_data'])->toMatchArray([
            'normalizer_version' => 3,
            'payload_source' => 'none',
            'coverage_status' => $status,
        ]);
})->with([
    'missing' => [null, 'missing'],
    'empty' => [[], 'missing'],
    'consent only' => [['marketing_consent' => false], 'invalid'],
    'invalid fields' => [['landing_page' => ['nested'], 'referrer' => 'javascript:alert(1)'], 'invalid'],
    'metadata only' => [['captured_at' => '2020-01-01T00:00:00Z', 'screen' => ['width' => 100, 'height' => 100]], 'invalid'],
]);

it('uses explicit source-host rules without conflating identity and document services with search', function (string $referrer, string $channel, string $basis) {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => '/register',
        'referrer' => $referrer,
    ]);
    expect($result['acquisition_channel'])->toBe($channel)
        ->and($result['first_landing_page'])->toBe('/register')
        ->and($result['acquisition_data']['classification_basis'])->toBe($basis);
})->with([
    ['https://www.google.co.il/', 'organic', 'web_search_host'],
    ['https://www.google.com.br/', 'organic', 'web_search_host'],
    ['https://www.google.co.uk./', 'organic', 'web_search_host'],
    ['https://cn.bing.com/', 'organic', 'web_search_host'],
    ['https://html.duckduckgo.com/', 'organic', 'web_search_host'],
    ['https://search.brave.com/', 'organic', 'web_search_host'],
    ['https://uk.search.yahoo.com/', 'organic', 'web_search_host'],
    ['android-app://com.google.android.googlequicksearchbox/', 'organic', 'google_app_proxy'],
    ['android-app://com.google.android.gm/', 'referral', 'app_referrer'],
    ['https://notgoogle.example/', 'referral', 'external_referrer'],
    ['https://google.com.example/', 'referral', 'external_referrer'],
    ['https://google.invalid/', 'referral', 'external_referrer'],
    ['https://accounts.google.com/', 'referral', 'external_referrer'],
    ['https://docs.google.com/', 'referral', 'external_referrer'],
    ['https://mail.google.com/', 'referral', 'external_referrer'],
    ['https://mail.yahoo.com/', 'referral', 'external_referrer'],
    ['https://brave.com/', 'referral', 'external_referrer'],
    ['https://facebook.com.example/', 'referral', 'external_referrer'],
    ['https://l.facebook.com/', 'social', 'social_host'],
]);

it('honors campaign precedence rather than an unrelated referrer', function (array $campaign, string $expected) {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => '/',
        'referrer' => 'https://www.google.com/',
        ...$campaign,
    ]);
    expect($result['acquisition_channel'])->toBe($expected);
})->with([
    [['utm_medium' => 'cpc', 'utm_source' => 'newsletter'], 'paid'],
    [['utm_medium' => 'email', 'utm_source' => 'google'], 'email'],
    [['utm_medium' => 'social'], 'social'],
    [['utm_medium' => 'referral', 'utm_source' => 'partner'], 'referral'],
    [['utm_medium' => 'unrecognized', 'utm_source' => 'google'], 'referral'],
    [['utm_source' => 'notgoogle'], 'referral'],
    [['utm_source' => 'not-a-newsletter'], 'referral'],
    [['utm_source' => 'newsletter'], 'email'],
    [['utm_source' => 'FACEBOOK'], 'social'],
]);

it('preserves prior acquisition and capture time through email signup instead of taking newer legacy data', function () {
    $first = [
        'landing_page' => '/original',
        'referrer' => 'https://www.google.co.il/',
        'captured_at' => '2020-01-01T00:00:00Z',
    ];
    $this->postJson('/register', [
        'name' => 'First Touch',
        'email' => 'first-touch@example.com',
        'password' => 'Abcd@1234',
        'password_confirmation' => 'Abcd@1234',
        'agree_terms' => true,
        'g-recaptcha-response' => 'synthetic',
        'acquisition' => $first,
        'utm_data' => [['utmParams' => ['utm_source' => 'facebook']]],
    ])->assertSuccessful();

    $user = User::whereEmail('first-touch@example.com')->firstOrFail();
    expect($user->first_landing_page)->toBe('/original')
        ->and($user->first_referrer)->toBe($first['referrer'])
        ->and($user->acquisition_channel)->toBe('organic')
        ->and($user->acquisition_data['captured_at'])->toBe($first['captured_at'])
        ->and($user->acquisition_data['normalizer_version'])->toBe(3)
        ->and($user->acquisition_data['payload_source'])->toBe('first_touch')
        ->and($user->acquisition_data)->not->toHaveKey('capture_version');
});

it('uses legacy evidence only when the first-touch payload has no usable acquisition fields', function () {
    $result = app(AcquisitionAttributionService::class)->normalize(['marketing_consent' => false], [
        ['utmParams' => ['utm_source' => 'newsletter'], 'timestamp' => 1700000000],
        ['utmParams' => ['utm_source' => 'facebook']],
    ]);
    expect($result['first_utm_source'])->toBe('newsletter')
        ->and($result['acquisition_data']['captured_at'])->toBe('1700000000')
        ->and($result['acquisition_data']['payload_source'])->toBe('legacy_utm')
        ->and($result['acquisition_data']['coverage_status'])->toBe('partial');
});

it('does not turn discarded source evidence or bare click identifiers into direct attribution', function (array $extra) {
    $result = app(AcquisitionAttributionService::class)->normalize(['landing_page' => '/login', ...$extra]);
    expect($result['acquisition_channel'])->toBeNull()
        ->and($result['acquisition_data']['classification_basis'])->toBe('insufficient_capture');
})->with([
    [['omitted_fields' => ['utm_source']]],
    [['referrer' => 'javascript:private()']],
    [['referrer' => '/pricing']],
    [['utm_source' => ['google', 'facebook']]],
    [['gclid' => 'only-a-click-id']],
]);

it('bounds and redacts old-client payloads while preserving the original timestamp and denying Meta identifiers', function () {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => 'https://formy.co.il/password/reset/private-token?email=private@example.test',
        'referrer' => 'https://user:password@example.com/email/verify/private-id/private-hash?code=private-code#private-fragment',
        'utm_campaign' => str_repeat('a', 1000),
        'captured_at' => '2020-01-01T00:00:00Z',
        'capture_version' => 99,
        'screen' => ['width' => 1920, 'height' => 1080, 'private' => str_repeat('x', 10000)],
        'fbp' => 'must-not-persist',
        'fbc' => 'must-not-persist',
        'gclid' => str_repeat('x', 256),
        'marketing_consent' => false,
        'omitted_fields' => ['utm_source', ['nested'], 'private-value'],
    ]);
    expect($result['first_landing_page'])->toBe('/password/reset/[redacted]')
        ->and($result['first_referrer'])->toBe('https://example.com/email/verify/[redacted]/private-hash')
        ->and($result['acquisition_data']['screen'])->toBe(['width' => 1920, 'height' => 1080])
        ->and(strlen($result['first_utm_campaign']))->toBe(255)
        ->and($result['acquisition_data']['captured_at'])->toBe('2020-01-01T00:00:00Z')
        ->and($result['acquisition_data']['capture_version'])->toBe(99)
        ->and($result['acquisition_data']['omitted_fields'])->toContain('utm_campaign')
        ->and($result['acquisition_data'])->not->toHaveKeys(['fbp', 'fbc', 'gclid'])
        ->and(json_encode($result))->not->toContain('private-token', 'private@example', 'private-code', 'private-fragment', 'must-not-persist', 'private-value');
});

it('marks recovered observations partial and never substitutes signup time for an absent capture time', function () {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => '/login',
        'capture_status' => 'recovered_invalid',
        'capture_version' => 2,
    ]);
    expect($result['first_landing_page'])->toBe('/login')
        ->and($result['acquisition_data']['coverage_status'])->toBe('partial')
        ->and($result['acquisition_data'])->not->toHaveKey('captured_at');
});

it('ignores blank optional tags on an otherwise genuinely direct first touch', function () {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => '/login', 'utm_source' => ' ', 'utm_medium' => '', 'referrer' => '',
    ]);
    expect($result['acquisition_channel'])->toBe('direct')
        ->and($result['acquisition_data']['coverage_status'])->toBe('captured');
});

it('retains available capture provenance even if its observation is unusable', function () {
    $result = app(AcquisitionAttributionService::class)->normalize([
        'landing_page' => ['invalid'],
        'captured_at' => '2020-01-01T00:00:00Z',
        'capture_version' => 99,
    ]);
    expect($result['acquisition_channel'] ?? null)->toBeNull()
        ->and($result['acquisition_data']['captured_at'])->toBe('2020-01-01T00:00:00Z')
        ->and($result['acquisition_data']['capture_version'])->toBe(99)
        ->and($result['acquisition_data']['coverage_status'])->toBe('invalid');
});

it('keeps missing versioned records out of tracked coverage for separate deployment periods', function () {
    Carbon::setTestNow(Carbon::parse('2026-09-05T12:00:00Z'));
    config(['opnform.admin_emails' => ['coverage-admin@example.com']]);
    $admin = $this->createUser(['email' => 'coverage-admin@example.com', 'created_at' => '2026-08-01 00:00:00']);
    $service = app(AcquisitionAttributionService::class);
    $this->createUser(['created_at' => '2026-09-02 10:00:00', 'acquisition_channel' => 'organic']);
    $this->createUser(['created_at' => '2026-09-02 11:00:00']);
    $this->createUser(['created_at' => '2026-09-03 10:00:00', ...$service->normalize(['landing_page' => '/'])]);
    $this->createUser(['created_at' => '2026-09-03 11:00:00', ...$service->normalize(['marketing_consent' => false])]);
    $this->createUser(['created_at' => '2026-09-03 12:00:00', ...$service->normalize(null)]);

    foreach (['2026-09-02' => [1, 2, 0.5], '2026-09-03' => [1, 3, 0.3333]] as $day => [$tracked, $total, $rate]) {
        $this->actingAs($admin)
            ->getJson("/admin/analytics/summary?range=custom&from={$day}&to={$day}")
            ->assertSuccessful()
            ->assertJsonPath('acquisition.coverage.tracked', $tracked)
            ->assertJsonPath('acquisition.coverage.total', $total)
            ->assertJsonPath('acquisition.coverage.rate', $rate);
    }
});
