<?php

namespace Tests\Feature\Costs;

use App\Models\Costs\ApiCostProvider;
use App\Service\AI\AiFailure;
use App\Service\Costs\AwsSigner;
use App\Service\Costs\CostMonitor;
use App\Service\Costs\Providers\AwsCostExplorer;
use App\Service\Costs\Providers\MetaWhatsappCosts;
use Aws\Credentials\Credentials;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

/*
 * Each /admin/costs adapter reads its vendor's answer (faked here, in the
 * shape the vendor documents) and turns failures into short codes. Run
 * through CostMonitor, so the parallel pool and the snapshot are covered too.
 */

/** Nothing configured: each test switches on the vendors it exercises. */
function costsOnly(array $config): void
{
    config([
        'services.openai.api_key' => null,
        'costs.openai.admin_api_key' => null,
        'costs.aws.enabled' => false,
        'mail.default' => 'log',
        'messaging.micropay.api_token' => null,
        'messaging.meta.access_token' => null,
        'services.ipinfo.token' => null,
        'services.unsplash.access_key' => null,
        'sentry.dsn' => null,
        'costs.sentry.auth_token' => null,
        'messaging.twilio.account_sid' => null,
        'messaging.twilio.auth_token' => null,
        'services.google.client_id' => null,
        'services.google.picker_api_key' => null,
        'services.re_captcha.secret_key' => null,
        'messaging.green_api.api_token' => null,
        'services.postmark.token' => null,
        'services.mailgun.secret' => null,
        'opnform.admin_emails' => ['owner@example.test'],
    ]);
    config($config);
}

function costsCheck(string $provider): array
{
    $statuses = app(CostMonitor::class)->refresh(force: true, only: [$provider]);
    $row = collect(app(CostMonitor::class)->overview()['providers'])->firstWhere('id', $provider);

    return [$statuses[$provider] ?? null, $row];
}

function fakeAwsCredentials(): void
{
    app()->instance(AwsSigner::class, new AwsSigner(fn () => new Credentials('test-access-key', 'test-secret-key')));
}

beforeEach(function () {
    Http::preventStrayRequests();
});

it('reads OpenAI spend from the organization Costs API and the hard spend limit, and estimates the balance from what was recorded', function () {
    CarbonImmutable::setTestNow('2026-11-21 12:00:00');
    costsOnly(['services.openai.api_key' => 'sk-test-app', 'costs.openai.admin_api_key' => 'sk-admin-test']);
    ApiCostProvider::for('openai')->forceFill(['manual_balance' => 100, 'manual_balance_at' => now()->subDays(3)])->save();

    $day = fn (string $date, float $usd) => [
        'object' => 'bucket',
        'start_time' => CarbonImmutable::parse($date, 'UTC')->getTimestamp(),
        'end_time' => CarbonImmutable::parse($date, 'UTC')->addDay()->getTimestamp(),
        'results' => [['object' => 'organization.costs.result', 'amount' => ['value' => $usd, 'currency' => 'usd']]],
    ];

    Http::fake([
        'api.openai.com/v1/organization/costs*' => Http::response(['object' => 'page', 'has_more' => false, 'next_page' => null, 'data' => [
            $day('2026-10-30', 50.0),
            $day('2026-11-01', 5.0),
            $day('2026-11-15', 7.0),
            $day('2026-11-18', 10.0),
            $day('2026-11-20', 4.0),
        ]]),
        'api.openai.com/v1/organization/spend_limit' => Http::response([
            'object' => 'organization.spend_limit', 'threshold_amount' => 3000, 'currency' => 'USD', 'interval' => 'month',
            'enforcement' => ['status' => 'inactive'],
        ]),
    ]);

    [$status, $row] = costsCheck('openai');

    // Month to date 26; the last seven days 21 (3/day); since the recorded
    // balance (the 18th) 14, so 86 is left.
    expect($row['spend']['mtd'])->toBe(26.0)
        ->and($row['spend']['per_day'])->toBe(3.0)
        ->and($row['spend']['source'])->toBe('provider')
        ->and($row['balance']['amount'])->toBe(86.0)
        ->and($row['balance']['estimated'])->toBeTrue()
        ->and($row['quota']['limit'])->toBe(30.0)
        ->and($row['quota']['percent'])->toBe(86.7)
        ->and($row['runway_days'])->toBe(28.7)
        ->and($status)->toBe('low')
        ->and($row['reasons'])->toBe(['quota_low']);

    Http::assertSent(fn (Request $request) => str_contains($request->url(), 'organization/costs')
        && $request->hasHeader('Authorization', 'Bearer sk-admin-test')
        && $request['bucket_width'] === '1d');
});

