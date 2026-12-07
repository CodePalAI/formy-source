<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\AdminAuditLog;
use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Service\Integrations\Sheets\SheetsDeliveryRegistrar;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;

beforeEach(function () {
    $this->travelTo(CarbonImmutable::parse('2026-08-01T00:00:00Z'));
    Event::fake([FormSubmitted::class]);
    $this->creator = $this->createUserOnTier('pro', User::factory()->create(['email' => 'creator@business-fixture.invalid']));
    $this->workspace = $this->createUserWorkspace($this->creator);
    $this->form = $this->createForm($this->creator, $this->workspace, [
        'visibility' => 'draft',
        'properties' => [['id' => 'record', 'name' => 'Business record', 'type' => 'text']],
    ]);
});

function storeActivationEvidence(Form $form, array $data, ?FormSubmission $reviewed = null): FormSubmission
{
    $job = $reviewed === null
        ? new StoreFormSubmissionJob($form, $data)
        : StoreFormSubmissionJob::forOwner(
            $form->creator,
            $reviewed,
            $form->definition_revision,
            $reviewed->submission_revision,
            $data,
        );
    $job->handle();

    return $form->submissions()->findOrFail($job->submissionId);
}

it('records first successful completion rather than partial creation, retries or edits', function () {
    $this->form->update(['visibility' => 'public', 'enable_partial_submissions' => true]);
    $partial = storeActivationEvidence($this->form, ['record' => 'Receipt draft', 'is_partial' => true]);
    expect($partial->completed_at)->toBeNull();

    $this->travel(2)->days();
    $partial = storeActivationEvidence($this->form, ['record' => 'Updated draft', 'is_partial' => true], $partial);
    expect($partial->completed_at)->toBeNull();

    $this->travel(6)->days();
    $completed = storeActivationEvidence($this->form, [
        'record' => 'Final receipt', 'completion_time' => 7, 'completed_at' => '2000-01-01T00:00:00Z',
    ], $partial);
    $firstCompletion = $completed->completed_at->copy();
    expect($firstCompletion->equalTo(now()))->toBeTrue()
        ->and($completed->created_at->format('Y-m-d'))->toBe('2026-08-01')
        ->and($completed->completion_time)->toBe(7)
        ->and($completed->toArray())->not->toHaveKey('completed_at');

    $this->travel(3)->days();
    $edited = storeActivationEvidence($this->form, ['record' => 'Amended receipt'], $completed);
    expect($edited->completed_at->equalTo($firstCompletion))->toBeTrue();
    expect(fn () => storeActivationEvidence($this->form, ['record' => 'Stale draft', 'is_partial' => true], $edited))
        ->toThrow(\Illuminate\Validation\ValidationException::class);
    $latePartial = $edited->fresh();
    expect($latePartial->status)->toBe('completed')
        ->and($latePartial->completed_at->equalTo($firstCompletion))->toBeTrue()
        ->and($latePartial->data['record'])->toBe('Amended receipt');
    expect(DB::table('form_email_events')->where('event_key', 'form.first_submission')->count())->toBe(1);
});

it('leaves legacy completed rows undated even when edited', function () {
    $legacy = $this->form->submissions()->make(['status' => 'completed', 'data' => ['record' => 'Old receipt']]);
    $legacy->forceFill(['created_at' => now()->subMonth()])->saveQuietly();
    $edited = storeActivationEvidence($this->form, ['record' => 'Old receipt corrected'], $legacy);

    expect($edited->completed_at)->toBeNull()
        ->and($edited->status)->toBe('completed');
});

it('rolls completion evidence back with a failed submission transaction', function () {
    $this->form->update(['visibility' => 'public', 'enable_partial_submissions' => true]);
    $partial = storeActivationEvidence($this->form, ['record' => 'Draft', 'is_partial' => true]);
    $this->mock(SheetsDeliveryRegistrar::class)->shouldReceive('register')->once()
        ->andThrow(new RuntimeException('Synthetic delivery registration failure'));
    $this->travel(2)->days();

    expect(fn () => storeActivationEvidence($this->form, ['record' => 'Final'], $partial))
        ->toThrow(RuntimeException::class);
    expect($partial->fresh()->completed_at)->toBeNull()
        ->and($partial->fresh()->status)->toBe('partial')
        ->and(DB::table('form_email_events')->where('event_key', 'form.first_submission')->count())->toBe(0);
});

