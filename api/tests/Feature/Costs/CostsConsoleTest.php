<?php

namespace Tests\Feature\Costs;

use App\Models\AdminAlert;
use App\Models\AdminAuditLog;
use App\Models\Costs\ApiCostProvider;
use App\Models\User;
use App\Service\Costs\CostMonitor;
use Carbon\CarbonImmutable;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

/*
 * /admin/costs: the page's endpoints, admin-only, and the owner alerts the
 * hourly check raises through the admin alerts queue, once per change.
 */

function costsAdmin(): User
{
    Config::set('opnform.admin_emails', ['costs-admin@example.test']);

    return User::factory()->create(['email' => 'costs-admin@example.test', 'name' => 'Costs Admin']);
}

/** Only Micropay, with a balance the test controls. */
function costsMicropay(): void
{
    config([
        'services.openai.api_key' => null,
        'costs.aws.enabled' => false,
        'mail.default' => 'log',
        'messaging.meta.access_token' => null,
        'services.ipinfo.token' => null,
        'services.unsplash.access_key' => null,
        'sentry.dsn' => null,
        'messaging.twilio.account_sid' => null,
        'services.google.client_id' => null,
        'services.google.picker_api_key' => null,
        'services.re_captcha.secret_key' => null,
        'messaging.green_api.api_token' => null,
        'services.postmark.token' => null,
        'services.mailgun.secret' => null,
        'messaging.micropay.api_token' => 'micropay-test-token',
    ]);
}

function micropayAnswers(int|array &$credit): void
{
    Http::fake(['www.micropay.co.il/*' => function () use (&$credit) {
        $value = $credit;

        return is_numeric($value)
            ? Http::response(['status' => 1, 'action' => 'credit', 'message' => 'OK', 'data' => ['credit' => $value]])
            : Http::response('', (int) $value['status']);
    }]);
}

beforeEach(function () {
    Http::preventStrayRequests();
});

it('is admin-only', function () {
    $stranger = User::factory()->create();

    $this->getJson('/admin/costs')->assertStatus(401);
    $this->actingAs($stranger)->getJson('/admin/costs')->assertStatus(403);
    $this->actingAs($stranger)->getJson('/admin/costs/summary')->assertStatus(403);
    $this->actingAs($stranger)->postJson('/admin/costs/refresh')->assertStatus(403);
    $this->actingAs($stranger)->putJson('/admin/costs/providers/aws/settings', ['thresholds' => ['monthly_budget' => 1]])->assertStatus(403);
    $this->actingAs($stranger)->postJson('/admin/costs/providers/openai/balance', ['mode' => 'balance', 'amount' => 1])->assertStatus(403);

    expect(ApiCostProvider::count())->toBe(0);
});

it('serves the page from stored checks, re-checking only what is stale, and never a key', function () {
    costsMicropay();
    $credit = 5000;
    micropayAnswers($credit);
    $admin = costsAdmin();

    $first = $this->actingAs($admin)->getJson('/admin/costs')->assertSuccessful();
    $row = collect($first->json('data.providers'))->firstWhere('id', 'micropay');

    expect($row['status'])->toBe('ok')
        ->and($row['balance']['amount'])->toEqual(5000)
        ->and($row['links']['top_up'])->toStartWith('https://')
        ->and($first->json('data.kpis.monitored'))->toBe(1)
        ->and($first->getContent())->not->toContain('micropay-test-token');

    // Fresh: a second load asks nobody.
    $this->actingAs($admin)->getJson('/admin/costs')->assertSuccessful();
    Http::assertSentCount(1);

    // Stale: the next load re-checks.
    $this->travel(16)->minutes();
    $this->actingAs($admin)->getJson('/admin/costs')->assertSuccessful();
    Http::assertSentCount(2);
});

it('refreshes on demand at most once a minute, and audits it', function () {
    costsMicropay();
    $credit = 5000;
    micropayAnswers($credit);
    $admin = costsAdmin();

    $this->actingAs($admin)->postJson('/admin/costs/refresh')
        ->assertSuccessful()
        ->assertJsonPath('data.checked', ['micropay']);

    $this->actingAs($admin)->postJson('/admin/costs/refresh')
        ->assertStatus(429)
        ->assertJsonPath('code', 'refresh_cooldown')
        ->assertHeader('Retry-After');

    expect(AdminAuditLog::query()->where('action', 'admin.costs_refreshed')->count())->toBe(1);
});

