<?php

use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Submissions\FormSubmissionOperations;
use App\Services\AnnualReport\AnnualReportEventLog;
use App\Services\AnnualReport\AnnualReportResponseLockedException;
use App\Services\Signature\SignatureEvidenceVerifier;
use Illuminate\Http\UploadedFile;
use Tests\Helpers\AnnualReports;

uses(AnnualReports::class);

/*
 * Rule 2.4.3: "המקבל לא יוכל לשנות את המסמך לאחר שנחתם". A signed annual
 * report is locked against changes by the workspace's own people too — the
 * owner and editors — on every owner path, with a plain message, and each
 * refused attempt is logged. Viewing and verifying are unchanged.
 */
beforeEach(function () {
    $this->prepareAnnualReports();

    [$request, $token] = $this->sentAnnualReport();
    $access = $this->verifyAsClient($token);
    $document = $this->openAndConfirm($token, $access);
    $this->postJson(route('annual-report-signing.sign', $token), $this->signPayload($document), $this->accessHeader($access))
        ->assertOk();

    $this->signedRequest = $request->fresh();
    $this->signedSubmission = FormSubmission::query()->findOrFail($this->signedRequest->form_submission_id);
    $this->signedForm = $this->signedRequest->form;

    $this->actingAsGuest();
    $this->actingAsUser($this->representative);
    $reviewed = $this->getJson(route('open.forms.submissions.show', [$this->signedForm->id, $this->signedSubmission->id]))
        ->assertOk()->json('data');
    $this->ownerEdit = [
        'annual_report_signature' => $this->drawnSignature,
        'expected_form_revision' => $reviewed['form_revision'],
        'expected_submission_revision' => $reviewed['submission_revision'],
    ];
});

function editSignedReport(): Illuminate\Testing\TestResponse
{
    return test()->putJson(route('open.forms.submissions.update', [
        test()->signedForm->id, test()->signedSubmission->id,
    ]), test()->ownerEdit);
}

it('refuses the owner\'s edit with a plain message, before any validation, and logs the attempt', function () {
    $before = $this->signedSubmission->fresh();

    editSignedReport()->assertStatus(423)
        ->assertJsonPath('code', 'annual_report_signed')
        ->assertJsonPath('message', trans('annual_report.errors.signed_response_locked'))
        ->assertJsonMissingPath('errors');

    $after = $before->fresh();
    $refused = $this->signedRequest->events()->where('type', 'response_edit_refused')->get();
    expect($after->data)->toBe($before->data)
        ->and($after->submission_revision)->toBe($before->submission_revision)
        ->and($after->updated_at->equalTo($before->updated_at))->toBeTrue()
        ->and($refused)->toHaveCount(1)
        ->and($refused->first()->actor)->toBe('representative')
        ->and($refused->first()->actor_user_id)->toBe($this->representative->id)
        ->and($refused->first()->meta)->toBe(['via' => 'answers'])
        ->and(app(AnnualReportEventLog::class)->verify($this->signedRequest->fresh())['intact'])->toBeTrue();

    // The record, the evidence and the verification page are untouched.
    $verification = SignatureEvidenceVerifier::verify($after);
    expect($verification['valid'])->toBeTrue()
        ->and($verification['checks']['evidence_authentication'])->toBe('verified')
        ->and($verification['checks']['event_log'])->toBe('verified');
    $this->getJson(route('open.forms.submissions.show', [$this->signedForm->id, $after->id]))->assertOk();
});

it('says it in Hebrew', function () {
    expect(trans('annual_report.errors.signed_response_locked', [], 'he'))
        ->toContain('דוח שנתי חתום')->toContain('נעול לשינויים');
});

it('logs a burst of retries once, and keeps refusing every one of them', function () {
    foreach (range(1, 3) as $_) {
        editSignedReport()->assertStatus(423);
    }

    expect($this->signedRequest->events()->where('type', 'response_edit_refused')->count())->toBe(1);
});

it('refuses editors too, and answers a read-only member exactly as before', function () {
    $editor = $this->createUser(['email' => 'editor@example.test']);
    $editor->workspaces()->attach($this->workspace->id, ['role' => 'user']);
    $viewer = $this->createUser(['email' => 'viewer@example.test']);
    $viewer->workspaces()->attach($this->workspace->id, ['role' => 'readonly']);

    $this->actingAsGuest();
    $this->actingAsUser($editor);
    editSignedReport()->assertStatus(423)->assertJsonPath('code', 'annual_report_signed');

    $this->actingAsGuest();
    $this->actingAsUser($viewer);
    editSignedReport()->assertForbidden();

    expect($this->signedRequest->events()->where('type', 'response_edit_refused')->pluck('actor_user_id')->all())
        ->toBe([$editor->id]);
});

it('refuses an upload into the signed response', function () {
    $this->post(route('open.forms.submissions.upload-file', [$this->signedForm->id, $this->signedSubmission->id]), [
        'file' => UploadedFile::fake()->createWithContent('replacement.png', base64_decode(substr($this->drawnSignature, 22))),
        'field_id' => 'annual_report_signature',
    ], ['Accept' => 'application/json'])
        ->assertStatus(423)
        ->assertJsonPath('code', 'annual_report_signed');

    expect($this->signedRequest->events()->where('type', 'response_edit_refused')->first()?->meta)->toBe(['via' => 'upload']);
});

it('refuses the same change through the owner service and the write job beneath it', function () {
    $submission = $this->signedSubmission->fresh();
    $form = $this->signedForm->fresh();
    $answers = ['annual_report_signature' => $this->drawnSignature];

    // The path an agent's submissions.update would take.
    expect(fn () => app(FormSubmissionOperations::class)->replace(
        $this->representative,
        $form,
        $submission->id,
        (int) $this->ownerEdit['expected_form_revision'],
        (int) $this->ownerEdit['expected_submission_revision'],
        $answers,
    ))->toThrow(AnnualReportResponseLockedException::class);

    // And the backstop inside the write itself.
    $submission->setRelation('form', $form);
    expect(fn () => StoreFormSubmissionJob::forOwner(
        $this->representative,
        $submission,
        (int) $this->ownerEdit['expected_form_revision'],
        (int) $this->ownerEdit['expected_submission_revision'],
        $answers,
    )->handle())->toThrow(AnnualReportResponseLockedException::class);

    expect($submission->fresh()->data)->toBe($this->signedSubmission->data);
});

it('leaves every other form\'s responses editable by their owner', function () {
    $answerId = '93c28404-d735-4194-9714-240f8e449b2b';
    $other = $this->createForm($this->representative, $this->workspace, [
        'properties' => [['id' => $answerId, 'name' => 'Answer', 'type' => 'text', 'required' => false, 'hidden' => false]],
    ]);
    $submission = $other->submissions()->create([
        'data' => [$answerId => 'Original'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'public_id' => (string) Illuminate\Support\Str::uuid(),
    ])->refresh();

    expect(AnnualReportRequest::query()->where('form_id', $other->id)->exists())->toBeFalse();
    $this->putJson(route('open.forms.submissions.update', [$other->id, $submission->id]), [
        $answerId => 'Corrected',
        'expected_form_revision' => $other->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertOk();

    expect($submission->fresh()->data[$answerId])->toBe('Corrected');
});
