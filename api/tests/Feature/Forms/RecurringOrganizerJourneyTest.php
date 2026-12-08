<?php

use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Http\Resources\FormResource;
use App\Models\BulkSend;
use App\Models\BulkSendRecipient;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Storage;

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
        'pdf.enabled' => false,
        'queue.default' => 'sync',
        'mail.default' => 'log',
        'messaging.driver' => 'log',
        'bulk_send.reminder_min_interval_hours' => 24,
    ]);
    Mail::fake();
    Storage::fake('local');
    Http::preventStrayRequests();
});

function organizerEventFixture(string $tier = 'free', array $overrides = []): array
{
    $owner = test()->createUser(['email_verified_at' => now()]);
    if ($tier !== 'free') {
        $owner = test()->createUserOnTier($tier, $owner);
    }
    test()->actingAsUser($owner);
    $workspace = test()->createUserWorkspace($owner);
    $draft = test()->makeForm($owner, $workspace, array_merge([
        'title' => 'Adult workshop A',
        'visibility' => 'public',
        'closes_at' => now()->addWeek()->toIso8601String(),
        'properties' => [
            ['id' => 'adult_name', 'type' => 'text', 'name' => 'Name', 'required' => true],
            ['id' => 'adult_email', 'type' => 'email', 'name' => 'Email', 'required' => true],
            ['id' => 'guest_count', 'type' => 'number', 'name' => 'Guests', 'required' => true],
        ],
    ], $overrides));

    $response = test()->postJson(route('open.forms.store'), (new FormResource($draft))->toArray(request()))
        ->assertSuccessful()
        ->assertJsonPath('form.visibility', 'public');

    return [$owner, $workspace, Form::findOrFail($response->json('form.id'))];
}

function duplicateOrganizerEvent(Form $form): Form
{
    $response = test()->postJson(route('open.forms.duplicate', $form), ['expected_revision' => $form->definition_revision])
        ->assertSuccessful();

    return Form::findOrFail($response->json('new_form.id'));
}

it('keeps two Free event rosters and CSV exports independent after guest submissions', function () {
    [$owner, $workspace, $firstEvent] = organizerEventFixture();
    expect(PlanPolicy::tierForWorkspace($workspace))->toBe('free')
        ->and(PlanPolicy::workspaceLimit($workspace, 'forms'))->toBeNull()
        ->and(PlanPolicy::workspaceLimit($workspace, 'submissions_per_month'))->toBeNull();

    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $firstEvent->slug), [
        'adult_name' => 'Adult Alpha',
        'adult_email' => 'alpha@example.test',
        'guest_count' => 1,
        'expected_form_revision' => $firstEvent->definition_revision,
    ])->assertSuccessful();
    $firstResponse = $firstEvent->submissions()->sole();
    expect($firstResponse->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($firstResponse->is_signed)->toBeFalse();

    $this->actingAsUser($owner);
    $secondEvent = duplicateOrganizerEvent($firstEvent);
    expect($secondEvent->id)->not->toBe($firstEvent->id)
        ->and($secondEvent->slug)->not->toBe($firstEvent->slug)
        ->and($secondEvent->submissions()->count())->toBe(0);

    $nextDate = now()->addWeeks(2)->toIso8601String();
    $this->putJson(route('open.forms.update', $secondEvent), array_merge(
        (new FormResource($secondEvent))->toArray(request()),
        ['expected_revision' => $secondEvent->definition_revision, 'title' => 'Adult workshop B', 'closes_at' => $nextDate],
    ))->assertSuccessful()->assertJsonPath('form.title', 'Adult workshop B');
    expect($secondEvent->fresh()->closes_at)->toBe($nextDate)
        ->and($firstEvent->fresh()->closes_at)->not->toBe($nextDate);
    $secondEvent->refresh();

    $this->actingAsGuest();
    $publicSecond = $this->getJson(route('forms.show', $secondEvent->slug))->assertOk()->getContent();
    expect($publicSecond)->not->toContain('Adult Alpha', 'alpha@example.test');

    $this->postJson(route('forms.answer', $secondEvent->slug), [
        'adult_name' => 'Adult Beta',
        'adult_email' => 'beta@example.test',
        'guest_count' => 2,
        'expected_form_revision' => $secondEvent->definition_revision,
    ])->assertSuccessful();
    $secondResponse = $secondEvent->submissions()->sole();
    expect($secondResponse->status)->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($secondResponse->is_signed)->toBeFalse()
        ->and($secondResponse->data['adult_name'])->toBe('Adult Beta')
        ->and($secondResponse->public_id)->not->toBe($firstResponse->public_id)
        ->and($secondResponse->participants()->count())->toBe(0)
        ->and($secondResponse->evidence_chain_heads)->toBeNull()
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);

    $this->actingAsUser($owner);
    foreach ([
        [$firstEvent, $firstResponse, 'Adult Alpha', 'Adult Beta'],
        [$secondEvent, $secondResponse, 'Adult Beta', 'Adult Alpha'],
    ] as [$event, $submission, $expectedName, $excludedName]) {
        $list = $this->getJson(route('open.forms.submissions.index', $event))
            ->assertOk()
            ->assertJsonCount(1, 'data');
        expect($list->getContent())->toContain($expectedName)->not->toContain($excludedName);

        $export = $this->postJson(route('open.forms.submissions.export', $event), [
            'columns' => ['adult_name' => true, 'adult_email' => true, 'guest_count' => true],
            'submissionIds' => [$submission->id],
        ])->assertSuccessful();
        ob_start();
        $export->sendContent();
        $csv = ob_get_clean();
        expect($csv)->toContain($expectedName)->not->toContain($excludedName);
    }

    $this->postJson(route('open.forms.submissions.export', $secondEvent), [
        'columns' => ['adult_name' => true],
        'submissionIds' => [$firstResponse->id],
    ])->assertUnprocessable()->assertJsonValidationErrors('submissionIds.0');

    $this->actingAsGuest();
    $otherOwner = $this->actingAsUser();
    $this->createUserWorkspace($otherOwner);
    foreach ([$firstEvent, $secondEvent] as $event) {
        $this->getJson(route('open.forms.submissions.index', $event))->assertForbidden();
        $this->postJson(route('open.forms.submissions.export', $event), [
            'columns' => ['adult_name' => true],
        ])->assertForbidden();
    }
});

