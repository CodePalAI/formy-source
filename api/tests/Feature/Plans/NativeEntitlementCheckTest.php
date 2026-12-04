<?php

use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\NativeEntitlementManifest;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

beforeEach(function () {
    DB::table('native_entitlement_policy_state')->where('id', 1)->update([
        'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
    ]);
});

it('passes quietly while the sealed state matches the deployed configuration', function () {
    Log::spy();

    $this->artisan('native-entitlements:check')
        ->expectsOutputToContain('matches the deployed configuration')
        ->assertExitCode(0);

    Log::shouldNotHaveReceived('critical');
});

it('reports a catalog flag added after the seal without re-sealing it', function () {
    // The 2026-09-24 incident: a new feature flag that names a plan feature
    // and a deployment flag changed the fingerprint on deploy.
    Log::spy();
    $sealed = DB::table('native_entitlement_policy_state')->where('id', 1)->value('config_fingerprint');
    config(['feature-flags.flags.fingerprint_probe' => [
        'label' => 'probe',
        'plan_feature' => 'protected_signing',
        'deployment_flag' => 'evidence.enabled',
    ]]);

    $this->artisan('native-entitlements:check')
        ->expectsOutputToContain('native-entitlements:advance')
        ->assertExitCode(1);

    Log::shouldHaveReceived('critical')->once()->withArgs(
        fn (string $message) => str_starts_with($message, 'NativeEntitlementConfigStale:')
            && ! str_contains($message, $sealed)
            && ! str_contains($message, app(NativeEntitlementManifest::class)->fingerprint())
    );
    expect(DB::table('native_entitlement_policy_state')->where('id', 1)->value('config_fingerprint'))->toBe($sealed);
});

it('reports a plan change and a deployment flag toggle the same way', function (Closure $change) {
    Log::spy();
    $change();

    $this->artisan('native-entitlements:check')->assertExitCode(1);

    Log::shouldHaveReceived('critical')->once();
})->with([
    'a plan price' => [fn () => config(['plans.tiers.lite.price.monthly' => 36])],
    'the evidence pilot switch' => [fn () => config(['evidence.enabled' => ! config('evidence.enabled')])],
]);

it('reports a missing state row instead of passing', function () {
    Log::spy();
    DB::table('native_entitlement_policy_state')->where('id', 1)->delete();

    $this->artisan('native-entitlements:check')->assertExitCode(1);

    Log::shouldHaveReceived('critical')->once();
});

it('is scheduled every fifteen minutes', function () {
    $events = collect(app(Schedule::class)->events())
        ->filter(fn ($event) => str_contains((string) $event->command, 'native-entitlements:check'));

    expect($events)->toHaveCount(1)
        ->and($events->first()->expression)->toBe('*/15 * * * *');
});

it('logs the lines the CloudWatch alarm counts', function () {
    // The filters match by position: the level, then the message word by word.
    $alarms = file_get_contents(base_path('../infra/terraform/alarms.tf'));
    $words = collect(explode(' ', EntitlementFailure::Unavailable->value))
        ->map(fn (string $word, int $i) => 'm'.($i + 1).' = \"'.$word.'\"')
        ->implode(', ');

    expect($alarms)->toContain('level = \"*.CRITICAL:\", event = \"NativeEntitlementConfigStale:\", ...]')
        ->toContain('level = \"*.ERROR:\", '.$words.', ...]');
});

it('classifies every top-level plans key as fingerprinted or exempt', function () {
    // A new key must be classified on purpose: one that only tunes a
    // notification belongs in EXEMPT_PLAN_KEYS, or shipping it stales the seal
    // (2026-10-12, storage_alert_thresholds). An unclassified key stays
    // fingerprinted at runtime; this is what makes someone decide.
    $keys = array_keys(require base_path('config/plans.php'));
    $classified = [...NativeEntitlementManifest::FINGERPRINTED_PLAN_KEYS, ...NativeEntitlementManifest::EXEMPT_PLAN_KEYS];

    expect(array_values(array_diff($keys, $classified)))->toBe([])
        ->and(array_values(array_diff($classified, $keys)))->toBe([])
        ->and(array_intersect(NativeEntitlementManifest::FINGERPRINTED_PLAN_KEYS, NativeEntitlementManifest::EXEMPT_PLAN_KEYS))->toBe([]);
});

