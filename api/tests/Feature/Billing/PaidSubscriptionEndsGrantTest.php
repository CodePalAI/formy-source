<?php

use App\Events\Billing\SubscriptionCreated;
use App\Listeners\Billing\HandleSubscriptionCreated;
use App\Models\Billing\ProGrantOffer;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Admin\GrantDuration;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

/**
 * Someone on a staff gift or the signature-form trial can buy before it runs
 * out. The paid subscription has to end the grant, or the lifecycle command
 * later tells a paying customer their trial is over.
 *
 * It happens inside the one callback a new subscription queues: the native
 * billing pipeline (tests/Postgres/NativeEntitlementBillingCallbackTest)
 * relies on there being exactly one.
 */
it('ends a free grant in the one callback a paid subscription queues', function () {
    Mail::fake();
    Queue::fake();
    $user = $this->createUser();
    $this->createUserWorkspace($user);
    $grants = app(AdminSubscriptionService::class);
    $offer = $grants->acceptOffer($grants->createOffer($user, 'basic', GrantDuration::days(14)));
    expect($grants->activeManualGrant($user))->not->toBeNull();

    $paid = $user->subscriptions()->create([
        'type' => 'default',
        'paddle_id' => 'sub_' . Str::lower(Str::random(26)),
        'status' => 'active',
    ]);

    $callbacks = collect(Queue::pushed(CallQueuedListener::class))
        ->filter(fn (CallQueuedListener $job) => ($job->data[0] ?? null) instanceof SubscriptionCreated
            && $job->data[0]->subscription->is($paid))
        ->values();
    expect($callbacks->pluck('class')->all())->toBe([HandleSubscriptionCreated::class]);

    app(HandleSubscriptionCreated::class)->handle($callbacks->first()->data[0]);

    expect($offer->fresh()->status)->toBe(ProGrantOffer::STATUS_ENDED)
        ->and($offer->fresh()->ended_email_sent_at)->not->toBeNull()
        ->and($grants->activeManualGrant($user->fresh()))->toBeNull()
        ->and($paid->fresh()->status)->toBe('active');
});
