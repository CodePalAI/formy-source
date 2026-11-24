<?php

use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\Forms\FormSigningStep;
use App\Services\BulkSend\BulkSendService;
use App\Services\Messaging\WorkspaceInviteCap;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| The hourly ceiling on outbound invitations
|--------------------------------------------------------------------------
|
| Every invitation is mail leaving our domain, from our IP, to an address the
| sender chose and the recipient never volunteered. That makes a form plus a
| list an open relay with our reputation behind it, and the cost of abusing it
| lands on every other workspace rather than on the one that caused it.
|
| Signing rounds have been capped since they shipped. Bulk fill invitations
| were not, which made the new mode the cheapest way to send unmetered mail in
| the product: fill reserves no quota, so nothing else stood in the way.
|
| Three things are being pinned here.
|
|  1. **One allowance covers both.** Separate counters would let a workspace
|     double its volume by alternating between the two modes.
|  2. **A capped batch pauses, it does not lie.** Its unsent recipients stay
|     pending, it does not say "completed", and pressing send again resumes it.
|     Reporting success for mail that never left is the exact bug this whole
|     feature was built to stop telling.
|  3. **The cap is claimed before the recipient is touched.** Checked
|     afterwards, a sign recipient would already hold a completed submission
|     and a row reading "sent" with no invitation behind it.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    Mail::fake();
    Cache::flush();

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);
});

function cappedBatch(int $count): BulkSend
{
    $contacts = collect(range(1, $count))->map(fn ($i) => Contact::factory()->create([
        'workspace_id' => test()->workspace->id,
        'email' => "capped{$i}@example.com",
        'name' => "Capped {$i}",
    ]))->all();

    return BulkSendService::make()->prepare(
        $reviewedForm = test()->form->fresh(),
        $contacts,
        'Capped batch',
        test()->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );
}

it('stops a fill batch at the hourly invitation ceiling', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 3]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    expect($bulk->status)->toBe(BulkSend::STATUS_PAUSED)
        ->and($bulk->sent_count)->toBe(3);

    Mail::assertQueued(BulkFillInvitationMail::class, 3);
});

it('leaves the recipients it did not reach pending rather than failed', function () {
    // The distinction the owner acts on. "Failed" invites them to investigate
    // something that did not go wrong; pending is the truth, and it is what
    // the dispatcher picks up on the next attempt.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 3]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    expect($bulk->recipients()->where('status', BulkSendRecipient::STATUS_PENDING)->count())->toBe(2)
        ->and($bulk->recipients()->where('status', BulkSendRecipient::STATUS_FAILED)->count())->toBe(0);
});

it('does not call a paused batch finished', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 2]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    expect($bulk->finished_at)->toBeNull()
        ->and($bulk->failure_reason)->toBe(BulkSend::PAUSE_INVITE_CAP);
});

it('does not keep the client polling a paused batch', function () {
    // `isInFlight()` is what the UI polls on and what refuses a second send.
    // A paused batch is neither: nothing is moving, and pressing send again is
    // exactly what should happen next.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 2]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    expect($bulk->isInFlight())->toBeFalse();
});

it('resumes a paused batch from where it stopped once the hour rolls over', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 3]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));
    expect($bulk->sent_count)->toBe(3);

    // A new hour is a new bucket — the key is keyed by YmdH — so this is what
    // the passage of time looks like from here.
    Cache::flush();

    $resumed = BulkSendService::make()->dispatch(test()->owner, $bulk->fresh());

    expect($resumed->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($resumed->sent_count)->toBe(5)
        ->and($resumed->finished_at)->not->toBeNull()
        ->and($resumed->failure_reason)->toBeNull();

    // Five people, five invitations. Nobody was mailed twice by the resume.
    Mail::assertQueued(BulkFillInvitationMail::class, 5);
});

it('never sends one recipient two invitations across a pause and a resume', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 3]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));
    Cache::flush();
    BulkSendService::make()->dispatch(test()->owner, $bulk->fresh());

    foreach (range(1, 5) as $i) {
        Mail::assertQueued(
            BulkFillInvitationMail::class,
            fn ($mail) => $mail->hasTo("capped{$i}@example.com"),
        );
    }
});

