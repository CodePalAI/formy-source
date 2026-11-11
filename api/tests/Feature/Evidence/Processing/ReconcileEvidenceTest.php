<?php

use App\Jobs\Evidence\AdvanceEvidenceRequest;
use App\Models\Evidence\EvidenceRequest;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;

it('reconcile dispatches claimable expired work and alerts on stale attention backlog', function () {
    config(['evidence.enabled' => true, 'evidence.environment' => 'test']);
    Queue::fake();
    Event::fake();

    $request = EvidenceRequest::factory()->create([
        'status' => EvidenceRequest::STATUS_PROCESSING,
        'locked_until' => now()->subMinute(),
        'next_attempt_at' => now()->subMinute(),
    ]);
    EvidenceRequest::factory()->create([
        'status' => EvidenceRequest::STATUS_ATTENTION_REQUIRED,
        'updated_at' => now()->subDays(2),
    ]);

    $this->artisan('evidence:reconcile --limit=10')->assertSuccessful();

    Queue::assertPushed(AdvanceEvidenceRequest::class, fn ($job) => $job->requestId === $request->id);
    Event::assertDispatched(\App\Events\Evidence\EvidenceOperationalAlert::class, fn ($event) => $event->code === 'attention_backlog');
});
