<?php

use App\Jobs\Marketing\SendMetaConversion;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Marketing\MetaConversions;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Queue;

beforeEach(function () {
    config([
        'app.front_url' => 'https://formy.co.il',
        'services.meta_conversions.pixel_id' => '2480682755698088',
        'services.meta_conversions.access_token' => 'test-access-token',
        'services.meta_conversions.api_version' => 'v23.0',
        'services.meta_conversions.test_event_code' => null,
    ]);
    Queue::fake();
});

it('queues a privacy-safe registration conversion with stable matching data', function () {
    $user = User::factory()->make([
        'name' => 'Dana Cohen',
        'email' => 'Dana@Example.com',
        'first_landing_page' => '/features/digital-signature',
        'meta' => [
            'registration_ip' => '203.0.113.10',
            'registration_user_agent' => 'Formy Test Browser',
            'signup_provider' => 'google',
            'marketing_consent' => true,
        ],
        'acquisition_data' => [
            'fbclid' => 'meta-click-123',
            'captured_at' => '2026-07-20T10:00:00Z',
        ],
    ]);
    $user->id = 42;
    $user->created_at = '2026-07-20T10:01:00Z';

    app(MetaConversions::class)->recordRegistration($user);

    Queue::assertPushed(SendMetaConversion::class, function ($job) {
        $event = $job->event;
        $serialized = json_encode($event);

        return $event['event_name'] === 'CompleteRegistration'
            && $event['event_id'] === 'registration:42'
            && $event['event_source_url'] === 'https://formy.co.il/features/digital-signature'
            && data_get($event, 'user_data.em.0') === hash('sha256', 'dana@example.com')
            && data_get($event, 'user_data.external_id.0') === hash('sha256', 'formy-user-42')
            && data_get($event, 'user_data.client_ip_address') === '203.0.113.10'
            && str_starts_with((string) data_get($event, 'user_data.fbc'), 'fb.1.')
            && data_get($event, 'custom_data.registration_method') === 'google'
            && !str_contains($serialized, 'Dana@Example.com');
    });
});

it('normalizes an Israeli phone and Meta browser cookie for a sales lead', function () {
    $request = Request::create(
        'https://formy.co.il/api/sales/contact',
        'POST',
        [],
        ['_fbp' => 'fb.0.1753005600000.123456789'],
        [],
        [
            'REMOTE_ADDR' => '203.0.113.20',
            'HTTP_USER_AGENT' => 'Lead Browser',
            'HTTP_REFERER' => 'https://formy.co.il/#contact',
            'HTTP_X_FORMY_MARKETING_CONSENT' => 'granted',
        ],
    );

    app(MetaConversions::class)->recordLead([
        'name' => 'דנה כהן',
        'email' => 'dana@example.com',
        'phone' => '050-1234567',
    ], $request, [], 'lead:test-uuid');

    Queue::assertPushed(SendMetaConversion::class, function ($job) {
        return $job->event['event_name'] === 'Lead'
            && $job->event['event_id'] === 'lead:test-uuid'
            && data_get($job->event, 'user_data.ph.0') === hash('sha256', '972501234567')
            && data_get($job->event, 'user_data.fbp') === 'fb.0.1753005600000.123456789'
            && data_get($job->event, 'custom_data.status') === 'submitted_inquiry';
    });
});

it('bounds sales event sources to the current same-origin commercial page', function (?string $referer, string $expectedPath) {
    $request = Request::create('/sales/contact', 'POST', [], [], [], array_filter([
        'HTTP_REFERER' => $referer,
        'HTTP_X_FORMY_MARKETING_CONSENT' => 'granted',
    ]));

    app(MetaConversions::class)->recordLead([
        'email' => 'prospect@example.test',
    ], $request, ['landing_page' => '/pricing'], 'lead:source-test');

    Queue::assertPushed(SendMetaConversion::class, function ($job) use ($expectedPath) {
        return $job->event['event_source_url'] === 'https://formy.co.il' . $expectedPath;
    });
})->with([
    'homepage' => ['https://formy.co.il/?email=private@example.test#secret', '/'],
    'pricing' => ['https://formy.co.il/pricing?token=private#secret', '/pricing'],
    'userinfo stripped' => ['https://private:secret@formy.co.il/pricing', '/pricing'],
    'same explicit port' => ['https://formy.co.il:443/pricing', '/pricing'],
    'private form path' => ['https://formy.co.il/forms/private-customer-document', '/#contact'],
    'credential path' => ['https://formy.co.il/password/reset/private-token', '/#contact'],
    'external origin' => ['https://external.example.test/pricing', '/#contact'],
    'lookalike host' => ['https://formy.co.il.external.example.test/pricing', '/#contact'],
    'wrong scheme' => ['http://formy.co.il/pricing', '/#contact'],
    'wrong port' => ['https://formy.co.il:444/pricing', '/#contact'],
    'relative referer' => ['/pricing', '/#contact'],
    'protocol relative' => ['//formy.co.il/pricing', '/#contact'],
    'missing is not first touch' => [null, '/#contact'],
    'invalid port' => ['https://formy.co.il:99999/pricing', '/#contact'],
]);