it('draws fill invitations and signing invitations from one allowance', function () {
    // The whole point of sharing the counter. Spending the allowance elsewhere
    // must leave the batch nothing, or a workspace doubles its outbound volume
    // just by alternating between the two features.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 3]);

    $cap = WorkspaceInviteCap::make();
    $cap->attempt($this->workspace->id);
    $cap->attempt($this->workspace->id);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    expect($bulk->sent_count)->toBe(1)
        ->and($bulk->status)->toBe(BulkSend::STATUS_PAUSED);
});

it('pauses before touching a recipient rather than after', function () {
    // Checked after the send, a sign recipient would already carry a completed
    // submission and a row reading "sent" with no invitation behind it. The
    // fill equivalent is a spent token nobody was ever given.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 2]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    $untouched = $bulk->recipients()
        ->where('status', BulkSendRecipient::STATUS_PENDING)
        ->get();

    expect($untouched)->toHaveCount(3);

    foreach ($untouched as $recipient) {
        expect($recipient->invite_token_hash)->toBeNull()
            ->and($recipient->sent_at)->toBeNull();
    }
});

it('warns before sending that a list is longer than the hour allows', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 3]);

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 5, BulkSend::MODE_FILL);

    expect($estimate['will_pause'])->toBeTrue()
        ->and($estimate['invite_cap_remaining'])->toBe(3)
        // A forecast, not a refusal. The batch is legitimate; it simply cannot
        // all leave at once.
        ->and($estimate['can_send'])->toBeTrue()
        ->and($estimate['blockers'])->toBe([]);
});

it('says nothing about pausing for a list that fits in the hour', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 200]);

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 5, BulkSend::MODE_FILL);

    expect($estimate['will_pause'])->toBeFalse()
        ->and($estimate['invite_cap_remaining'])->toBe(200);
});

it('treats a disabled cap as no cap at all', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 0]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 5, BulkSend::MODE_FILL);

    expect($bulk->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($bulk->sent_count)->toBe(5)
        ->and($estimate['invite_cap_remaining'])->toBeNull()
        ->and($estimate['will_pause'])->toBeFalse();
});

it('caps reminders too', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 200]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));
    expect($bulk->sent_count)->toBe(5);

    // Chasing is the one action an owner can repeat against the same list
    // indefinitely, so it is exactly the volume worth capping.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 2]);
    Cache::flush();

    $reminded = BulkSendService::make()->remind($bulk->fresh());

    expect($reminded)->toBe(2);
});

it('leaves whoever it could not chase eligible for the next round', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 200]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedBatch(5));

    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 2]);
    Cache::flush();
    BulkSendService::make()->remind($bulk->fresh());

    // Not reminded means no `last_reminded_at`, which is what the interval
    // filter keys on — so they are first in line next time rather than made to
    // wait out an interval they never started.
    expect($bulk->recipients()->whereNull('last_reminded_at')->count())->toBe(3);

    Cache::flush();
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 200]);
    expect(BulkSendService::make()->remind($bulk->fresh()))->toBe(3);
});

/*
|--------------------------------------------------------------------------
| Sign mode draws on the same allowance, at its own rate
|--------------------------------------------------------------------------
|
| A sign recipient is not one invitation. `SigningNotifier` mails one per
| participant in the first group, and it claims each of them against this same
| counter — so the batch loop must not claim a slot of its own on top, or every
| sign recipient is charged twice and the list stops at half its length.
|
*/

function cappedSignBatch(int $count, int $countersigners = 0): BulkSend
{
    $form = test()->form->fresh();

    $form->signingSteps()->create([
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_RECIPIENT,
        'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
        'can_request_changes' => false,
    ]);

    // Parallel, not sequential: same routing order, so both are mailed on the
    // first pass and both cost a slot now.
    for ($i = 1; $i <= $countersigners; $i++) {
        $form->signingSteps()->create([
            'routing_order' => 1,
            'action' => FormSigningStep::ACTION_APPROVE,
            'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
            'assigned_email' => "approver{$i}@example.com",
            'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
            'can_request_changes' => false,
        ]);
    }

    $form->forceFill(['signing_flow_enabled' => true])->save();

    $contacts = collect(range(1, $count))->map(fn ($i) => Contact::factory()->create([
        'workspace_id' => test()->workspace->id,
        'email' => "signer{$i}@example.com",
        'name' => "Signer {$i}",
    ]))->all();

    return BulkSendService::make()->prepare(
        $reviewedForm = $form->fresh(),
        $contacts,
        'Contracts',
        test()->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    );
}