it('does not carry historical signed response data into the next event', function () {
    [, , $firstEvent] = organizerEventFixture();
    // A stored-history fixture, not a claim that this unsigned workflow needs signing.
    $historical = $firstEvent->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'is_signed' => true,
        'data' => ['adult_name' => 'Prior attendee', 'old_signature' => 'synthetic-prior-signature'],
        'meta' => ['signature_evidence' => ['document_hash' => 'synthetic-prior-document-hash']],
        'evidence_chain_heads' => ['1' => 'synthetic-prior-evidence-head'],
    ]);

    $secondEvent = duplicateOrganizerEvent($firstEvent);
    expect($secondEvent->submissions()->count())->toBe(0)
        ->and($historical->fresh()->form_id)->toBe($firstEvent->id)
        ->and($historical->fresh()->data['old_signature'])->toBe('synthetic-prior-signature');

    $this->actingAsGuest();
    $publicForm = $this->getJson(route('forms.show', $secondEvent->slug))->assertOk()->getContent();
    expect($publicForm)->not->toContain(
        'Prior attendee',
        'synthetic-prior-signature',
        'synthetic-prior-document-hash',
        'synthetic-prior-evidence-head',
    );
});

it('limits response count rather than summing the number of guests', function () {
    [, $workspace, $event] = organizerEventFixture(overrides: ['max_submissions_count' => 2]);
    $this->actingAsGuest();

    foreach (['alpha', 'beta'] as $name) {
        $this->postJson(route('forms.answer', $event->slug), [
            'adult_name' => $name,
            'adult_email' => "$name@example.test",
            'guest_count' => 4,
            'expected_form_revision' => $event->definition_revision,
        ])->assertSuccessful();
    }

    expect($event->submissions()->count())->toBe(2)
        ->and($event->submissions()->get()->sum(fn ($submission) => $submission->data['guest_count']))->toBe(8)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);

    $this->postJson(route('forms.answer', $event->slug), [
        'adult_name' => 'gamma',
        'adult_email' => 'gamma@example.test',
        'guest_count' => 1,
        'expected_form_revision' => $event->definition_revision,
    ])->assertForbidden();
    expect($event->submissions()->count())->toBe(2);
});