it('keeps the seal current when only a notification threshold changes', function (string $key) {
    Log::spy();
    config(["plans.$key" => [100, 50]]);

    $this->artisan('native-entitlements:check')->assertExitCode(0);

    Log::shouldNotHaveReceived('critical');
})->with(NativeEntitlementManifest::EXEMPT_PLAN_KEYS);

it('stales the seal when any fingerprinted plans key changes', function (string $key) {
    config(["plans.$key" => ['changed' => true]]);

    $this->artisan('native-entitlements:check')->assertExitCode(1);
})->with(NativeEntitlementManifest::FINGERPRINTED_PLAN_KEYS);

it('stales the seal for a plans key nobody has classified yet', function () {
    config(['plans.unclassified_probe' => true]);

    $this->artisan('native-entitlements:check')->assertExitCode(1);
});

it('answers the deploy gate without raising the alarm', function () {
    Log::spy();

    $this->artisan('native-entitlements:check --deploy-gate')
        ->expectsOutputToContain('matches the sealed native entitlement state')
        ->assertExitCode(0);

    config(['plans.tiers.lite.price.monthly' => 36]);

    $this->artisan('native-entitlements:check --deploy-gate')
        ->expectsOutputToContain('Deploying it would stop paid upgrades')
        ->doesntExpectOutputToContain('NativeEntitlementConfigStale')
        ->doesntExpectOutputToContain(EntitlementFailure::Unavailable->value)
        ->assertExitCode(\App\Console\Commands\CheckNativeEntitlementEpoch::STALE);

    Log::shouldNotHaveReceived('critical');
    Log::shouldNotHaveReceived('error');
});

it('retries only the failed jobs a stale seal left behind', function () {
    $failed = fn (string $uuid, string $displayName, string $exception) => DB::table('failed_jobs')->insert([
        'uuid' => $uuid,
        'connection' => 'sync',
        'queue' => 'default',
        'payload' => json_encode(['uuid' => $uuid, 'displayName' => $displayName, 'job' => 'Illuminate\\Queue\\CallQueuedHandler@call', 'data' => []]),
        'exception' => $exception,
        'failed_at' => now(),
    ]);
    $failed('11111111-1111-4111-8111-111111111111', \App\Listeners\Billing\HandleSubscriptionCreated::class, 'App\\Service\\Plans\\EntitlementException: '.EntitlementFailure::Unavailable->value);
    $failed('22222222-2222-4222-8222-222222222222', 'App\\Jobs\\SomethingElse', 'App\\Service\\Plans\\EntitlementException: '.EntitlementFailure::Unavailable->value);
    $failed('33333333-3333-4333-8333-333333333333', \App\Listeners\Billing\HandleSubscriptionCreated::class, 'RuntimeException: Paddle timed out');
    $failed('44444444-4444-4444-8444-444444444444', 'App\\Jobs\\SomethingElse', 'RuntimeException: unrelated');

    $this->artisan('native-entitlements:retry-failed --dry-run')
        ->expectsOutputToContain('3 failed job(s) would be retried')
        ->assertExitCode(0);
    expect(DB::table('failed_jobs')->count())->toBe(4);

    $this->artisan('native-entitlements:retry-failed')->assertExitCode(0);

    expect(DB::table('failed_jobs')->pluck('uuid')->all())->toBe(['44444444-4444-4444-8444-444444444444']);

    $this->artisan('native-entitlements:retry-failed')
        ->expectsOutputToContain('No failed jobs to retry.')
        ->assertExitCode(0);
});
