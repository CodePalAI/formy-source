<?php

use App\Models\AdminAuditLog;
use App\Http\Resources\Admin\Backoffice\AuditLogResource;
use App\Service\Audit\CheckoutEvidencePolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

beforeEach(function () {
    config([
        'audit.enabled' => true, 'audit.tracking.enabled' => true,
        'audit.categories.billing' => true, 'audit.sample_rates.billing' => 1,
        'opnform.admin_emails' => [], 'opnform.moderator_emails' => [], 'opnform.template_editor_emails' => [],
    ]);
    Http::preventStrayRequests();
    Queue::fake();
});

function checkoutAuditPayload(string $event = 'checkout.opened', array $properties = []): array
{
    $path = $event === 'pricing.viewed' ? '/pricing' : '/redirect/checkout';

    return [
        'event' => $event, 'url' => $path, 'path' => $path,
        'visitor_id' => 'synthetic-visitor',
        'properties' => array_merge([
            'checkout_contract' => CheckoutEvidencePolicy::CONTRACT,
            'attempt_id' => (string) Str::uuid(), 'provider' => 'paddle',
            'flow' => 'new_subscription', 'plan_family' => 'basic', 'billing_interval' => 'yearly',
        ], $properties),
    ];
}

it('stores a minimized client observation with the authenticated actor, not a payment', function () {
    $actor = $this->createUser(['email' => 'buyer@billing.test']);
    $other = $this->createUser(['email' => 'other@billing.test']);
    $payload = checkoutAuditPayload('checkout.opened', ['transaction_id' => 'txn_'.str_repeat('a', 26)]);
    $payload += [
        'title' => 'PRIVATE TITLE', 'search' => 'PRIVATE ANSWER',
        'referrer' => 'https://formy.co.il/forms/PRIVATE',
        'actor_id' => $other->id, 'target_id' => (string) $other->id,
    ];
    $payload['properties']['email'] = 'PRIVATE@billing.test';
    $this->actingAs($actor)->postJson('/audit/events', $payload)->assertStatus(202);
    $row = AdminAuditLog::query()->where('action', 'checkout.opened')->sole();
    expect($row->actor_id)->toBe($actor->id)
        ->and($row->target_id)->toBeNull()
        ->and($row->url)->toBe('/redirect/checkout')
        ->and($row->referrer)->toBeNull()
        ->and($row->search_query)->toBeNull()
        ->and($row->meta['reported_by'])->toBe('client')
        ->and(json_encode($row->meta))->not->toContain('PRIVATE');
    Http::assertNothingSent();
});

it('keeps a pricing observation separate from checkout starts and ignores old contract data', function () {
    $this->postJson('/audit/events', checkoutAuditPayload('pricing.viewed'))->assertStatus(202);
    $legacy = checkoutAuditPayload('checkout.opened');
    unset($legacy['properties']['checkout_contract']);
    $this->postJson('/audit/events', $legacy)->assertStatus(202);
    expect(AdminAuditLog::query()->pluck('action')->all())->toBe(['pricing.viewed']);
});

it('refuses browser financial and abandonment claims in the new contract', function () {
    foreach (['payment.completed', 'transaction.completed', 'payment.settled'] as $event) {
        $this->postJson('/audit/events', checkoutAuditPayload($event))->assertStatus(422);
    }
    expect(AdminAuditLog::query()->count())->toBe(0);
});

it('drops malformed identifiers and off-surface reports without leaking acceptance', function () {
    foreach ([
        checkoutAuditPayload('checkout.opened', ['attempt_id' => 'bad']),
        array_merge(checkoutAuditPayload(), ['url' => '/forms/private', 'path' => '/forms/private']),
        array_merge(checkoutAuditPayload(), ['url' => '/pricing?email=PRIVATE', 'path' => '/pricing']),
    ] as $payload) {
        $this->postJson('/audit/events', $payload)->assertStatus(202)->assertExactJson(['ok' => true]);
    }
    expect(AdminAuditLog::query()->count())->toBe(0);
});

it('excludes staff and internal accounts while preserving signed-out observation coverage', function () {
    $staff = $this->createUser(['email' => 'operator@billing.test']);
    config(['opnform.admin_emails' => [$staff->email]]);
    $this->actingAs($staff)->postJson('/audit/events', checkoutAuditPayload())->assertStatus(202);
    expect(AdminAuditLog::query()->where('action', 'checkout.opened')->count())->toBe(0);
    \Illuminate\Support\Facades\Auth::forgetGuards();
    $this->postJson('/audit/events', checkoutAuditPayload())->assertStatus(202);
    expect(AdminAuditLog::query()->where('action', 'checkout.opened')->sole()->actor_id)->toBeNull();
});

it('renders the actual admin resource without promoting original records or legacy views into payments', function (string $action, string $sentence) {
    $row = new AdminAuditLog([
        'action' => $action, 'category' => 'billing', 'status' => 'success',
        'summary' => 'Opaque recorded source detail.', 'meta' => [],
    ]);
    $this->app->setLocale('en');
    $result = (new AuditLogResource($row))->resolve();
    expect($result['summary'])->toBe($sentence)
        ->and($result['detail'])->toBe('Opaque recorded source detail.');
    $this->app->setLocale('he');
    $translated = (new AuditLogResource($row))->resolve()['summary'];
    expect($translated)->toBeString()->not->toBeEmpty()->not->toBe($sentence);
})->with([
    ['transaction.completed', 'The provider completed an original transaction record; capture and settlement are not established.'],
    ['checkout.viewed', 'Legacy pricing or checkout-route view; not an observed checkout open.'],
    ['checkout.abandoned', 'Legacy client-reported exit; payment outcome is unknown.'],
    ['pricing.viewed', 'The pricing page was viewed.'],
    ['checkout.opened', 'The browser reported that the checkout frame loaded.'],
    ['checkout.completion_reported', 'The browser reported checkout completion; payment is not verified.'],
    ['checkout.return_viewed', 'A checkout return page was viewed; this is not payment evidence.'],
]);
