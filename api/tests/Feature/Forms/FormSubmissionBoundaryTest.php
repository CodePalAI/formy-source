<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Models\FormSubmissionDeleting;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Event;

beforeEach(function () {
    $this->boundaryUser = $this->actingAsBusinessUser();
    $this->boundaryWorkspace = $this->createUserWorkspace($this->boundaryUser);
    $this->answerId = '93c28404-d735-4194-9714-240f8e449b2b';
    $this->emailId = 'ccf22d7e-93eb-4b03-969c-5e031e98d665';
    $this->boundaryForm = $this->createForm($this->boundaryUser, $this->boundaryWorkspace, [
        'visibility' => 'public',
        'editable_submissions' => true,
        'enable_partial_submissions' => true,
        'properties' => [
            ['id' => $this->answerId, 'name' => 'Answer', 'type' => 'text', 'required' => false, 'hidden' => false],
            ['id' => $this->emailId, 'name' => 'Email', 'type' => 'email', 'required' => false, 'hidden' => false],
        ],
    ]);
    $this->boundarySubmission = $this->boundaryForm->submissions()->create([
        'data' => [$this->answerId => 'Original'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'public_id' => (string) \Illuminate\Support\Str::uuid(),
        'completion_time' => 27,
    ])->refresh();
    Event::fake([FormSubmitted::class]);
});

it('exposes a scoped native owner read with version metadata outside answers', function () {
    $this->getJson(route('open.forms.submissions.show', [$this->boundaryForm->id, $this->boundarySubmission->id]))
        ->assertOk()->assertHeader('ETag', $this->boundarySubmission->submissionEtag())
        ->assertJsonPath('data.submission_revision', 1)
        ->assertJsonPath('data.form_revision', $this->boundaryForm->definition_revision)
        ->assertJsonMissingPath('data.data.submission_revision');
    $this->actingAsGuest();
    $other = $this->actingAsUser();
    expect($other->id)->not->toBe($this->boundaryUser->id);
    $this->getJson(route('open.forms.submissions.show', [$this->boundaryForm->id, $this->boundarySubmission->id]))
        ->assertForbidden();
});

it('requires reviewed form and row preconditions and rejects ABA changes', function () {
    $url = route('open.forms.submissions.update', [$this->boundaryForm->id, $this->boundarySubmission->id]);
    $this->putJson($url, [$this->answerId => 'Changed'])->assertStatus(428);
    $base = [
        'expected_form_revision' => $this->boundaryForm->definition_revision,
        'expected_submission_revision' => 1,
        $this->answerId => 'Changed',
    ];
    $this->boundarySubmission->update(['data' => [$this->answerId => 'Intermediate']]);
    $this->boundarySubmission->update(['data' => [$this->answerId => 'Original']]);
    $this->putJson($url, $base)->assertStatus(412)->assertJsonPath('code', 'submission_revision_conflict');
    expect($this->boundarySubmission->fresh()->data[$this->answerId])->toBe('Original');
    Event::assertNotDispatched(FormSubmitted::class);
});

it('returns its exact committed owner version and does not replay a no-op', function () {
    $url = route('open.forms.submissions.update', [$this->boundaryForm->id, $this->boundarySubmission->id]);
    $body = [
        'expected_form_revision' => $this->boundaryForm->definition_revision,
        'expected_submission_revision' => 1,
        $this->answerId => 'Changed',
    ];
    $saved = $this->putJson($url, $body)->assertOk()->assertJsonPath('data.submission_revision', 2);
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    $body['expected_submission_revision'] = $saved->json('data.submission_revision');
    $this->putJson($url, $body)->assertOk()->assertJsonPath('data.submission_revision', 2);
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    expect($this->boundarySubmission->fresh()->completion_time)->toBe(27);
});

it('clears rolled-back response results and retains the original intent for a qualified retry', function () {
    $job = StoreFormSubmissionJob::forOwner(
        $this->boundaryUser,
        $this->boundarySubmission->setRelation('form', $this->boundaryForm),
        $this->boundaryForm->definition_revision,
        $this->boundarySubmission->submission_revision,
        [$this->answerId => 'Retained request'],
    );
    $fail = true;
    \Illuminate\Support\Facades\DB::listen(function ($query) use (&$fail): void {
        if ($fail && str_starts_with($query->sql, 'update "form_submissions"')) {
            throw new RuntimeException('Owned response rollback barrier.');
        }
    });
    expect(fn () => $job->handle())->toThrow(RuntimeException::class, 'Owned response rollback barrier.')
        ->and(fn () => $job->committedSubmission())->toThrow(LogicException::class)
        ->and($this->boundarySubmission->fresh()->submission_revision)->toBe(1)
        ->and($this->boundarySubmission->fresh()->data[$this->answerId])->toBe('Original');
    Event::assertNotDispatched(FormSubmitted::class);
    $fail = false;
    $job->handle();
    expect($job->committedSubmission()->submission_revision)->toBe(2)
        ->and($this->boundarySubmission->fresh()->data[$this->answerId])->toBe('Retained request');
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
});

it('freezes every native delete target before deleting any row', function () {
    $second = $this->boundaryForm->submissions()->create(['data' => [], 'status' => 'completed'])->refresh();
    Event::fake([FormSubmissionDeleting::class]);
    $body = [
        'expected_form_revision' => $this->boundaryForm->definition_revision,
        'submissionIds' => [$this->boundarySubmission->id, $second->id],
        'expected_submission_revisions' => [$this->boundarySubmission->id => 1, $second->id => 1],
    ];
    $second->update(['data' => [$this->answerId => 'Changed after selection']]);
    $this->postJson(route('open.forms.submissions.destroy-multi', $this->boundaryForm->id), $body)
        ->assertStatus(412);
    expect($this->boundaryForm->submissions()->count())->toBe(2);
    Event::assertNotDispatched(FormSubmissionDeleting::class);
    $body['expected_submission_revisions'][$second->id] = $second->submission_revision;
    $this->postJson(route('open.forms.submissions.destroy-multi', $this->boundaryForm->id), $body)
        ->assertOk()->assertJsonPath('deleted_submission_ids', [$this->boundarySubmission->id, $second->id]);
    expect($this->boundaryForm->submissions()->count())->toBe(0);
});

it('rejects an empty or oversized delete selection rather than widening it', function () {
    $url = route('open.forms.submissions.destroy-multi', $this->boundaryForm->id);
    foreach ([[], range(1, 501)] as $ids) {
        $this->postJson($url, [
            'expected_form_revision' => $this->boundaryForm->definition_revision,
            'submissionIds' => $ids,
            'expected_submission_revisions' => [],
        ])->assertStatus(422);
    }
    expect($this->boundaryForm->submissions()->count())->toBe(1);
});

it('uses a public UUID ETag to drain a draft into one completed response', function () {
    $this->actingAsGuest();
    $url = route('forms.answer', $this->boundaryForm->slug);
    $base = ['expected_form_revision' => $this->boundaryForm->definition_revision];
    $draft = $this->postJson($url, $base + ['is_partial' => true, $this->answerId => 'Draft'])
        ->assertOk()->assertJsonPath('submission_revision', 1)->assertJsonPath('submission_status', 'partial');
    $uuid = $draft->json('submission_hash');
    $this->postJson($url, $base + ['submission_hash' => $uuid, $this->answerId => 'Finish'])
        ->assertStatus(428);
    $completed = $this->postJson($url, $base + [
        'submission_hash' => $uuid, 'expected_submission_revision' => 1, $this->answerId => 'Finish',
    ], ['If-Match' => $draft->json('etag')])->assertOk()
        ->assertJsonPath('submission_hash', $uuid)->assertJsonPath('submission_revision', 2)
        ->assertJsonPath('submission_status', 'completed');
    $this->postJson($url, $base + [
        'submission_hash' => $uuid, 'expected_submission_revision' => 1,
        'is_partial' => true, $this->answerId => 'Late autosave',
    ])->assertStatus(412);
    expect($completed->json('etag'))->not->toBe($draft->json('etag'))
        ->and($this->boundaryForm->submissions()->where('public_id', $uuid)->first()->data[$this->answerId])->toBe('Finish');
});

it('keeps matched partial and completed writes non-addressable', function (string $status) {
    $this->boundaryForm->update([
        'editable_submissions' => false,
        'database_fields_update' => [$this->emailId],
        'pdf_settings' => ['show_on_thank_you' => true],
    ]);
    $target = $this->boundaryForm->submissions()->create([
        'data' => [$this->emailId => 'match@example.test', $this->answerId => 'Private old answer'],
        'status' => $status,
        'public_id' => (string) \Illuminate\Support\Str::uuid(),
    ])->refresh();
    $this->actingAsGuest();
    $result = $this->postJson(route('forms.answer', $this->boundaryForm->slug), [
        'expected_form_revision' => $this->boundaryForm->definition_revision,
        'is_partial' => $status === 'partial',
        $this->emailId => 'match@example.test',
        $this->answerId => 'Replacement',
    ])->assertOk()->assertJsonPath('processing_status', 'saved')->assertJsonPath('submission_target', 'matched')
        ->assertJsonMissingPath('submission_id')->assertJsonMissingPath('submission_hash')
        ->assertJsonMissingPath('submission_revision')->assertJsonMissingPath('etag')
        ->assertJsonMissingPath('submission_pdf_url');
    expect($result->getContent())->not->toContain($target->public_id, 'Private old answer')
        ->and($target->fresh()->data[$this->answerId])->toBe('Replacement');
    $this->getJson(route('forms.fetchSubmission', [$this->boundaryForm->slug, $target->public_id]))
        ->assertForbidden();
})->with(['partial', 'completed']);

it('rejects incomplete and ambiguous matching predicates without a first-row fallback', function () {
    $this->boundaryForm->update(['database_fields_update' => [$this->emailId]]);
    foreach (range(1, 2) as $index) {
        $this->boundaryForm->submissions()->create([
            'data' => [$this->emailId => 'duplicate@example.test', $this->answerId => 'Old '.$index],
            'status' => 'completed',
        ]);
    }
    $this->actingAsGuest();
    $url = route('forms.answer', $this->boundaryForm->slug);
    $base = ['expected_form_revision' => $this->boundaryForm->definition_revision, $this->answerId => 'New'];
    $this->postJson($url, $base)->assertStatus(422);
    $this->postJson($url, $base + [$this->emailId => 'duplicate@example.test'])->assertStatus(422);
    expect($this->boundaryForm->submissions()->count())->toBe(3);
    Event::assertNotDispatched(FormSubmitted::class);
});

it('rejects legacy queued work without an admitted definition version', function () {
    $job = new StoreFormSubmissionJob($this->boundaryForm, [$this->answerId => 'Queued']);
    (new ReflectionProperty($job, 'expectedFormRevision'))->setValue($job, null);
    expect(fn () => $job->handle())->toThrow(\App\Exceptions\FormRevisionException::class);
    expect($this->boundaryForm->submissions()->count())->toBe(1);
});
