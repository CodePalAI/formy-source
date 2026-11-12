<?php

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Forms\FormSigningStep;
use App\Service\Plans\PlanPolicy;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Scheduled send
|--------------------------------------------------------------------------
|
| "Prepare it now, send it Sunday at 09:00."
|
| The properties that matter, and that a naive implementation gets wrong:
|
|  1. **Scheduling reserves nothing.** Quota is asserted when the documents
|     actually leave. Reserving at schedule time would charge a plan for a
|     batch a cancellation may mean never happens, and charge it twice when
|     dispatch asserted again on release.
|  2. **A batch never goes out early.** `scheduled` is not `queued`: free
|     capacity is not a reason to send.
|  3. **Releasing is idempotent.** The release command must not be able to send
|     the same batch twice, whatever overlaps or retries occur.
|  4. **A failure on release is recorded, not silent.** An owner who scheduled
|     200 contracts across a downgrade must be able to see why they did not go.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->create([
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FROM_FIELD,
        'assigned_field_id' => 'email_field',
        'assigned_email' => null,
    ]);
});

function scheduledBatch(int $recipients = 2): BulkSend
{
    return BulkSendService::make()->prepare(
        $reviewedForm = test()->form->fresh(),
        collect(range(1, $recipients))->map(fn ($i) => [
            'email' => "scheduled{$i}@example.com",
            'name' => "Scheduled {$i}",
        ])->all(),
        'Scheduled batch',
        test()->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    );
}

it('parks a batch until its moment instead of sending it', function () {
    $scheduled = BulkSendService::make()->schedule(scheduledBatch(), now()->addDay());

    expect($scheduled->status)->toBe(BulkSend::STATUS_SCHEDULED)
        ->and($scheduled->scheduled_at)->not->toBeNull()
        // Nothing left the building.
        ->and($scheduled->recipients()->where('status', BulkSendRecipient::STATUS_SENT)->count())->toBe(0);
});

it('refuses to schedule a batch in the past', function () {
    expect(fn () => BulkSendService::make()->schedule(scheduledBatch(), now()->subMinute()))
        ->toThrow(InvalidArgumentException::class);
});

it('reserves no quota when a batch is merely scheduled', function () {
    $before = PlanPolicy::signedSubmissionsUsed($this->workspace->fresh());

    BulkSendService::make()->schedule(scheduledBatch(), now()->addDay());

    expect(PlanPolicy::signedSubmissionsUsed($this->workspace->fresh()))->toBe($before);
});

it('returns a cancelled schedule to draft with its recipients intact', function () {
    $bulk = BulkSendService::make()->schedule(scheduledBatch(3), now()->addDay());

    $cancelled = BulkSendService::make()->cancelSchedule($bulk);

    expect($cancelled->status)->toBe(BulkSend::STATUS_DRAFT)
        ->and($cancelled->scheduled_at)->toBeNull()
        // The recipient list is the expensive part; cancelling "when" must
        // never destroy "who".
        ->and($cancelled->recipients()->count())->toBe(3);
});

it('releases only the batches whose moment has arrived', function () {
    $due = BulkSendService::make()->schedule(scheduledBatch(), now()->addMinutes(5));
    $future = BulkSendService::make()->schedule(scheduledBatch(), now()->addDays(3));

    $this->travelTo(now()->addMinutes(6));

    $this->artisan('formy:release-scheduled-bulk-sends')->assertSuccessful();

    expect($due->fresh()->status)->not->toBe(BulkSend::STATUS_SCHEDULED)
        ->and($future->fresh()->status)->toBe(BulkSend::STATUS_SCHEDULED);
});

it('does not send the same scheduled batch twice across repeated runs', function () {
    $bulk = BulkSendService::make()->schedule(scheduledBatch(2), now()->addMinute());

    $this->travelTo(now()->addMinutes(2));

    $this->artisan('formy:release-scheduled-bulk-sends')->assertSuccessful();
    $firstPass = $bulk->fresh()->recipients()->where('status', BulkSendRecipient::STATUS_SENT)->count();

    $this->artisan('formy:release-scheduled-bulk-sends')->assertSuccessful();
    $secondPass = $bulk->fresh()->recipients()->where('status', BulkSendRecipient::STATUS_SENT)->count();

    expect($firstPass)->toBe(2)->and($secondPass)->toBe(2);
});

it('records why a scheduled batch could not be released', function () {
    $bulk = BulkSendService::make()->schedule(scheduledBatch(2), now()->addMinute());

    // The plan that could afford this batch when it was scheduled cannot now.
    config(['plans.tiers.enterprise.limits.signed_submissions_limit' => 0]);

    $this->travelTo(now()->addMinutes(2));

    $this->artisan('formy:release-scheduled-bulk-sends')->assertSuccessful();

    $fresh = $bulk->fresh();

    expect($fresh->status)->toBe(BulkSend::STATUS_FAILED)
        ->and($fresh->failure_reason)->toBe('plan_limit')
        // Refused as a whole. A partly-sent batch is the outcome the quota
        // pre-check exists to make impossible.
        ->and($fresh->recipients()->where('status', BulkSendRecipient::STATUS_SENT)->count())->toBe(0);
});

it('schedules through the API and reports the parked state', function () {
    $bulk = scheduledBatch();

    $this->postJson(
        route('open.workspaces.bulk-sends.schedule', [$this->workspace->id, $bulk->id]),
        ['scheduled_at' => now()->addDay()->toIso8601String()]
    )->assertSuccessful()
        ->assertJsonPath('bulk_send.status', BulkSend::STATUS_SCHEDULED);
});

it('rejects a past schedule at the API boundary', function () {
    $bulk = scheduledBatch();

    $this->postJson(
        route('open.workspaces.bulk-sends.schedule', [$this->workspace->id, $bulk->id]),
        ['scheduled_at' => now()->subDay()->toIso8601String()]
    )->assertStatus(422);
});

it('rejects a schedule beyond the horizon a batch can meaningfully survive', function () {
    $bulk = scheduledBatch();

    $this->postJson(
        route('open.workspaces.bulk-sends.schedule', [$this->workspace->id, $bulk->id]),
        ['scheduled_at' => now()->addDays(400)->toIso8601String()]
    )->assertStatus(422);
});

it('cancels a schedule when the API is sent a null moment', function () {
    $bulk = BulkSendService::make()->schedule(scheduledBatch(), now()->addDay());

    $this->postJson(
        route('open.workspaces.bulk-sends.schedule', [$this->workspace->id, $bulk->id]),
        ['scheduled_at' => null]
    )->assertSuccessful()
        ->assertJsonPath('bulk_send.status', BulkSend::STATUS_DRAFT);
});