it('keeps sales matching separate from account identity and inquiry content', function () {
    $request = Request::create('/sales/contact', 'POST', [], [], [], [
        'HTTP_X_FORMY_MARKETING_CONSENT' => 'granted',
    ]);
    $request->setUserResolver(fn () => User::factory()->make([
        'id' => 321,
        'email' => 'different-user@example.test',
    ]));

    app(MetaConversions::class)->recordLead([
        'name' => 'Synthetic Prospect',
        'email' => 'prospect@example.test',
        'phone' => '0501234567',
        'message' => 'Private inquiry contents',
        'company' => 'Private company',
        'attachments' => ['private-customer.pdf'],
    ], $request, [
        'landing_page' => '/forms/private-customer',
        'email' => 'injected-identity@example.test',
        'external_id' => 'formy-user-321',
    ], 'lead:privacy-test');

    Queue::assertPushed(SendMetaConversion::class, function ($job) {
        expect($job->event['custom_data'])->toBe([
            'content_name' => 'Unlimited sales inquiry',
            'content_category' => 'sales',
            'status' => 'submitted_inquiry',
        ]);
        expect($job->event['user_data']['em'])->toBe([hash('sha256', 'prospect@example.test')]);
        expect($job->event['user_data'])->not->toHaveKey('external_id');
        expect(json_encode($job->event, JSON_THROW_ON_ERROR))
            ->not->toContain('Private', 'private-customer', 'prospect@example.test', '0501234567', 'Synthetic Prospect')
            ->not->toContain(hash('sha256', 'different-user@example.test'), hash('sha256', 'injected-identity@example.test'));
        return true;
    });
});

it('queues activation only for the creators first form', function () {
    config(['services.meta_conversions.access_token' => null]);
    $user = User::factory()->create();
    $workspace = Workspace::factory()->create();
    // Created without the listener, so the claim is made by the calls below.
    \Illuminate\Support\Facades\Event::fake([\App\Events\Models\FormCreated::class]);
    $first = Form::factory()->forWorkspace($workspace)->createdBy($user)->create(['properties' => []]);
    $second = Form::factory()->forWorkspace($workspace)->createdBy($user)->create(['properties' => []]);

    config(['services.meta_conversions.access_token' => 'test-access-token']);
    Queue::fake();
    $this->actingAs($user, 'api');
    $service = app(MetaConversions::class);
    $request = Request::create('/', 'POST', [], [], [], [
        'HTTP_X_FORMY_MARKETING_CONSENT' => 'granted',
    ]);
    expect($service->recordFirstForm($first, $request))->toBe('activation:' . $user->id);
    expect($service->recordFirstForm($second, $request))->toBeNull();

    Queue::assertPushed(SendMetaConversion::class, 1);
    Queue::assertPushed(
        SendMetaConversion::class,
        fn ($job) =>
        $job->event['event_name'] === 'ActivatedAccount'
        && $job->event['event_id'] === 'activation:' . $user->id
    );
});

it('uses the full annual amount for checkout value', function () {
    expect(MetaConversions::planValue('basic', 'monthly'))->toBe(89.0);
    expect(MetaConversions::planValue('basic', 'yearly'))->toBe(888.0);
});

