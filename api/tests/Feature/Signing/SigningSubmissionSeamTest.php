<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSigningStep;
use App\Mail\Forms\SigningInvitationMail;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use Illuminate\Support\Facades\Mail;
use App\Service\Plans\PlanPolicy;
use App\Services\Signing\SigningFlowService;

/*
|--------------------------------------------------------------------------
| The submission seam
|--------------------------------------------------------------------------
|
| A signing flow starts in exactly one place: the job that stores the
| submission. Everything here is about that boundary being airtight — the
| flow starts when it should, never starts from a draft, and once it is
| running nothing else in the codebase is allowed to rewrite the document
| underneath the people signing it.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);

    $this->owner = $this->actingAsUser($this->createProUser());
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->form = $this->createForm($this->owner, $this->workspace);
    $this->form->update(['signing_flow_enabled' => true, 'enable_partial_submissions' => true]);

    FormSigningStep::factory()
        ->forForm($this->form)
        ->atOrder(1)
        ->create(['assigned_email' => 'manager@example.com']);
});

function submitThrough(array $data, array $meta = [], ?FormSubmission $reviewed = null): ?FormSubmission
{
    $form = test()->form;
    $job = $reviewed === null
        ? new StoreFormSubmissionJob($form, array_merge($data, $meta))
        : StoreFormSubmissionJob::forOwner(
            test()->owner,
            $reviewed,
            $form->definition_revision,
            $reviewed->submission_revision,
            array_merge($data, $meta),
        );
    $job->handle();

    return $job->submissionId
        ? FormSubmission::find($job->submissionId)
        : null;
}

it('emails the first manager a working link and records that they were invited', function () {
    Mail::fake();

    $submission = submitThrough(['name' => 'Dana']);
    $participant = $submission->participants()->first();

    // Until this lands the whole feature is inert: flows start, nobody is
    // told, and the owner watches a chain that will never move.
    Mail::assertQueued(SigningInvitationMail::class, function ($mail) use ($participant) {
        return $mail->hasTo('manager@example.com')
            && str_contains($mail->signingUrl, '/signing/')
            && $mail->participant->id === $participant->id;
    });

    expect($participant->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
        ->and($participant->invited_at)->not->toBeNull();
});

it('does not email anyone for a draft', function () {
    Mail::fake();

    submitThrough(['name' => 'Dana'], ['is_partial' => true]);

    Mail::assertNothingQueued();
});

it('starts the round-trip when the submission lands', function () {
    $submission = submitThrough(['name' => 'Dana']);

    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($submission->current_routing_order)->toBe(1)
        ->and($submission->form_structure_hash)->not->toBeNull()
        ->and($submission->routing_started_at)->not->toBeNull();

    $participants = $submission->participants()->orderBy('routing_order')->get();

    // The respondent is not a participant row. Their signature and its
    // evidence already live on the submission; duplicating them here would
    // create two sources of truth for the same signature.
    expect($participants)->toHaveCount(1)
        ->and($participants[0]->routing_order)->toBe(1)
        ->and($participants[0]->email)->toBe('manager@example.com');
});

it('does not start a round-trip from a draft', function () {
    // A save-and-resume draft is not a document. Emailing a manager a
    // half-filled form, then silently swapping it when the respondent comes
    // back to finish, is the worst possible first impression of the feature.
    $submission = submitThrough(['name' => 'Dana'], ['is_partial' => true]);

    expect($submission->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($submission->routing_status)->toBeNull()
        ->and($submission->participants()->count())->toBe(0);
});

it('starts the round-trip when a draft is finally completed', function () {
    $draft = submitThrough(['name' => 'Dana'], ['is_partial' => true]);

    expect($draft->routing_status)->toBeNull();

    $completed = submitThrough(['name' => 'Dana'], [], $draft);

    expect($completed->id)->toBe($draft->id)
        ->and($completed->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($completed->participants()->count())->toBe(1);
});

it('does not start a second round-trip on a submission already out for signature', function () {
    // Re-running initiation would mint a second link for the same manager and
    // reset the chain, so whichever link they happened to click would decide
    // which version of the document got signed.
    $first = submitThrough(['name' => 'Dana']);
    $participantIds = $first->participants()->pluck('id')->all();

    expect(fn () => submitThrough(['name' => 'Dana'], [], $first))
        ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);
    expect($first->fresh()->participants()->pluck('id')->all())->toBe($participantIds);
});

it('leaves ordinary forms completely untouched', function () {
    // The overwhelming majority of submissions have no flow. They must not
    // gain a routing status, participants, or any other new state.
    $this->form->update(['signing_flow_enabled' => false]);

    $submission = submitThrough(['name' => 'Dana']);

    expect($submission->routing_status)->toBeNull()
        ->and($submission->current_routing_order)->toBeNull()
        ->and($submission->form_structure_hash)->toBeNull()
        ->and($submission->participants()->count())->toBe(0);
});

/*
| Mutation locks
*/

it('refuses to let database_fields_update overwrite a document out for signature', function () {
    // This path matches on field *values*, so a later, unrelated submission
    // carrying the same email would silently rewrite a contract two managers
    // have already signed. A rejected matched write must not become a new row.
    $emailField = collect($this->form->properties)->firstWhere('type', 'email')
        ?? ['id' => 'email-field'];

    $this->form->update([
        'database_fields_update' => [$emailField['id']],
        'properties' => collect($this->form->properties)->keyBy('id')->put($emailField['id'], [
            'id' => $emailField['id'], 'name' => 'Email', 'type' => 'email',
        ])->values()->all(),
    ]);

    $first = submitThrough([$emailField['id'] => 'dana@example.com']);

    expect($first->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);

    expect(fn () => submitThrough([$emailField['id'] => 'dana@example.com']))
        ->toThrow(\Symfony\Component\HttpKernel\Exception\HttpException::class);
    expect($this->form->submissions()->count())->toBe(1);

    $first->refresh();

    expect($first->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS)
        ->and($first->data[$emailField['id']])->toBe('dana@example.com');
});