it('records a content-free completion transition audit without repeating it for edits', function () {
    config(['audit.categories.submission' => true, 'audit.sample_rates.submission' => 1]);
    $this->form->update(['visibility' => 'public', 'enable_partial_submissions' => true]);
    $partial = storeActivationEvidence($this->form, ['record' => 'Private draft', 'is_partial' => true]);
    $this->travel(2)->days();
    $completed = storeActivationEvidence($this->form, ['record' => 'Private final'], $partial);
    storeActivationEvidence($this->form, ['record' => 'Private amended'], $completed);

    $event = AdminAuditLog::where('action', 'submission.completed')->sole();
    expect($event->meta)->toBe(['form_id' => $this->form->id, 'status' => 'completed'])
        ->and($event->created_at->equalTo(now()))->toBeTrue();
});

it('records actual publication prospectively and preserves it across republishing', function () {
    expect($this->form->publication_observed_at)->toBeNull();
    $this->form->fill(['publication_observed_at' => '2000-01-01 00:00:00']);
    $this->form->save();
    expect($this->form->publication_observed_at)->toBeNull();

    $this->travel(2)->days();
    $this->form->update(['visibility' => 'public', 'published_at' => now()]);
    $first = $this->form->publication_observed_at->copy();
    expect($first->equalTo(now()))->toBeTrue()
        ->and($this->form->toArray())->not->toHaveKey('publication_observed_at');
    $this->travel(3)->days();
    $this->form->update(['visibility' => 'closed']);
    $this->form->update(['visibility' => 'public']);
    expect($this->form->fresh()->publication_observed_at->equalTo($first))->toBeTrue();
});

it('never infers legacy publication from an ordinary edit and never inherits evidence on a copy', function () {
    DB::table('forms')->where('id', $this->form->id)->update([
        'visibility' => 'public', 'published_at' => '2026-07-01 00:00:00', 'publication_observed_at' => null,
    ]);
    $this->form->refresh()->update(['title' => 'Legacy public form edited']);
    expect($this->form->publication_observed_at)->toBeNull();
    $this->form->update(['visibility' => 'closed']);
    $this->form->update(['visibility' => 'public']);
    expect($this->form->publication_observed_at->equalTo(now()))->toBeTrue();

    $copy = $this->form->replicate();
    $copy->slug = null;
    $copy->visibility = 'draft';
    $copy->save();
    expect($copy->publication_observed_at)->toBeNull();
});

it('does not move first publication when a second stale draft model is saved', function () {
    $firstWriter = Form::findOrFail($this->form->id);
    $secondWriter = Form::findOrFail($this->form->id);
    $firstWriter->update(['visibility' => 'public']);
    $firstPublication = $firstWriter->publication_observed_at->copy();
    $this->travel(2)->days();
    expect(fn () => $secondWriter->update(['visibility' => 'public']))
        ->toThrow(\App\Exceptions\FormRevisionException::class);

    expect($secondWriter->fresh()->publication_observed_at->equalTo($firstPublication))->toBeTrue()
        ->and($secondWriter->fresh()->definition_revision)->toBe($firstWriter->definition_revision);
});

it('does not record an intermediate publication when an unverified owner copies a public form', function () {
    $this->form->update(['visibility' => 'public', 'published_at' => now(), 'slug' => 'source-public-form']);
    $this->creator->forceFill(['email_verified_at' => null])->save();
    config(['audit.categories.form' => true, 'audit.sample_rates.form' => 1]);
    $this->actingAsUser($this->creator);

    $id = $this->postJson(route('open.forms.duplicate', $this->form->id), [
        'expected_revision' => $this->form->definition_revision,
    ])
        ->assertSuccessful()->json('new_form.id');
    $copy = Form::findOrFail($id);

    expect($copy->visibility)->toBe('draft')
        ->and($copy->publication_observed_at)->toBeNull()
        ->and($copy->published_at)->toBeNull();
    $created = AdminAuditLog::forTarget($copy->getMorphClass(), $copy->id)->where('action', 'form.created')->sole();
    expect($created->meta['visibility'])->toBe('draft');
});