it('keeps unsigned public registration available when Free cannot send bulk invitations', function () {
    [, $workspace, $event] = organizerEventFixture();
    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends", [
        'form_id' => $event->id,
        'expected_form_revision' => $event->definition_revision,
        'mode' => BulkSend::MODE_FILL,
        'recipients' => [['email' => 'adult@example.test', 'name' => 'Adult']],
        'send_now' => true,
    ])->assertForbidden();
    expect(BulkSend::where('workspace_id', $workspace->id)->count())->toBe(0);
    Mail::assertNotQueued(BulkFillInvitationMail::class);

    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $event->slug), [
        'adult_name' => 'Adult',
        'adult_email' => 'adult@example.test',
        'guest_count' => 1,
        'expected_form_revision' => $event->definition_revision,
    ])->assertSuccessful();
    expect($event->submissions()->sole()->is_signed)->toBeFalse()
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);
});

it('follows up only outstanding Lite fill invitees without mixing two event batches', function () {
    [$owner, $workspace, $firstEvent] = organizerEventFixture('lite');
    $secondEvent = duplicateOrganizerEvent($firstEvent);
    $recipients = [
        ['email' => 'alpha@example.test', 'name' => 'Adult Alpha'],
        ['email' => 'beta@example.test', 'name' => 'Adult Beta'],
    ];
    $batches = [];
    foreach ([$firstEvent, $secondEvent] as $event) {
        $response = $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends", [
            'form_id' => $event->id,
            'expected_form_revision' => $event->definition_revision,
            'mode' => BulkSend::MODE_FILL,
            'recipients' => $recipients,
            'send_now' => true,
        ])->assertCreated();
        $batches[] = BulkSend::findOrFail($response->json('bulk_send.id'));
        expect($event->submissions()->count())->toBe(0)
            ->and($event->signingSteps()->count())->toBe(0);
    }
    Mail::assertQueued(BulkFillInvitationMail::class, 4);
    $mails = Mail::queued(BulkFillInvitationMail::class);
    expect($mails->pluck('fillUrl')->unique())->toHaveCount(4);
    $firstMail = $mails->first(fn ($mail) => $mail->form->id === $firstEvent->id && $mail->recipient->email === 'alpha@example.test');
    parse_str(parse_url($firstMail->fillUrl, PHP_URL_QUERY), $firstQuery);

    $this->actingAsGuest();
    $this->postJson(route('forms.answer', $firstEvent->slug), [
        'adult_name' => 'Adult Alpha',
        'adult_email' => 'alpha@example.test',
        'guest_count' => 1,
        'bulk_invite_token' => $firstQuery['invite'],
        'expected_form_revision' => $firstEvent->definition_revision,
    ])->assertSuccessful();
    expect($batches[0]->recipients()->where('email', 'alpha@example.test')->sole()->status)
        ->toBe(BulkSendRecipient::STATUS_COMPLETED);
    expect($batches[1]->recipients()->where('email', 'alpha@example.test')->sole()->status)
        ->toBe(BulkSendRecipient::STATUS_SENT);

    $secondMail = $mails->first(fn ($mail) => $mail->form->id === $secondEvent->id && $mail->recipient->email === 'beta@example.test');
    parse_str(parse_url($secondMail->fillUrl, PHP_URL_QUERY), $secondQuery);
    $this->postJson(route('forms.answer', $firstEvent->slug), [
        'adult_name' => 'Adult Beta',
        'adult_email' => 'beta@example.test',
        'guest_count' => 1,
        'bulk_invite_token' => $secondQuery['invite'],
        'expected_form_revision' => $firstEvent->definition_revision,
    ])->assertSuccessful();
    expect($batches[1]->recipients()->where('email', 'beta@example.test')->sole()->form_submission_id)->toBeNull()
        ->and($secondEvent->submissions()->count())->toBe(0)
        ->and(PlanPolicy::signedSubmissionsUsed($workspace))->toBe(0);

    $this->actingAsUser($owner);
    Mail::fake();
    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/{$batches[0]->id}/remind")
        ->assertOk()->assertJsonPath('sent', 1);
    Mail::assertQueued(BulkFillInvitationMail::class, 1);
    Mail::assertQueued(BulkFillInvitationMail::class, fn ($mail) =>
        $mail->isReminder && $mail->form->id === $firstEvent->id && $mail->hasTo('beta@example.test'));
    $this->postJson("/open/workspaces/{$workspace->id}/bulk-sends/{$batches[0]->id}/remind")
        ->assertOk()->assertJsonPath('sent', 0);
    Mail::assertQueued(BulkFillInvitationMail::class, 1);
    expect($batches[1]->recipients()->whereNotNull('last_reminded_at')->count())->toBe(0);
});