it('saves thresholds per vendor, refuses ones it does not have or that contradict, and resets on null', function () {
    costsMicropay();
    $admin = costsAdmin();

    $this->actingAs($admin)->putJson('/admin/costs/providers/micropay/settings', ['thresholds' => ['low_balance' => 2000, 'critical_balance' => 500]])
        ->assertSuccessful();
    expect(ApiCostProvider::for('micropay')->settings)->toEqual(['low_balance' => 2000, 'critical_balance' => 500]);

    $this->actingAs($admin)->putJson('/admin/costs/providers/micropay/settings', ['thresholds' => ['monthly_budget' => 10]])
        ->assertStatus(422);
    $this->actingAs($admin)->putJson('/admin/costs/providers/micropay/settings', ['thresholds' => ['critical_balance' => 5000]])
        ->assertStatus(422)
        ->assertJsonValidationErrors('thresholds.critical_balance');
    $this->actingAs($admin)->putJson('/admin/costs/providers/nope/settings', ['thresholds' => ['low_balance' => 1]])
        ->assertNotFound();

    $this->actingAs($admin)->putJson('/admin/costs/providers/micropay/settings', ['thresholds' => ['low_balance' => null, 'critical_balance' => null]])
        ->assertSuccessful();
    expect(ApiCostProvider::for('micropay')->settings)->toBeNull();

    expect(AdminAuditLog::query()->where('action', 'admin.costs_thresholds_updated')->count())->toBe(2);
});

it('records an OpenAI balance and a top-up on top of what is left', function () {
    CarbonImmutable::setTestNow('2026-11-21 12:00:00');
    costsMicropay();
    config(['services.openai.api_key' => 'sk-test-app', 'costs.openai.admin_api_key' => null]);
    $credit = 5000;
    micropayAnswers($credit);
    $admin = costsAdmin();

    $this->actingAs($admin)->postJson('/admin/costs/providers/openai/balance', ['mode' => 'balance', 'amount' => 40])
        ->assertSuccessful();

    DB::table('ai_usage_events')->insert([
        'operation' => 'form_generation', 'model' => 'gpt-test', 'outcome' => 'ok', 'attempt' => 1,
        'duration_ms' => 1, 'cost_micros' => 15_000_000, 'created_at' => now()->addMinute(),
    ]);
    CarbonImmutable::setTestNow('2026-11-21 13:00:00');

    $this->actingAs($admin)->postJson('/admin/costs/providers/openai/balance', ['mode' => 'top_up', 'amount' => 100])
        ->assertSuccessful();

    // 40 recorded, 15 spent since, 100 added.
    $state = ApiCostProvider::for('openai');
    expect($state->manual_balance)->toBe(125.0)
        ->and($state->manual_balance_by)->toBe($admin->id);

    $row = collect($this->actingAs($admin)->getJson('/admin/costs')->json('data.providers'))->firstWhere('id', 'openai');
    expect($row['balance']['amount'])->toEqual(125)
        ->and($row['balance']['estimated'])->toBeTrue()
        ->and($row['manual']['supported'])->toBeTrue();

    // A vendor whose balance has an API takes no manual entry.
    $this->actingAs($admin)->postJson('/admin/costs/providers/micropay/balance', ['mode' => 'balance', 'amount' => 1])->assertNotFound();
    expect(AdminAuditLog::query()->where('action', 'admin.costs_topped_up')->count())->toBe(1);
});