it('falls back to Formy\'s own AI usage log without an admin key, and needs a recorded balance', function () {
    CarbonImmutable::setTestNow('2026-11-21 12:00:00');
    costsOnly(['services.openai.api_key' => 'sk-test-app']);

    foreach ([['2026-11-20 10:00:00', 1_500_000], ['2026-11-02 10:00:00', 500_000], ['2026-10-25 10:00:00', 9_000_000]] as [$at, $micros]) {
        DB::table('ai_usage_events')->insert([
            'operation' => 'form_generation', 'model' => 'gpt-test', 'outcome' => 'ok',
            'cost_micros' => $micros, 'created_at' => $at,
        ] + aiUsageDefaults());
    }

    [$status, $row] = costsCheck('openai');

    expect($status)->toBe('setup')
        ->and($row['reasons'])->toBe(['balance_unknown'])
        ->and($row['spend']['mtd'])->toBe(2.0)
        ->and($row['spend']['source'])->toBe('internal')
        ->and($row['details']['admin_key'])->toBeFalse();
    Http::assertNothingSent();
});

it('is critical while the provider probe finds the OpenAI account refused', function () {
    costsOnly(['services.openai.api_key' => 'sk-test-app']);
    AiFailure::note(new \RuntimeException('credit'), AiFailure::UNAVAILABLE);

    [$status, $row] = costsCheck('openai');

    expect($status)->toBe('critical')
        ->and($row['reasons'])->toContain('exhausted')
        ->and($row['last_exhausted_at'])->not->toBeNull();
});

it('keeps a wrong OpenAI admin key from hiding the account', function () {
    costsOnly(['services.openai.api_key' => 'sk-test-app', 'costs.openai.admin_api_key' => 'sk-admin-revoked']);
    Http::fake(['api.openai.com/*' => Http::response(['error' => ['message' => 'Incorrect API key provided: sk-admin-revoked']], 401)]);

    [, $row] = costsCheck('openai');

    expect($row['details']['admin_key_error'])->toBe('unauthorized')
        ->and($row['spend']['source'])->toBe('internal')
        ->and(json_encode($row))->not->toContain('sk-admin');
});

it('reads AWS month-to-date cost by service and the month-end forecast, signed, and holds Cost Explorer to twelve hours', function () {
    CarbonImmutable::setTestNow('2026-11-11 00:00:00');
    costsOnly(['costs.aws.enabled' => true, 'costs.aws.cost_tag' => 'Project=formy, formy-evidence']);
    fakeAwsCredentials();

    Http::fake(function (Request $request) {
        $target = $request->header('X-Amz-Target')[0] ?? '';
        if (str_ends_with($target, 'GetCostAndUsage')) {
            return Http::response(['ResultsByTime' => [[
                'Estimated' => true,
                'Groups' => [
                    ['Keys' => ['Amazon Elastic Container Service'], 'Metrics' => ['UnblendedCost' => ['Amount' => '60.5', 'Unit' => 'USD']]],
                    ['Keys' => ['Amazon Relational Database Service'], 'Metrics' => ['UnblendedCost' => ['Amount' => '39.5', 'Unit' => 'USD']]],
                ],
            ]]]);
        }
        if (str_ends_with($target, 'GetCostForecast')) {
            return Http::response(['Total' => ['Amount' => '210.0', 'Unit' => 'USD']]);
        }

        return Http::response([], 500);
    });

    [$status, $row] = costsCheck('aws');

    expect($row['spend']['mtd'])->toBe(100.0)
        ->and($row['spend']['forecast'])->toBe(310.0)
        ->and($row['details']['breakdown'][0])->toBe(['label' => 'Amazon Elastic Container Service', 'amount' => 60.5])
        // Default budget $250: the forecast passes it.
        ->and($status)->toBe('low')
        ->and($row['reasons'])->toBe(['forecast_over_budget']);

    Http::assertSent(function (Request $request) {
        $body = json_decode($request->body(), true);

        return $request->url() === 'https://ce.us-east-1.amazonaws.com/'
            && str_starts_with($request->header('Authorization')[0] ?? '', 'AWS4-HMAC-SHA256 Credential=test-access-key/')
            && ($body['Filter']['Tags'] ?? null) === ['Key' => 'Project', 'Values' => ['formy', 'formy-evidence']]
            && ($body['TimePeriod']['Start'] ?? null) === '2026-11-01';
    });

    // A forced refresh an hour later does not ask Cost Explorer again, nor
    // does the hourly run six hours on.
    CarbonImmutable::setTestNow('2026-11-11 01:00:00');
    expect(app(CostMonitor::class)->refresh(force: true, only: ['aws']))->toBe([]);
    CarbonImmutable::setTestNow('2026-11-11 06:00:00');
    expect(app(CostMonitor::class)->refresh(only: ['aws']))->toBe([]);
    Http::assertSentCount(2);

    // The hourly run twelve hours on asks again, even starting a few seconds
    // earlier in the minute than the last one did.
    CarbonImmutable::setTestNow('2026-11-11 11:59:55');
    expect(app(CostMonitor::class)->refresh(only: ['aws']))->toHaveKey('aws');
    Http::assertSentCount(4);
});

