<?php

use App\Jobs\Evidence\AdvanceEvidenceRequest;
use App\Models\Evidence\EvidenceOutboxMessage;
use App\Services\Evidence\Outbox\OutboxDispatcher;
use App\Services\Evidence\Outbox\OutboxTopics;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\Event;

it('dispatches due evidence outbox rows by topic and leaves locked rows alone', function () {
    Bus::fake();
    $request = \App\Models\Evidence\EvidenceRequest::factory()->create();
    $due = EvidenceOutboxMessage::factory()->create([
        'topic' => OutboxTopics::ADVANCE,
        'evidence_request_id' => $request->id,
        'payload' => ['request_id' => $request->id],
        'available_at' => now()->subMinute(),
        'locked_until' => null,
    ]);
    EvidenceOutboxMessage::factory()->create([
        'topic' => OutboxTopics::ADVANCE,
        'evidence_request_id' => $request->id,
        'payload' => ['request_id' => $request->id],
        'available_at' => now()->subMinute(),
        'locked_until' => now()->addMinutes(5),
    ]);

    $count = app(OutboxDispatcher::class)->dispatchDue();

    expect($count)->toBe(1)
        ->and($due->fresh()->attempts)->toBe(1)
        ->and($due->fresh()->locked_until)->not->toBeNull();
    Bus::assertDispatched(AdvanceEvidenceRequest::class, fn ($job) => $job->requestId === $request->id && $job->outboxId === $due->id);
});

it('records unknown outbox topics and alerts stuck rows once they exceed retries', function () {
    Bus::fake();
    Event::fake();
    $unknown = EvidenceOutboxMessage::factory()->create([
        'topic' => 'evidence.unknown',
        'payload' => ['request_id' => 'none'],
        'available_at' => now()->subMinute(),
    ]);
    $stuck = EvidenceOutboxMessage::factory()->create([
        'topic' => OutboxTopics::ADVANCE,
        'payload' => ['request_id' => 'none'],
        'available_at' => now()->subMinute(),
        'attempts' => 12,
    ]);

    app(OutboxDispatcher::class)->dispatchDue();
    $stuck->fresh()->forceFill(['locked_until' => null, 'available_at' => now()->subMinute()])->save();
    app(OutboxDispatcher::class)->dispatchDue();

    expect($unknown->fresh()->last_error)->toBe('unknown_topic')
        ->and($stuck->fresh()->last_error)->toBe('outbox_stuck_alerted')
        ->and($stuck->fresh()->available_at)->not->toBeNull();
    Event::assertDispatched(\App\Events\Evidence\EvidenceOperationalAlert::class, fn ($event) => $event->code === 'outbox_stuck');
    Event::assertDispatchedTimes(\App\Events\Evidence\EvidenceOperationalAlert::class, 1);
    Bus::assertNothingDispatched();
});