it('does not charge a sign recipient twice against the hourly allowance', function () {
    // Four people, four slots, one invitation each. Claiming in the batch loop
    // as well as in the notifier would spend eight and stop at two.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 4]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedSignBatch(4));

    expect($bulk->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($bulk->sent_count)->toBe(4)
        ->and($bulk->failed_count)->toBe(0);
});

it('counts every participant of a sign recipient, not just the recipient', function () {
    // Two invitations per copy — the signer and one parallel approver. Six
    // slots is three copies exactly, so the fourth must pause.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 6]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedSignBatch(4, countersigners: 1));

    expect($bulk->status)->toBe(BulkSend::STATUS_PAUSED)
        ->and($bulk->sent_count)->toBe(3);
});

it('leaves a sign recipient it could not fully invite pending, not failed', function () {
    // The distinction the whole pause state exists for. Nothing is wrong with
    // the fourth person, so putting them in the failure list sends the owner
    // to investigate something that did not go wrong.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 6]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedSignBatch(4, countersigners: 1));

    expect($bulk->recipients()->where('status', BulkSendRecipient::STATUS_PENDING)->count())->toBe(1)
        ->and($bulk->recipients()->where('status', BulkSendRecipient::STATUS_FAILED)->count())->toBe(0)
        ->and($bulk->failure_reason)->toBe(BulkSend::PAUSE_INVITE_CAP);
});

it('never invites half a signing group', function () {
    // Five slots against two-per-copy: the third copy can afford its signer
    // and not its approver. Sending the signer alone would produce a document
    // one required party knows about and the other never hears of — and no
    // retry can repair it, because the signer keeps the link they were sent.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 5]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedSignBatch(3, countersigners: 1));

    expect($bulk->sent_count)->toBe(2)
        ->and($bulk->status)->toBe(BulkSend::STATUS_PAUSED);

    // The refused copy leaves nothing behind at all.
    expect(test()->form->fresh()->submissions()->count())->toBe(2);
});

it('resumes a paused sign batch in the next hour', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 4]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, cappedSignBatch(3, countersigners: 1));

    expect($bulk->status)->toBe(BulkSend::STATUS_PAUSED)
        ->and($bulk->sent_count)->toBe(2);

    Cache::flush();

    $resumed = BulkSendService::make()->dispatch(test()->owner, $bulk->fresh());

    expect($resumed->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($resumed->sent_count)->toBe(3)
        ->and($resumed->failure_reason)->toBeNull();
});

it('forecasts a sign batch in copies rather than invitations', function () {
    // The owner thinks in people. Telling them "6 of 4 go out now" because the
    // number quoted was invitations is worse than saying nothing.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 6]);

    $batch = cappedSignBatch(4, countersigners: 1);

    $estimate = BulkSendService::make()->estimate(
        test()->form->fresh()->load('signingSteps'),
        4,
        BulkSend::MODE_SIGN,
    );

    expect($estimate['invite_slots_per_recipient'])->toBe(2)
        ->and($estimate['recipients_before_pause'])->toBe(3)
        ->and($estimate['will_pause'])->toBeTrue()
        ->and($batch->recipients()->count())->toBe(4);
});

it('forecasts a fill batch one invitation per person', function () {
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 6]);

    $estimate = BulkSendService::make()->estimate(test()->form->fresh(), 4, BulkSend::MODE_FILL);

    expect($estimate['invite_slots_per_recipient'])->toBe(1)
        ->and($estimate['recipients_before_pause'])->toBe(6)
        ->and($estimate['will_pause'])->toBeFalse();
});

it('does not count a later stage of the chain against this hour', function () {
    // A step at routing order 2 is not mailed until the first stage is done,
    // which is some later hour with its own allowance. Counting it now would
    // pause batches that were never going to overshoot.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 4]);

    $form = test()->form->fresh();

    $form->signingSteps()->create([
        'routing_order' => 1,
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_RECIPIENT,
        'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
        'can_request_changes' => false,
    ]);

    $form->signingSteps()->create([
        'routing_order' => 2,
        'action' => FormSigningStep::ACTION_APPROVE,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_FIXED,
        'assigned_email' => 'later@example.com',
        'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
        'can_request_changes' => false,
    ]);

    $form->forceFill(['signing_flow_enabled' => true])->save();

    $estimate = BulkSendService::make()->estimate(
        $form->fresh()->load('signingSteps'),
        4,
        BulkSend::MODE_SIGN,
    );

    expect($estimate['invite_slots_per_recipient'])->toBe(1)
        ->and($estimate['will_pause'])->toBeFalse();
});
