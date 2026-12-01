<?php

use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\Forms\FormSigningStep;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Never report a send that did not happen
|--------------------------------------------------------------------------
|
| The complaint that started all of this was "why do I need a סבב חתימות to
| send a form to a list?". The answer turned out to be that you did not — but
| the code demanded one and then failed to enforce it, so a batch on a form
| with no signing round mailed nobody and recorded `status=completed`,
| `sent_count=200`.
|
| Fill mode removes the requirement where it never belonged. These tests cover
| the other half: everywhere the *original lie* could still be told.
|
|  1. A sign recipient is only "sent" if an invitation actually left. The
|     chain refuses to start for several reasons besides an empty chain — a
|     fixed step with a malformed address, a from_field step whose field was
|     never filled — and every one of them used to read as success.
|  2. The blockers are enforced by the server, not only drawn by the client.
|     An estimate is fetched before the owner presses send and describes a
|     form somebody may have closed since.
|  3. A batch is claimed atomically, so two requests cannot both send it.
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
        'visibility' => 'public',
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);
});

function honestyContacts(int $count): array
{
    return collect(range(1, $count))->map(fn ($i) => Contact::factory()->create([
        'workspace_id' => test()->workspace->id,
        'email' => "honest{$i}@example.com",
    ]))->all();
}

function signBatch(int $count = 2): BulkSend
{
    return BulkSendService::make()->prepare(
        $reviewedForm = test()->form->fresh(),
        honestyContacts($count),
        'Contracts',
        test()->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    );
}

it('refuses to call a recipient sent when the chain routed nowhere', function () {
    // A step addressed to a field that this batch never fills. The chain is
    // configured, the flag is on, the estimate is happy — and `initiate()`
    // still refuses, logs, and returns nothing. Marking the row "sent" here is
    // the exact bug this feature exists to stop telling.
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->create([
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_field_id' => null,
        'assigned_email' => 'not-an-address',
    ]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, signBatch(2));

    expect($bulk->sent_count)->toBe(0)
        ->and($bulk->failed_count)->toBe(2)
        ->and($bulk->recipients()->where('status', BulkSendRecipient::STATUS_FAILED)->count())->toBe(2);

    // And the failure is legible, because the owner has to be able to act on it.
    expect($bulk->recipients()->first()->error)->not->toBeNull();
});

it('leaves nothing behind for a recipient whose chain refused to start', function () {
    // The submission is created before the chain is started, so a failure that
    // did not roll back would leave a completed response on the owner's form
    // for a document nobody was ever sent.
    $this->form->update(['signing_flow_enabled' => true]);

    FormSigningStep::factory()->forForm($this->form)->create([
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_field_id' => null,
        'assigned_email' => 'not-an-address',
    ]);

    BulkSendService::make()->dispatch(test()->owner, signBatch(2));

    expect($this->form->fresh()->submissions()->count())->toBe(0);
});

it('stops a sign batch on a form with no signing round at all', function () {
    // The original report, from the server's side. The client would never
    // offer this, but the client is not what makes it safe.
    $bulk = signBatch(2);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk))
        ->toThrow(Symfony\Component\HttpKernel\Exception\HttpException::class);

    expect($bulk->fresh()->sent_count)->toBe(0);
    Mail::assertNotQueued(BulkFillInvitationMail::class);
});

it('stops a fill batch to a form that was closed after the estimate', function () {
    // The estimate the owner acted on is up to a debounce interval old and
    // describes a form somebody else may have closed since. Without a
    // server-side re-check, the only thing between a batch and 200 links to a
    // dead page is a client-side computed.
    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(2),
        'Health declarations',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );

    $this->form->update(['closes_at' => now()->subDay()]);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk->fresh()))
        ->toThrow(Symfony\Component\HttpKernel\Exception\HttpException::class);

    Mail::assertNotQueued(BulkFillInvitationMail::class);
});

it('stops a fill batch to a form that was unpublished after the estimate', function () {
    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(2),
        'Health declarations',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );

    $this->form->update(['visibility' => 'draft']);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk->fresh()))
        ->toThrow(Symfony\Component\HttpKernel\Exception\HttpException::class);

    Mail::assertNotQueued(BulkFillInvitationMail::class);
});

it('lets only one of two concurrent sends claim the batch', function () {
    // `isInFlight()` reads the status and `dispatch()` writes it, so the guard
    // in the controller cannot be what makes this safe. A send runs inside the
    // request, so a gateway timeout and a second press is the ordinary way to
    // arrive here.
    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(3),
        'Health declarations',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );

    // What the second request holds: the row as it looked before the first
    // one claimed it.
    $stale = BulkSend::find($bulk->id);

    BulkSend::whereKey($bulk->id)->update([
        'status' => BulkSend::STATUS_SENDING,
        'started_at' => now(),
    ]);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $stale))
        ->toThrow(Symfony\Component\HttpKernel\Exception\HttpException::class);

    Mail::assertNotQueued(BulkFillInvitationMail::class);
});