it('records only initial web checkout purchases using observed gross capture rather than original totals', function () {
    $user = User::factory()->create(['email' => 'payer@billing.test']);
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('a', 26)]);
    $transaction = $user->transactions()->create([
        'paddle_id' => 'txn_'.str_repeat('b', 26),
        'currency' => 'ILS',
        'status' => 'completed', 'total' => '50000', 'tax' => '0',
        'billed_at' => now()->subHour(),
    ]);
    $capturedAt = now()->subMinute();
    $payload = [
        'occurred_at' => now()->toIso8601String(),
        'data' => [
            'id' => $transaction->paddle_id, 'customer_id' => $customer->paddle_id,
            'status' => 'completed', 'currency_code' => 'ILS',
            'origin' => 'web',
            'payments' => [[
                'payment_attempt_id' => '11111111-1111-4111-8111-111111111111',
                'status' => 'captured', 'amount' => '46800', 'captured_at' => $capturedAt->toIso8601String(),
            ]],
            'custom_data' => [
                'app' => 'formy',
                'plan_family' => 'basic',
                'plan' => 'yearly',
                'marketing_consent' => 'granted',
            ],
        ],
    ];

    expect(app(MetaConversions::class)->recordPurchase($user, $transaction, $payload))
        ->toBe('purchase:'.$transaction->paddle_id);

    Queue::assertPushed(SendMetaConversion::class, function ($job) use ($transaction, $capturedAt) {
        return $job->event['event_name'] === 'Purchase'
            && $job->event['event_id'] === 'purchase:'.$transaction->paddle_id
            && $job->event['event_time'] === $capturedAt->getTimestamp()
            && data_get($job->event, 'custom_data.value') === 468.0
            && data_get($job->event, 'custom_data.currency') === 'ILS'
            && data_get($job->event, 'custom_data.value_basis') === 'gross_captured_including_tax_before_adjustments'
            && data_get($job->event, 'custom_data.order_id') === $transaction->paddle_id;
    });

    Queue::fake();
    $payload['data']['origin'] = 'subscription_recurring';
    expect(app(MetaConversions::class)->recordPurchase($user, $transaction, $payload))->toBeNull();
    Queue::assertNotPushed(SendMetaConversion::class);

    $payload['data']['origin'] = 'web';
    $payload['data']['custom_data']['marketing_consent'] = 'denied';
    expect(app(MetaConversions::class)->recordPurchase($user, $transaction, $payload))->toBeNull();
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('reports a free-trial checkout as a started trial, never as a purchase', function () {
    $user = User::factory()->create(['email' => 'trialist@billing.test']);
    $customer = $user->customer()->create(['paddle_id' => 'ctm_'.str_repeat('c', 26)]);
    $transaction = $user->transactions()->create([
        'paddle_id' => 'txn_'.str_repeat('d', 26),
        'currency' => 'ILS', 'status' => 'completed', 'total' => '0', 'tax' => '0', 'billed_at' => now()->subMinute(),
    ]);
    $payload = [
        'occurred_at' => now()->toIso8601String(),
        'data' => [
            'id' => $transaction->paddle_id, 'customer_id' => $customer->paddle_id,
            'status' => 'completed', 'currency_code' => 'ILS', 'origin' => 'web', 'payments' => [],
            'custom_data' => [
                'app' => 'formy', 'plan_family' => 'lite', 'plan' => 'monthly',
                'marketing_consent' => 'granted', 'trial_days' => '14',
            ],
        ],
    ];

    expect(app(MetaConversions::class)->recordPurchase($user, $transaction, $payload))
        ->toBe('start-trial:'.$transaction->paddle_id);
    Queue::assertPushed(SendMetaConversion::class, fn ($job) => $job->event['event_name'] === 'StartTrial'
        && data_get($job->event, 'custom_data.value') === 0
        && data_get($job->event, 'custom_data.predicted_ltv') === 35.0
        && data_get($job->event, 'custom_data.currency') === 'ILS');
    Queue::assertNotPushed(SendMetaConversion::class, fn ($job) => $job->event['event_name'] === 'Purchase');

    Queue::fake();
    $payload['data']['custom_data']['marketing_consent'] = 'denied';
    expect(app(MetaConversions::class)->recordPurchase($user, $transaction, $payload))->toBeNull();
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('does not queue server conversions without explicit marketing consent', function () {
    $user = User::factory()->make([
        'email' => 'private@example.com',
        'meta' => ['marketing_consent' => false],
    ]);
    $user->id = 91;

    expect(app(MetaConversions::class)->recordRegistration($user))->toBe('registration:91');
    Queue::assertNotPushed(SendMetaConversion::class);

    $request = Request::create('/sales/contact', 'POST');
    expect(app(MetaConversions::class)->recordLead([
        'email' => 'private@example.com',
    ], $request, [], 'lead:no-consent'))->toBe('lead:no-consent');
    Queue::assertNotPushed(SendMetaConversion::class);
});

it('warns when a consented conversion is dropped because the API is not configured', function () {
    config(['services.meta_conversions.access_token' => null]);

    Log::shouldReceive('warning')
        ->once()
        ->withArgs(function (string $message, array $context) {
            return str_contains($message, 'not configured')
                && $context['event_id'] === 'registration:77'
                && $context['has_access_token'] === false;
        });

    $user = User::factory()->make([
        'email' => 'consented@example.com',
        'meta' => ['marketing_consent' => true],
    ]);
    $user->id = 77;

    app(MetaConversions::class)->recordRegistration($user);

    Queue::assertNotPushed(SendMetaConversion::class);
});

it('posts queued conversions to the configured Meta endpoint', function () {
    config(['services.meta_conversions.test_event_code' => 'TEST123']);
    Http::fake([
        'graph.facebook.com/*' => Http::response(['events_received' => 1], 200),
    ]);
    $event = [
        'event_name' => 'Lead',
        'event_time' => 1753005600,
        'event_id' => 'lead:test',
        'event_source_url' => 'https://formy.co.il/#contact',
        'action_source' => 'website',
        'user_data' => ['em' => [hash('sha256', 'dana@example.com')]],
        'custom_data' => ['content_name' => 'Unlimited sales inquiry'],
    ];

    (new SendMetaConversion($event))->handle();

    Http::assertSent(function ($request) use ($event) {
        return $request->url() === 'https://graph.facebook.com/v23.0/2480682755698088/events'
            && $request->hasHeader('Authorization', 'Bearer test-access-token')
            && !isset($request['access_token'])
            && $request['test_event_code'] === 'TEST123'
            && $request['data'][0] === $event;
    });
});