it('reads one or several values for the AWS cost tag, and none means the whole account', function () {
    expect(AwsCostExplorer::filter('Project=formy'))->toBe(['Tags' => ['Key' => 'Project', 'Values' => ['formy']]])
        ->and(AwsCostExplorer::filter('Project=formy,formy-evidence,,formy'))->toBe(['Tags' => ['Key' => 'Project', 'Values' => ['formy', 'formy-evidence']]])
        ->and(AwsCostExplorer::filter(''))->toBeNull()
        ->and(AwsCostExplorer::filter('Project='))->toBeNull()
        ->and(AwsCostExplorer::filter('formy'))->toBeNull();
});

it('reports a missing IAM permission or a disabled Cost Explorer as setup, not an outage', function () {
    costsOnly(['costs.aws.enabled' => true]);
    fakeAwsCredentials();

    $answer = ['__type' => 'AccessDeniedException', 'Message' => 'User: arn:aws:sts::1:assumed-role/x is not authorized'];
    Http::fake(['ce.us-east-1.amazonaws.com/*' => function () use (&$answer) {
        return Http::response($answer, 400);
    }]);
    [$status, $row] = costsCheck('aws');
    expect($status)->toBe('setup')->and($row['error_code'])->toBe('iam_permission_missing')
        ->and(json_encode($row))->not->toContain('arn:aws');

    DB::table('api_cost_snapshots')->delete();
    $answer = ['__type' => 'com.amazonaws.ce#DataUnavailableException'];
    [$status, $row] = costsCheck('aws');
    expect($status)->toBe('setup')->and($row['error_code'])->toBe('cost_explorer_not_enabled');
});

it('reads the SES sending quota and the account\'s standing', function () {
    costsOnly(['mail.default' => 'ses', 'services.ses.region' => 'us-east-1']);
    fakeAwsCredentials();

    $answer = [
        'SendQuota' => ['Max24HourSend' => 50000.0, 'MaxSendRate' => 14.0, 'SentLast24Hours' => 41000.0],
        'SendingEnabled' => true,
        'ProductionAccessEnabled' => true,
        'EnforcementStatus' => 'HEALTHY',
    ];
    Http::fake(['email.us-east-1.amazonaws.com/v2/email/account' => function () use (&$answer) {
        return Http::response($answer);
    }]);

    [$status, $row] = costsCheck('aws_ses');

    expect($status)->toBe('low')
        ->and($row['quota']['percent'])->toBe(82.0)
        ->and($row['quota']['period'])->toBe('24h');

    DB::table('api_cost_snapshots')->delete();
    $answer = [
        'SendQuota' => ['Max24HourSend' => 50000.0, 'SentLast24Hours' => 10.0],
        'SendingEnabled' => false,
        'EnforcementStatus' => 'SHUTDOWN',
    ];
    [$status, $row] = costsCheck('aws_ses');
    expect($status)->toBe('critical')->and($row['reasons'])->toBe(['sending_disabled', 'account_shutdown']);
});

