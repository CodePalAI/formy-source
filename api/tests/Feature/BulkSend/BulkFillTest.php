<?php

use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Contact;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Services\BulkSend\BulkInviteTokenSigner;
use App\Services\BulkSend\BulkSendService;
use Illuminate\Support\Facades\Mail;

/*
|--------------------------------------------------------------------------
| Sending one form to many people, for them to fill in
|--------------------------------------------------------------------------
|
| The other half of "שליחה מרוכזת", and the half that was missing.
|
| Sign mode sends one *prepared* document to N people who each sign the same
| content. Fill mode sends one *blank* form to N people who each answer it with
| their own data. The commonest Israeli use cases — הצהרת בריאות, אישור הורים,
| טופס הצטרפות, סקר עובדים — are the latter, and under the old model they were
| impossible: a bulk recipient received a read-only submission and a signature
| pad, so they could never enter anything. (טופס 101 is not one of them: Formy
| is not an approved electronic Form 101 system, so it is never offered here.)
|
| Three properties matter here, and each is one someone gets wrong.
|
|  1. **Fill mode reserves no quota.** Each response is metered once, later, by
|     the ordinary public submission path. Reserving at dispatch *and* charging
|     on submit bills the customer twice for one signature.
|  2. **The invite is a seat, not a URL.** One link, one response; a reminder
|     re-mints and revokes what came before.
|  3. **A response is never refused to protect a counter.** A stale or forged
|     token loses its attribution, not its answers.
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

function fillContacts(int $count): array
{
    return collect(range(1, $count))->map(fn ($i) => Contact::factory()->create([
        'workspace_id' => test()->workspace->id,
        'email' => "filler{$i}@example.com",
        'name' => "Filler {$i}",
    ]))->all();
}

function fillBatch(int $count = 3): BulkSend
{
    return BulkSendService::make()->prepare(
        $reviewedForm = test()->form->fresh(),
        fillContacts($count),
        'July workshop',
        test()->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_FILL,
    );
}

it('sends a fill batch without any signing round at all', function () {
    // The complaint that started this: "why do I need a סבב חתימות to send the
    // same form to a list?" For fill mode the answer is that you do not, and
    // this is the test that keeps it that way.
    expect($this->form->signing_flow_enabled)->toBeFalsy();

    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(3));

    expect($bulk->status)->toBe(BulkSend::STATUS_COMPLETED)
        ->and($bulk->sent_count)->toBe(3)
        ->and($bulk->failed_count)->toBe(0);

    Mail::assertQueued(\App\Mail\BulkSend\BulkFillInvitationMail::class, 3);
});

it('reports no blockers for a fill batch on a plain public form', function () {
    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 3, BulkSend::MODE_FILL);

    expect($estimate['blockers'])->toBe([])
        ->and($estimate['can_send'])->toBeTrue();
});

it('still demands a recipient step before a sign batch', function () {
    // Sign mode keeps the requirement, because without a step there is nobody
    // to address and nothing to sign — the send would report success and mail
    // nobody, which is how this started.
    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 3, BulkSend::MODE_SIGN);

    expect($estimate['blockers'])->toContain('no_recipient_step')
        ->and($estimate['can_send'])->toBeFalse();
});

it('refuses a fill batch on a form nobody can open', function () {
    // A fill invite drops the recipient onto the ordinary public form. If that
    // form is private the entire batch bounces off the authorization layer,
    // and the owner finds out from confused recipients rather than from us.
    $this->form->update(['visibility' => 'draft']);

    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 3, BulkSend::MODE_FILL);

    expect($estimate['blockers'])->toContain('form_not_public')
        ->and($estimate['can_send'])->toBeFalse();
});

it('reserves no quota for a fill batch', function () {
    // The heart of the pricing model. Each fill response is metered once, when
    // it is submitted, by the ordinary public path. Reserving here as well
    // would charge twice for one signature.
    $estimate = BulkSendService::make()->estimate($this->form->fresh(), 500, BulkSend::MODE_FILL);

    expect($estimate['reserves_quota'])->toBeFalse()
        ->and($estimate['total'])->toBe(0)
        ->and($estimate['fits'])->toBeTrue();
});

it('creates no submission until someone actually answers', function () {
    // An empty submission per recipient would inflate the response count,
    // pollute exports, and fire the form's integrations for people who have
    // not so much as opened the email.
    BulkSendService::make()->dispatch(test()->owner, fillBatch(3));

    expect(FormSubmission::where('form_id', $this->form->id)->count())->toBe(0);
});

it('gives every recipient their own link', function () {
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(3));

    $hashes = $bulk->recipients()->pluck('invite_token_hash');

    expect($hashes)->toHaveCount(3)
        ->and($hashes->filter()->unique())->toHaveCount(3);
});

it('never stores the raw link', function () {
    // A database dump must not hand anyone a working link to someone else's
    // copy of the form. Only the hash is persisted; the token exists once, in
    // the outbound email.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();

    expect($recipient->invite_token_hash)->toHaveLength(64)
        ->and($recipient->toArray())->not->toHaveKey('invite_token_hash');
});

it('opens a recipient link and records the open', function () {
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $token = mintFor($recipient);

    $this->getJson('/bulk-invites/' . $token)
        ->assertSuccessful()
        ->assertJsonPath('form_slug', $this->form->slug)
        ->assertJsonPath('recipient.email', $recipient->email);

    expect($recipient->fresh()->status)->toBe(BulkSendRecipient::STATUS_OPENED)
        ->and($recipient->fresh()->opened_at)->not->toBeNull();
});

it('keeps the first open time when a link is re-read', function () {
    // "Opened 3 minutes ago" must mean first seen, not last looked at, or the
    // earliest signal in the funnel is lost every time someone re-reads.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $token = mintFor($recipient);

    $this->getJson('/bulk-invites/' . $token)->assertSuccessful();
    $first = $recipient->fresh()->opened_at;

    $this->travel(10)->minutes();
    $this->getJson('/bulk-invites/' . $token)->assertSuccessful();

    expect($recipient->fresh()->opened_at->timestamp)->toBe($first->timestamp);
});

it('rejects a forged link', function () {
    $this->getJson('/bulk-invites/not.a-token')->assertNotFound();
});

it('marks a recipient answered when they submit', function () {
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $token = mintFor($recipient);

    $this->postJson(route('forms.answer', $this->form->slug), [
        'email_field' => 'filler1@example.com',
        'bulk_invite_token' => $token,
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    $recipient->refresh();

    expect($recipient->status)->toBe(BulkSendRecipient::STATUS_COMPLETED)
        ->and($recipient->completed_at)->not->toBeNull()
        ->and($recipient->form_submission_id)->not->toBeNull();
});

it('spends the link once', function () {
    // A batch records who was asked. It is not a reusable public URL, so one
    // seat yields one response and the link dies with it.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $token = mintFor($recipient);

    $this->postJson(route('forms.answer', $this->form->slug), [
        'email_field' => 'filler1@example.com',
        'bulk_invite_token' => $token,
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    expect($recipient->fresh()->invite_token_hash)->toBeNull();

    // Spent, but not disowned. Somebody returning to their own link after
    // answering is the one case where "you have already done this" is both
    // true and worth saying, and a bare 404 would tell them their link was
    // never real. Safe to answer because the signature proves we minted this
    // token for this person; only the stored hash decides whether it is live.
    $this->getJson('/bulk-invites/' . $token)
        ->assertSuccessful()
        ->assertJsonPath('already_completed', true);
});

it('refuses a link a reminder revoked', function () {
    // The other way a hash stops matching, and the one that must still be a
    // flat 404: this person has not answered, so an older link being accepted
    // would mean two live URLs for one seat.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $superseded = mintFor($recipient);

    BulkSendService::make()->remind($bulk->fresh());

    $this->getJson('/bulk-invites/' . $superseded)->assertNotFound();
});

it('does not backdate the funnel for somebody who already answered', function () {
    // `opened_at` is the middle number in "18 sent, 11 opened, 4 answered".
    // Stamping it when a finished recipient revisits their link would move
    // somebody from the answered column into the looked-at-it column.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $token = mintFor($recipient);

    $this->postJson(route('forms.answer', $this->form->slug), [
        'email_field' => 'filler1@example.com',
        'bulk_invite_token' => $token,
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    $this->getJson('/bulk-invites/' . $token)->assertSuccessful();

    expect($recipient->fresh()->opened_at)->toBeNull()
        ->and($recipient->fresh()->status)->toBe(BulkSendRecipient::STATUS_COMPLETED);
});

it('records the open so the funnel has a middle number', function () {
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();

    $this->getJson('/bulk-invites/' . mintFor($recipient))->assertSuccessful();

    expect($recipient->fresh()->opened_at)->not->toBeNull()
        ->and($recipient->fresh()->status)->toBe(BulkSendRecipient::STATUS_OPENED);
});

it('refuses to settle a seat with a response to a different form', function () {
    // The token authorises one response to *this batch's* form. Without that
    // check a live invite could be pasted onto a submission to any other
    // public form — even in another workspace — marking the recipient answered
    // and pointing the batch at a submission its owner cannot see.
    $other = $this->createForm($this->owner, $this->workspace, [
        'visibility' => 'public',
        'properties' => [
            ['id' => 'email_field', 'type' => 'email', 'name' => 'Recipient'],
        ],
    ]);

    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();

    $this->postJson(route('forms.answer', $other->slug), [
        'email_field' => 'filler1@example.com',
        'bulk_invite_token' => mintFor($recipient),
        'expected_form_revision' => $other->definition_revision,
    ])->assertSuccessful();

    $recipient->refresh();

    // The answers stand — they are a legitimate response to a public form.
    // Only the attribution is refused.
    expect($recipient->status)->not->toBe(BulkSendRecipient::STATUS_COMPLETED)
        ->and($recipient->form_submission_id)->toBeNull()
        ->and($recipient->invite_token_hash)->not->toBeNull();
});

it('keeps a submission whose token is stale', function () {
    // Attribution is bookkeeping; the answers are the product. A response that
    // arrives with a spent or forged token still counts — refusing it to
    // protect a progress counter would be exactly the wrong trade.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));

    $this->postJson(route('forms.answer', $this->form->slug), [
        'email_field' => 'someone@example.com',
        'bulk_invite_token' => 'garbage.token',
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    expect(FormSubmission::where('form_id', $this->form->id)->count())->toBe(1)
        ->and($bulk->recipients()->first()->status)->toBe(BulkSendRecipient::STATUS_SENT);
});

it('never stores the invite token as an answer', function () {
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();

    $this->postJson(route('forms.answer', $this->form->slug), [
        'email_field' => 'filler1@example.com',
        'bulk_invite_token' => mintFor($recipient),
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    expect(FormSubmission::where('form_id', $this->form->id)->first()->data)
        ->not->toHaveKey('bulk_invite_token');
});

it('chases only the people who have not answered', function () {
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(3));
    $recipient = $bulk->recipients()->first();

    $this->postJson(route('forms.answer', $this->form->slug), [
        'email_field' => 'filler1@example.com',
        'bulk_invite_token' => mintFor($recipient),
        'expected_form_revision' => $this->form->definition_revision,
    ])->assertSuccessful();

    Mail::fake();
    $this->travel(2)->days();

    expect(BulkSendService::make()->remind($bulk->fresh()))->toBe(2);

    Mail::assertQueued(\App\Mail\BulkSend\BulkFillInvitationMail::class, 2);
});

it('will not chase the same person twice in a day', function () {
    // Reminders are sender-initiated, so nothing but this floor stops an
    // anxious owner mailing the same list every few minutes — which costs us
    // the sending reputation, not them.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(2));

    expect(BulkSendService::make()->remind($bulk->fresh()))->toBe(2)
        ->and(BulkSendService::make()->remind($bulk->fresh()))->toBe(0);
});

it('revokes the old link when it chases someone', function () {
    // The reminder carries a fresh link. If the old one still worked, a
    // recipient could answer twice from two emails and the batch would have to
    // decide which response was real.
    $bulk = BulkSendService::make()->dispatch(test()->owner, fillBatch(1));
    $recipient = $bulk->recipients()->first();
    $stale = mintFor($recipient);

    $this->travel(2)->days();
    BulkSendService::make()->remind($bulk->fresh());

    $this->getJson('/bulk-invites/' . $stale)->assertNotFound();
});

it('refuses to chase a sign batch', function () {
    // A sign batch is already chased by the signing round's own cadence.
    // Layering a second, unrelated schedule on top mails the same person twice
    // about one document from two systems that know nothing of each other.
    FormSigningStep::factory()->forForm($this->form)->create([
        'action' => FormSigningStep::ACTION_SIGN,
        'assignment_mode' => FormSigningStep::ASSIGNMENT_RECIPIENT,
        'assigned_field_id' => null,
        'assigned_email' => null,
    ]);
    $this->form->update(['signing_flow_enabled' => true]);

    $bulk = BulkSendService::make()->prepare(
        $reviewedForm = $this->form->fresh(),
        fillContacts(1),
        null,
        $this->owner,
        $reviewedForm->definition_revision,
        BulkSend::MODE_SIGN,
    );

    $this->postJson(
        "/open/workspaces/{$this->workspace->id}/bulk-sends/{$bulk->id}/remind"
    )->assertStatus(422);
});

/**
 * Re-mint a link for a recipient the way delivery did, and pin the hash so the
 * token is the live one. Tests cannot read the raw token out of a faked mail,
 * and the whole point of the design is that it is stored nowhere.
 */
function mintFor(BulkSendRecipient $recipient): string
{
    $minted = BulkInviteTokenSigner::fromConfig()->mint($recipient->id, $recipient->bulk_send_id);

    $recipient->forceFill(['invite_token_hash' => $minted['hash']])->save();

    return $minted['token'];
}