it('alerts the owner once per change: entering, worsening, a daily reminder, and recovery', function () {
    CarbonImmutable::setTestNow('2026-11-21 08:00:00');
    costsMicropay();
    config(['opnform.admin_emails' => ['owner@example.test']]);
    $credit = 450;
    micropayAnswers($credit);
    $monitor = app(CostMonitor::class);
    $alerts = fn () => AdminAlert::query()->where('type', AdminAlert::TYPE_COSTS_PROVIDER)->orderBy('id')->get();

    // Under the 500 SMS floor: low, and one alert.
    expect($monitor->refresh(force: true))->toBe(['micropay' => 'low']);
    expect($alerts())->toHaveCount(1)
        ->and($alerts()[0]->severity)->toBe(AdminAlert::SEVERITY_WARNING)
        ->and($alerts()[0]->title)->toContain('Micropay SMS: running low')
        ->and($alerts()[0]->meta['top_up_url'])->toStartWith('https://')
        ->and($alerts()[0]->meta['costs_url'])->toEndWith('/admin/costs')
        ->and($alerts()[0]->target_type)->toBe('ApiCostProvider');

    // Still low an hour later: nothing new.
    CarbonImmutable::setTestNow('2026-11-21 09:00:00');
    $monitor->refresh(force: true);
    expect($alerts())->toHaveCount(1);

    // Worse: critical, a second alert.
    $credit = 50;
    CarbonImmutable::setTestNow('2026-11-21 10:00:00');
    expect($monitor->refresh(force: true))->toBe(['micropay' => 'critical']);
    expect($alerts())->toHaveCount(2)
        ->and($alerts()[1]->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and($alerts()[1]->title)->toContain('top up now');

    // Still critical: quiet for a day, then a reminder.
    CarbonImmutable::setTestNow('2026-11-21 20:00:00');
    $monitor->refresh(force: true);
    expect($alerts())->toHaveCount(2);
    CarbonImmutable::setTestNow('2026-11-22 10:30:00');
    $monitor->refresh(force: true);
    expect($alerts())->toHaveCount(3)
        ->and($alerts()[2]->title)->toContain('still needs a top-up');

    // Topped up: one recovery note, then silence.
    $credit = 20000;
    CarbonImmutable::setTestNow('2026-11-22 11:30:00');
    expect($monitor->refresh(force: true))->toBe(['micropay' => 'ok']);
    expect($alerts())->toHaveCount(4)
        ->and($alerts()[3]->severity)->toBe(AdminAlert::SEVERITY_INFO)
        ->and($alerts()[3]->title)->toContain('back to normal');
    CarbonImmutable::setTestNow('2026-11-22 12:30:00');
    $monitor->refresh(force: true);
    expect($alerts())->toHaveCount(4)
        ->and(ApiCostProvider::for('micropay')->alert_status)->toBeNull();
});

it('alerts on a failing check only after it fails twice in a row', function () {
    costsMicropay();
    $credit = ['status' => 401];
    micropayAnswers($credit);
    $monitor = app(CostMonitor::class);

    expect($monitor->refresh(force: true))->toBe(['micropay' => 'error']);
    expect(AdminAlert::query()->where('type', AdminAlert::TYPE_COSTS_PROVIDER)->count())->toBe(0);

    $this->travel(2)->minutes();
    $monitor->refresh(force: true);
    $alert = AdminAlert::query()->where('type', AdminAlert::TYPE_COSTS_PROVIDER)->sole();
    expect($alert->title)->toContain('the cost check is failing')
        ->and($alert->reason)->toContain('unauthorized')
        ->and($alert->reason)->not->toContain('micropay-test-token');
});

it('counts the vendors needing attention for the tab badge', function () {
    costsMicropay();
    $credit = 10;
    micropayAnswers($credit);
    $admin = costsAdmin();
    app(CostMonitor::class)->refresh(force: true);

    $this->actingAs($admin)->getJson('/admin/costs/summary')
        ->assertSuccessful()
        ->assertJsonPath('data.attention', 1)
        ->assertJsonPath('data.critical', 1)
        ->assertJsonPath('data.providers.0.id', 'micropay');
});

it('runs hourly from the scheduler and from the command line', function () {
    costsMicropay();
    $credit = 5000;
    micropayAnswers($credit);

    $event = collect(app(Schedule::class)->events())->first(fn ($event) => str_ends_with((string) $event->command, 'formy:api-costs-check'));
    expect($event)->not->toBeNull()
        ->and($event->expression)->toBe('17 * * * *');

    $this->artisan('formy:api-costs-check')->expectsOutputToContain('micropay')->assertSuccessful();
    $this->artisan('formy:api-costs-check')->expectsOutputToContain('Nothing was due.')->assertSuccessful();
});

it('mails the alert with a one-click top-up and without an account line', function () {
    $alert = AdminAlert::create([
        'type' => AdminAlert::TYPE_COSTS_PROVIDER,
        'severity' => AdminAlert::SEVERITY_CRITICAL,
        'title' => 'Micropay SMS: top up now (balance 50 SMS)',
        'reason' => 'Balance 50 SMS.',
        'meta' => [
            'provider' => 'micropay',
            'top_up_url' => 'https://site.micropay.co.il/pricing.php',
            'action_url' => 'https://site.micropay.co.il/pricing.php',
            'action_label' => 'Top up Micropay SMS',
        ],
    ]);

    $html = (new \App\Mail\AdminAlertMail($alert))->render();

    expect($html)->toContain('Top up Micropay SMS')
        ->and($html)->toContain('https://site.micropay.co.il/pricing.php')
        ->and($html)->not->toContain('Account:');
});