it('reads the Micropay SMS balance and its burn from the history', function () {
    CarbonImmutable::setTestNow('2026-11-21 12:00:00');
    costsOnly(['messaging.micropay.api_token' => 'micropay-test-token']);

    Http::fake(['www.micropay.co.il/extApi/scheduleSms.php' => Http::sequence()
        ->push(['status' => 1, 'action' => 'credit', 'message' => 'OK', 'data' => ['credit' => 1000, 'remoteIP' => '203.0.113.10']])
        ->push(['status' => 1, 'action' => 'credit', 'message' => 'OK', 'data' => ['credit' => 400, 'remoteIP' => '203.0.113.10']])]);

    [$status] = costsCheck('micropay');
    expect($status)->toBe('ok');

    CarbonImmutable::setTestNow('2026-11-23 12:00:00');
    [$status, $row] = costsCheck('micropay');

    // 600 SMS in two days: 300 a day, so 400 lasts 1.3 days.
    expect($row['balance'])->toBe(['amount' => 400.0, 'unit' => 'sms', 'estimated' => false])
        ->and($row['burn_per_day'])->toBe(300.0)
        ->and($row['runway_days'])->toBe(1.3)
        ->and($status)->toBe('critical');

    Http::assertSent(fn (Request $request) => $request['act'] === 'credit' && $request['token'] === 'micropay-test-token');
});

it('reports a Micropay parameter error as an unauthorized token, without its text', function () {
    costsOnly(['messaging.micropay.api_token' => 'micropay-bad-token']);
    Http::fake(['www.micropay.co.il/*' => Http::response(['status' => 0, 'message' => 'ERROR', 'data' => ['description' => 'token parameter, invalid or missing']])]);

    [$status, $row] = costsCheck('micropay');

    expect($status)->toBe('error')
        ->and($row['error_code'])->toBe('unauthorized')
        ->and(json_encode($row))->not->toContain('token parameter');
});

it('reads Meta\'s messaging limit, health and month-to-date WhatsApp cost', function () {
    CarbonImmutable::setTestNow('2026-11-21 12:00:00');
    costsOnly([
        'messaging.meta.access_token' => 'meta-test-token',
        'messaging.meta.waba_id' => '102290129340398',
        'messaging.meta.phone_number_id' => '106540352242922',
    ]);

    foreach (range(1, 230) as $i) {
        DB::table('messaging_deliveries')->insert([
            'uuid' => (string) Str::uuid(), 'provider' => 'meta_cloud', 'channel' => 'whatsapp', 'purpose' => 'welcome',
            'recipient_masked' => '***'.$i, 'recipient_hash' => hash('sha256', 'r'.$i), 'status' => 'sent',
            'created_at' => now()->subHours(2), 'updated_at' => now()->subHours(2),
        ]);
    }

    Http::fake([
        'graph.facebook.com/v26.0/106540352242922*' => Http::response([
            'whatsapp_business_manager_messaging_limit' => 'TIER_250',
            'quality_rating' => 'GREEN',
            'health_status' => ['can_send_message' => 'AVAILABLE'],
            'id' => '106540352242922',
        ]),
        'graph.facebook.com/v26.0/102290129340398*' => Http::response([
            'currency' => 'USD',
            'pricing_analytics' => ['data' => [['data_points' => [
                ['start' => CarbonImmutable::parse('2026-11-05', 'UTC')->getTimestamp(), 'end' => 0, 'volume' => 10, 'cost' => 1.2],
                ['start' => CarbonImmutable::parse('2026-11-20', 'UTC')->getTimestamp(), 'end' => 0, 'volume' => 40, 'cost' => 2.8],
            ]]]],
            'id' => '102290129340398',
        ]),
    ]);

    [$status, $row] = costsCheck('meta_whatsapp');

    expect($row['quota']['limit'])->toBe(250.0)
        ->and($row['quota']['used'])->toBe(230.0)
        ->and($row['quota']['percent'])->toBe(92.0)
        ->and($row['spend']['mtd'])->toBe(4.0)
        ->and($row['spend']['per_day'])->toBe(0.4)
        ->and($status)->toBe('low');

    Http::assertSent(fn (Request $request) => str_contains(urldecode($request->url()), 'pricing_analytics.start(')
        && str_contains(urldecode($request->url()), '.granularity(DAILY)'));

    expect(MetaWhatsappCosts::tierLimit('TIER_2K'))->toBe(2000.0)
        ->and(MetaWhatsappCosts::tierLimit('TIER_100K'))->toBe(100000.0)
        ->and(MetaWhatsappCosts::tierLimit('TIER_UNLIMITED'))->toBeNull();
});