it('still lets database_fields_update match a submission with no flow running', function () {
    $this->form->update(['signing_flow_enabled' => false]);

    $emailField = ['id' => 'email-field', 'name' => 'Email', 'type' => 'email'];

    $this->form->update([
        'database_fields_update' => [$emailField['id']],
        'properties' => array_merge($this->form->properties, [$emailField]),
    ]);

    $first = submitThrough([$emailField['id'] => 'dana@example.com']);
    $second = submitThrough([$emailField['id'] => 'dana@example.com']);

    expect($second->id)->toBe($first->id);
});

/*
| Quota reservation
*/

it('reserves the whole document against the signed-submission quota', function () {
    // The door reserves the document, not a per-signer estimate. That is what
    // guarantees a chain it admitted can always finish: no manager is ever
    // stranded half-way through a document that can never complete.
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)
        ->create(['assigned_email' => 'director@example.com']);

    expect(SigningFlowService::meteredDocumentCount($this->form->fresh()))->toBe(1);
});

it('charges one unit whether the chain approves, signs, or copies', function () {
    FormSigningStep::factory()->forForm($this->form)->atOrder(2)->approving()
        ->create(['assigned_email' => 'director@example.com']);
    FormSigningStep::factory()->forForm($this->form)->atOrder(3)->cc()
        ->create(['assigned_email' => 'archive@example.com']);

    expect(SigningFlowService::meteredDocumentCount($this->form->fresh()))->toBe(1);
});

it('costs an ordinary signed form exactly one document', function () {
    $this->form->update(['signing_flow_enabled' => false]);

    expect(SigningFlowService::meteredDocumentCount($this->form->fresh()))->toBe(1);
});

it('reserves against the quota arithmetically', function () {
    // Straight arithmetic on the gate: at a limit of 2 with nothing used, a
    // single document is admitted and a batch of three is not. The gate still
    // takes an arbitrary count because bulk send asks it about many documents
    // at once; it is a single chain that can no longer cost more than one.
    $workspace = $this->createUserWorkspace($this->createUserOnTier('basic'));
    config(['plans.tiers.basic.limits.signed_submissions_limit' => 2]);

    expect(fn () => PlanPolicy::assertCanSubmitSigned($workspace, 1))->not->toThrow(Exception::class);

    try {
        PlanPolicy::assertCanSubmitSigned($workspace, 3);
        $this->fail('A batch of three documents should not fit inside two remaining seats.');
    } catch (\App\Exceptions\PlanLimitException $e) {
        expect($e->toArray())->toMatchArray([
            'code' => 'signed_submissions',
            'limit' => 2,
        ]);
    }
});

/*
| Owner-side edit lock
*/

it('stops the owner editing a response that is out for signature', function () {
    // Managers down the chain have signed, or are reading, this exact text.
    // Rewriting it would leave their signatures attesting to something they
    // never saw.
    $field = collect($this->form->properties)->firstWhere('type', 'text');

    $submission = submitThrough([$field['id'] => 'Dana']);

    expect($submission->routing_status)->toBe(FormSubmission::ROUTING_IN_PROGRESS);

    $this->putJson(route('open.forms.submissions.update', [
        'form' => $this->form->id,
        'submission_id' => $submission->id,
    ]), [$field['id'] => 'Someone else entirely', 'expected_form_revision' => $this->form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertStatus(423);

    expect($submission->fresh()->data[$field['id']])->toBe('Dana');
});

it('still lets the owner edit a response with no flow running', function () {
    $this->form->update(['signing_flow_enabled' => false]);

    $field = collect($this->form->properties)->firstWhere('type', 'text');

    $submission = submitThrough([$field['id'] => 'Dana']);

    $this->putJson(route('open.forms.submissions.update', [
        'form' => $this->form->id,
        'submission_id' => $submission->id,
    ]), [$field['id'] => 'Dana Cohen', 'expected_form_revision' => $this->form->definition_revision, 'expected_submission_revision' => $submission->submission_revision])->assertOk();

    expect($submission->fresh()->data[$field['id']])->toBe('Dana Cohen');
});

it('stops inviting once a workspace has flooded the hour', function () {
    // A public form plus a participant address is an open relay sending from
    // our domain and our IP reputation, and the cheapest chains to abuse cost
    // nothing at all: approvals and copies are not metered, and a recipient
    // taken from an answer is chosen by whoever fills the form in.
    config(['signing.abuse.max_invitations_per_workspace_per_hour' => 2]);
    \Illuminate\Support\Facades\Cache::flush();
    \Illuminate\Support\Facades\Mail::fake();

    $notifier = \App\Services\Signing\SigningNotifier::make();

    $sendOne = function () use ($notifier) {
        $submission = $this->form->submissions()->create([
            'data' => ['q' => 'x'],
            'status' => \App\Models\Forms\FormSubmission::STATUS_COMPLETED,
        ]);
        $due = \App\Services\Signing\SigningFlowService::make()->initiate($submission, $this->form->fresh());

        return $notifier->inviteGroup($due, $this->form->fresh());
    };

    expect($sendOne())->toBe(1)
        ->and($sendOne())->toBe(1)
        ->and($sendOne())->toBe(0);

    // ...and the hour rolling over releases it again, rather than the
    // workspace being locked out until somebody intervenes.
    $this->travel(61)->minutes();

    expect($sendOne())->toBe(1);
});