it('still lets an abandoned batch be sent again', function () {
    // The other half of the claim. A process killed outright leaves the row
    // reading "sending" with no PHP left to correct it, and a claim that
    // refused every such row would brick the batch rather than double-send it.
    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(3),
        'Health declarations',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );

    BulkSend::whereKey($bulk->id)->update([
        'status' => BulkSend::STATUS_SENDING,
        'started_at' => now()->subMinutes(90),
    ]);

    $resumed = BulkSendService::make()->dispatch(test()->owner, $bulk->fresh());

    expect($resumed->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($resumed->sent_count)->toBe(3);
});

it('does not chase the same person twice when two reminders land together', function () {
    // `last_reminded_at` used to be written after the mail, so two concurrent
    // chases both saw null and both mailed the whole list — each re-mint
    // revoking the other's link.
    $bulk = BulkSendService::make()->dispatch(test()->owner, BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(3),
        'Health declarations',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    ));

    $first = BulkSendService::make()->remind($bulk->fresh());
    $second = BulkSendService::make()->remind($bulk->fresh());

    expect($first)->toBe(3)
        ->and($second)->toBe(0);
});

it('releases the claim when a reminder could not be sent', function () {
    // Claiming first is what stops the double-chase, but a claim left standing
    // after a failed send silences that person for a day on the strength of a
    // reminder that never left — the same class of lie as reporting a batch
    // complete. Nothing was mailed, so releasing it cannot become a nag.
    $bulk = BulkSendService::make()->dispatch(test()->owner, BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(1),
        'Health declarations',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    ));

    $before = $bulk->recipients()->first();
    expect($before->last_reminded_at)->toBeNull();

    Mail::shouldReceive('to')->andThrow(new RuntimeException('smtp is down'));

    expect(BulkSendService::make()->remind($bulk->fresh()))->toBe(0);

    $after = $bulk->recipients()->first();

    expect($after->last_reminded_at)->toBeNull()
        ->and((int) $after->reminder_count)->toBe(0);
});

it('leaves a blocked batch exactly as it found it', function () {
    // The 422 is only half the promise. The other half is that fixing the form
    // and pressing send again works — which requires the batch to still be a
    // draft, every recipient to still be pending, and `started_at` to still be
    // null. A blocker that consumed the batch would make the owner rebuild the
    // list to act on the advice they were just given.
    $bulk = signBatch(3);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk))
        ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);

    $after = $bulk->fresh();

    expect($after->status)->toBe(BulkSend::STATUS_DRAFT)
        ->and($after->started_at)->toBeNull()
        ->and($after->finished_at)->toBeNull()
        ->and($after->sent_count)->toBe(0)
        ->and($after->recipients()->where('status', BulkSendRecipient::STATUS_PENDING)->count())->toBe(3);
});

it('sends the same batch once the thing blocking it is fixed', function () {
    // The property the previous test protects, exercised end to end.
    $bulk = signBatch(3);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk))
        ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);

    $base = $this->form->fresh();
    BulkSendService::make()->ensureRecipientStep($this->owner, $base, $base->definition_revision);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk->fresh()))
        ->toThrow(\App\Exceptions\FormRevisionException::class);
    $reviewedBatch = BulkSendService::make()->prepare(
        $base,
        Contact::where('workspace_id', $this->workspace->id)->get(),
        'Reviewed contracts',
        $this->owner,
        $base->definition_revision,
    );
    $sent = BulkSendService::make()->dispatch(test()->owner, $reviewedBatch);

    expect($sent->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($sent->sent_count)->toBe(3)
        ->and($sent->failed_count)->toBe(0);
});

it('does not report the same failure twice when a resend aborts outright', function () {
    // The batch dies from something that is nobody's recipient's fault: the
    // cache went away mid-loop. That path has to leave the row readable, and
    // the number it leaves has to be this attempt's, not this attempt's plus
    // the last one's.
    //
    // A resend puts every failed recipient back to pending before it starts,
    // so whatever `failed_count` held describes people who were about to be
    // tried again. Adding to it reports them a second time, and the owner is
    // told more people failed than the batch ever contained.
    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        honestyContacts(2),
        'July workshop',
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );

    // What a previous attempt left on the row.
    $bulk->forceFill(['failed_count' => 2])->save();

    $cache = Mockery::mock(Cache::getFacadeRoot());
    $cache->shouldReceive('add')->andThrow(new RuntimeException('cache gone'));
    Cache::swap($cache);

    expect(fn () => BulkSendService::make()->dispatch(test()->owner, $bulk->fresh()))
        ->toThrow(RuntimeException::class, 'cache gone');

    $after = $bulk->fresh();

    expect($after->status)->toBe(BulkSend::STATUS_FAILED)
        ->and($after->sent_count)->toBe(0)
        ->and($after->failed_count)->toBe(0);
});