it('flags a Meta payment-method refusal and a blocked number as critical, and an expired token as an error', function () {
    costsOnly([
        'messaging.meta.access_token' => 'meta-test-token',
        'messaging.meta.waba_id' => '102290129340398',
        'messaging.meta.phone_number_id' => '106540352242922',
    ]);
    DB::table('messaging_deliveries')->insert([
        'uuid' => (string) Str::uuid(), 'provider' => 'meta_cloud', 'channel' => 'whatsapp', 'purpose' => 'welcome',
        'recipient_masked' => '***1', 'recipient_hash' => hash('sha256', 'r'), 'status' => 'failed', 'error_code' => '131042',
        'created_at' => now()->subHour(), 'updated_at' => now()->subHour(),
    ]);
    $revoked = false;
    Http::fake(function (Request $request) use (&$revoked) {
        if ($revoked) {
            return Http::response(['error' => ['message' => 'Error validating access token', 'type' => 'OAuthException', 'code' => 190]], 401);
        }

        return str_contains($request->url(), '106540352242922')
            ? Http::response(['whatsapp_business_manager_messaging_limit' => 'TIER_2K', 'health_status' => ['can_send_message' => 'BLOCKED']])
            : Http::response(['currency' => 'USD', 'pricing_analytics' => ['data' => []]]);
    });

    [$status, $row] = costsCheck('meta_whatsapp');
    expect($status)->toBe('critical')
        ->and($row['reasons'])->toContain('payment_issue')
        ->and($row['reasons'])->toContain('sending_blocked');

    DB::table('api_cost_snapshots')->delete();
    $revoked = true;
    [$status, $row] = costsCheck('meta_whatsapp');
    expect($status)->toBe('error')->and($row['error_code'])->toBe('unauthorized');
});

it('needs the WhatsApp account ids before Meta can be checked', function () {
    costsOnly(['messaging.meta.access_token' => 'meta-test-token', 'messaging.meta.waba_id' => '', 'messaging.meta.phone_number_id' => '']);

    [$status, $row] = costsCheck('meta_whatsapp');

    expect($status)->toBeNull()
        ->and($row['status'])->toBe('setup')
        ->and($row['error_code'])->toBe('missing_waba_id');
    Http::assertNothingSent();
});

it('reads the IPinfo request quota', function () {
    costsOnly(['services.ipinfo.token' => 'ipinfo-test-token']);
    Http::fake(['ipinfo.io/me' => Http::response(['token' => 'ipinfo-test-token', 'requests' => ['day' => 300, 'month' => 48000, 'limit' => 50000, 'remaining' => 2000]])]);

    [$status, $row] = costsCheck('ipinfo');

    expect($status)->toBe('critical')
        ->and($row['quota']['percent'])->toBe(96.0)
        ->and(json_encode($row))->not->toContain('ipinfo-test-token');
    Http::assertSent(fn (Request $request) => $request->hasHeader('Authorization', 'Bearer ipinfo-test-token'));
});

it('reads Unsplash\'s hourly allowance from its rate-limit headers, including an exhausted hour', function () {
    costsOnly(['services.unsplash.access_key' => 'unsplash-test-key']);
    $exhausted = false;
    Http::fake(['api.unsplash.com/*' => function () use (&$exhausted) {
        return $exhausted
            ? Http::response('Rate Limit Exceeded', 403, ['X-Ratelimit-Limit' => '50', 'X-Ratelimit-Remaining' => '0'])
            : Http::response([], 200, ['X-Ratelimit-Limit' => '1000', 'X-Ratelimit-Remaining' => '640']);
    }]);

    [$status, $row] = costsCheck('unsplash');
    expect($status)->toBe('ok')->and($row['quota']['used'])->toBe(360.0);

    DB::table('api_cost_snapshots')->delete();
    $exhausted = true;
    [$status, $row] = costsCheck('unsplash');
    expect($status)->toBe('critical')->and($row['details']['plan'])->toBe('demo');
});

it('reads Sentry usage and treats a quota drop as critical', function () {
    costsOnly(['sentry.dsn' => 'https://public@o1.ingest.sentry.io/1', 'costs.sentry.auth_token' => 'sentry-test-token']);
    Http::fake(function (Request $request) {
        if (str_contains($request->url(), 'outcome=rate_limited')) {
            return Http::response(['groups' => [['by' => ['outcome' => 'rate_limited', 'reason' => 'usage_exceeded'], 'totals' => ['sum(quantity)' => 12]]]]);
        }

        return Http::response(['groups' => [
            ['by' => ['outcome' => 'accepted'], 'totals' => ['sum(quantity)' => 4800]],
            ['by' => ['outcome' => 'filtered'], 'totals' => ['sum(quantity)' => 30]],
        ]]);
    });

    [$status, $row] = costsCheck('sentry');

    expect($status)->toBe('critical')
        ->and($row['quota']['used'])->toBe(4800.0)
        ->and($row['reasons'])->toBe(['quota_exceeded'])
        ->and($row['links']['billing'])->toContain('/organizations/codepal-lv/');
});

it('needs a Sentry token before Sentry can be checked', function () {
    costsOnly(['sentry.dsn' => 'https://public@o1.ingest.sentry.io/1']);

    $row = collect(app(CostMonitor::class)->overview()['providers'])->firstWhere('id', 'sentry');

    expect($row['status'])->toBe('setup')->and($row['error_code'])->toBe('missing_token');
});

it('reads the Twilio balance', function () {
    costsOnly(['messaging.twilio.account_sid' => 'AC'.str_repeat('0', 32), 'messaging.twilio.auth_token' => 'twilio-test-token']);
    Http::fake(['api.twilio.com/*' => Http::response(['account_sid' => 'AC'.str_repeat('0', 32), 'balance' => '3.50', 'currency' => 'USD'])]);

    [$status, $row] = costsCheck('twilio');

    expect($status)->toBe('critical')
        ->and($row['balance'])->toBe(['amount' => 3.5, 'unit' => 'USD', 'estimated' => false]);
});

it('isolates a vendor that times out or throws from every other one', function () {
    costsOnly(['services.ipinfo.token' => 'ipinfo-test-token', 'messaging.micropay.api_token' => 'micropay-test-token']);
    Http::fake([
        'ipinfo.io/*' => fn () => throw new \Illuminate\Http\Client\ConnectionException('cURL error 28: timed out'),
        'www.micropay.co.il/*' => Http::response(['status' => 1, 'message' => 'OK', 'data' => ['credit' => 5000]]),
    ]);

    $statuses = app(CostMonitor::class)->refresh(force: true);

    expect($statuses['micropay'])->toBe('ok')
        ->and($statuses['ipinfo'])->toBe('error')
        ->and(DB::table('api_cost_snapshots')->where('provider', 'ipinfo')->value('error_code'))->toBe('connection_failed');
});

it('leaves a vendor this deployment does not use unchecked and marked not in use', function () {
    costsOnly([]);
    Http::fake();

    expect(app(CostMonitor::class)->refresh(force: true))->toBe([]);

    $row = collect(app(CostMonitor::class)->overview()['providers'])->firstWhere('id', 'twilio');
    expect($row['status'])->toBe('inactive')->and($row['in_use'])->toBeFalse();
    Http::assertNothingSent();
});

it('never stores a key or a provider\'s error text in a snapshot', function () {
    costsOnly(['services.ipinfo.token' => 'ipinfo-secret-value']);
    Http::fake(['ipinfo.io/*' => Http::response(['error' => ['title' => 'Unknown token', 'message' => 'ipinfo-secret-value is wrong']], 403)]);

    app(CostMonitor::class)->refresh(force: true);

    $stored = json_encode(DB::table('api_cost_snapshots')->get());
    expect($stored)->not->toContain('ipinfo-secret-value')
        ->and($stored)->not->toContain('Unknown token')
        ->and($stored)->toContain('forbidden');
});

function aiUsageDefaults(): array
{
    $columns = \Illuminate\Support\Facades\Schema::getColumnListing('ai_usage_events');
    $defaults = [];
    foreach (['step' => null, 'attempt' => 1, 'prompt_tokens' => 0, 'cached_tokens' => 0, 'completion_tokens' => 0, 'reasoning_tokens' => 0, 'duration_ms' => 1, 'is_guest' => false] as $column => $value) {
        if (in_array($column, $columns, true)) {
            $defaults[$column] = $value;
        }
    }

    return $defaults;
}
