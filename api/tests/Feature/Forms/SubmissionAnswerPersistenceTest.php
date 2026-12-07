<?php

use App\Events\Forms\FormSubmitted;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Formy\GenerateSubmissionPdfListener;
use App\Listeners\Forms\IssueMorningDocuments;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Listeners\Signature\ApplySignatureSealListener;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;

beforeEach(function () {
    config([
        'queue.default' => 'database',
        'mail.default' => 'array',
        'feature-flags.enabled' => true,
        'formy.pricing_enabled' => true,
    ]);
    Http::preventStrayRequests();

    $this->persistenceUser = $this->actingAsProUser();
    $this->persistenceWorkspace = $this->createUserWorkspace($this->persistenceUser);
    $this->persistenceForm = $this->createForm($this->persistenceUser, $this->persistenceWorkspace, [
        'visibility' => 'public',
        'editable_submissions' => true,
        'enable_partial_submissions' => true,
        'properties' => [
            ['id' => 'answer', 'name' => 'Answer', 'type' => 'text', 'required' => false, 'hidden' => false],
        ],
    ]);
    $this->persistenceSubmission = $this->persistenceForm->submissions()->create([
        'data' => ['answer' => 'Original'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'public_id' => (string) Str::uuid(),
        'completion_time' => 27,
        'completed_at' => now(),
    ])->refresh()->setRelation('form', $this->persistenceForm);
    $this->persistenceEvents = [];
    Event::listen(FormSubmitted::class, function (FormSubmitted $event): void {
        if ($event->form->id === $this->persistenceForm->id) {
            $this->persistenceEvents[] = [
                'form' => $event->form,
                'data' => $event->data,
                'meta' => $event->meta,
                'context' => $event->deliveryContext,
                'transaction_level' => DB::transactionLevel(),
            ];
        }
    });
});

function answerPersistencePayload(Form $observedForm, FormSubmission $observedRow, array $answers): array
{
    return array_replace($answers, [
        'expected_form_revision' => $observedForm->definition_revision,
        'expected_submission_revision' => $observedRow->submission_revision,
    ]);
}

it('keeps owner HTTP answers separate from the resource and real queued consumer payloads', function () {
    $lastJobId = (int) DB::table('jobs')->max('id');
    $response = $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, ['answer' => 'Changed']),
    )->assertOk()->assertJsonPath('data.submission_revision', 2)
        ->assertJsonPath('data.data.answer', 'Changed')
        ->assertJsonPath('data.data.id', $this->persistenceSubmission->id);

    $saved = $this->persistenceSubmission->fresh();
    $response->assertHeader('ETag', $saved->submissionEtag())
        ->assertJsonPath('data.etag', $saved->submissionEtag());
    expect($saved->data)->toBe(['answer' => 'Changed'])
        ->and($this->persistenceEvents)->toHaveCount(1)
        ->and($this->persistenceEvents[0]['data'])->toBe([
            'answer' => 'Changed',
            'submission_id' => $saved->id,
        ])
        ->and($this->persistenceEvents[0]['context'])->toBe(['version' => 1, 'drive_delivery_ids' => []]);

    $queued = DB::table('jobs')->where('id', '>', $lastJobId)->pluck('payload')
        ->map(fn (string $payload) => json_decode($payload, true, 512, JSON_THROW_ON_ERROR)['displayName'])
        ->all();
    expect($queued)->toContain(
        AnnounceFormLifecycle::class,
        NotifyFormSubmission::class,
        IssueMorningDocuments::class,
        ApplySignatureSealListener::class,
        GenerateSubmissionPdfListener::class,
    );
});

it('preserves the original token-bearing actor and held form through the private helpers', function () {
    $actor = $this->persistenceUser;
    $token = $actor->createToken('Owner persistence identity', ['forms-write'])->accessToken;
    $actor->withAccessToken($token);
    $observed = [];
    Gate::before(function (User $user, string $ability, array $arguments) use (&$observed): void {
        $target = $arguments[0] ?? null;
        if ($ability === 'update' && $target instanceof FormSubmission
            && $target->id === $this->persistenceSubmission->id) {
            $observed[] = [$user, $user->currentAccessToken(), $target->form];
        }
    });

    $job = StoreFormSubmissionJob::forOwner(
        $actor,
        $this->persistenceSubmission,
        $this->persistenceForm->definition_revision,
        $this->persistenceSubmission->submission_revision,
        ['answer' => 'Changed'],
    );
    $job->handle();

    expect($observed)->toHaveCount(1)
        ->and($observed[0][0])->toBe($actor)
        ->and($observed[0][1])->toBe($token)
        ->and($observed[0][2])->toBe($job->form)
        ->and($job->committedSubmission()->form)->toBe($job->form)
        ->and($this->persistenceEvents[0]['form'])->toBe($job->form);
});

it('does not turn the captured response into proof that an enclosing transaction returned', function () {
    $level = DB::transactionLevel();
    $job = StoreFormSubmissionJob::forOwner(
        $this->persistenceUser,
        $this->persistenceSubmission,
        $this->persistenceForm->definition_revision,
        $this->persistenceSubmission->submission_revision,
        ['answer' => 'Nested'],
    );

    DB::transaction(function () use ($job, $level): void {
        $job->handle();
        expect(DB::transactionLevel())->toBe($level + 1)
            ->and($job->committedSubmission()->data)->toBe(['answer' => 'Nested'])
            ->and($this->persistenceEvents)->toHaveCount(1)
            ->and($this->persistenceEvents[0]['transaction_level'])->toBe($level + 1);
    });
    expect(DB::transactionLevel())->toBe($level);
});

it('keeps real operational saves silent at the answer publication boundary', function () {
    $this->persistenceForm->update(['enable_ip_tracking' => true]);
    $saved = [];
    FormSubmission::saved(function (FormSubmission $row) use (&$saved): void {
        if ($row->id === $this->persistenceSubmission->id) {
            $saved[] = ['revision' => $row->submission_revision, 'meta' => $row->meta];
        }
    });
    $job = StoreFormSubmissionJob::forOwner(
        $this->persistenceUser,
        $this->persistenceSubmission,
        $this->persistenceForm->definition_revision,
        $this->persistenceSubmission->submission_revision,
        ['answer' => 'Original', 'submitter_ip' => '192.0.2.42'],
    );
    $job->handle();

    expect($saved)->toHaveCount(1)
        ->and($saved[0]['revision'])->toBe(1)
        ->and($saved[0]['meta']['ip_address'])->toBe('192.0.2.42')
        ->and($job->committedSubmission()->submission_revision)->toBe(1)
        ->and($job->committedSubmission()->meta['ip_address'])->toBe('192.0.2.42')
        ->and($this->persistenceEvents)->toBe([]);
});

it('distinguishes a once-per-form lifecycle fact from each response first completion', function () {
    $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, ['answer' => 'Amended']),
    )->assertOk();
    expect(DB::table('form_email_events')->where('form_id', $this->persistenceForm->id)->count())->toBe(0);

    foreach (['First draft', 'Second draft'] as $answer) {
        $draft = $this->persistenceForm->submissions()->create([
            'data' => ['answer' => $answer],
            'status' => FormSubmission::STATUS_PARTIAL,
            'public_id' => (string) Str::uuid(),
        ])->refresh();
        $this->putJson(
            route('open.forms.submissions.update', [$this->persistenceForm->id, $draft->id]),
            answerPersistencePayload($this->persistenceForm, $draft, ['answer' => $answer.' completed']),
        )->assertOk()->assertJsonPath('data.data.status', FormSubmission::STATUS_COMPLETED);
        expect($draft->fresh()->completed_at)->not->toBeNull();
    }
    expect(DB::table('form_email_events')->where('form_id', $this->persistenceForm->id)
        ->where('event_key', 'form.first_submission')->count())->toBe(1)
        ->and($this->persistenceEvents)->toHaveCount(3);
});

it('preserves the actual UUID and auto-increment input branches on completed edits', function (
    string $uuidInput,
    string $sequenceInput,
    ?string $expectedUuid,
    string $expectedSequence,
) {
    $oldUuid = '0d5f5c62-2172-484f-8757-64301176a86c';
    $this->persistenceForm->update(['properties' => [
        ['id' => 'uuid', 'name' => 'UUID', 'type' => 'text', 'generates_uuid' => true],
        ['id' => 'sequence', 'name' => 'Sequence', 'type' => 'text', 'generates_auto_increment_id' => true],
        ['id' => 'missing_sequence', 'name' => 'Missing sequence', 'type' => 'text', 'generates_auto_increment_id' => true],
    ]]);
    $this->persistenceSubmission->update(['data' => ['uuid' => $oldUuid, 'sequence' => '41']]);
    $sequenceBefore = $this->persistenceForm->fresh()->auto_increment_sequence;

    $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, [
            'uuid' => $uuidInput, 'sequence' => $sequenceInput, 'missing_sequence' => '',
        ]),
    )->assertOk();

    $data = $this->persistenceSubmission->fresh()->data;
    expect(Str::isUuid($data['uuid']))->toBeTrue()
        ->and($data['sequence'])->toBe($expectedSequence)
        ->and($data)->not->toHaveKey('missing_sequence')
        ->and($this->persistenceForm->fresh()->auto_increment_sequence)->toBe($sequenceBefore);
    if ($expectedUuid === null) {
        expect($data['uuid'])->not->toBe($oldUuid);
    } else {
        expect($data['uuid'])->toBe($expectedUuid);
    }
})->with([
    'supplied values are not made immutable' => [
        '9709e744-33b8-4b74-8ea4-5dc2a51ebc76', '99', '9709e744-33b8-4b74-8ea4-5dc2a51ebc76', '99',
    ],
    'empty values use the existing generation branches' => ['', '', null, '41'],
    'invalid values use the existing generation branches' => ['invalid-uuid', 'not-numeric', null, '41'],
    'zero retains its existing empty-value behavior' => [
        '9709e744-33b8-4b74-8ea4-5dc2a51ebc76', '0', '9709e744-33b8-4b74-8ea4-5dc2a51ebc76', '41',
    ],
]);

it('lets the owner correct a running number only to one no other response holds', function () {
    $this->persistenceForm->update(['properties' => [
        ['id' => 'answer', 'name' => 'Answer', 'type' => 'text', 'required' => false, 'hidden' => false],
        [
            'id' => 'sequence', 'name' => 'Sequence', 'type' => 'text', 'generates_auto_increment_id' => true,
            'auto_increment_prefix' => 'R-', 'auto_increment_min_digits' => 3,
        ],
    ]]);
    $this->persistenceSubmission->update(['data' => ['answer' => 'Original', 'sequence' => 'R-041']]);
    $this->persistenceForm->submissions()->create([
        'data' => ['answer' => 'Other', 'sequence' => 'R-042'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);
    DB::table('forms')->where('id', $this->persistenceForm->id)->update([
        'auto_increment_sequence' => 42,
        'auto_increment_state' => json_encode(['fp' => 'checked', 'free_from' => 43]),
    ]);
    $edit = fn (string $sequence) => $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm->fresh(), $this->persistenceSubmission->fresh(), [
            'answer' => 'Edited', 'sequence' => $sequence,
        ]),
    );

    $edit('R-042')->assertStatus(422)->assertJsonValidationErrors('sequence');
    expect($this->persistenceSubmission->fresh()->data['sequence'])->toBe('R-041');

    $edit('R-100')->assertOk();
    expect($this->persistenceSubmission->fresh()->data['sequence'])->toBe('R-100')
        // The series did not issue R-100, so it reads the responses again
        // before it numbers the next one and steps past it then.
        ->and($this->persistenceForm->fresh()->auto_increment_state)->toBeNull()
        ->and($this->persistenceForm->fresh()->auto_increment_sequence)->toBe(42);
});

it('keeps computed tamper logging and the authoritative pass after hidden prefills', function (bool $enabled) {
    config(['formy.computed_fields' => $enabled]);
    $this->persistenceForm->update(['properties' => [
        ['id' => 'answer', 'name' => 'Answer', 'type' => 'text'],
        ['id' => 'subtotal', 'name' => 'Subtotal', 'type' => 'number', 'hidden' => true, 'prefill' => 7],
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{subtotal} + 3'],
    ]]);
    $levels = [];
    Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$levels): void {
        if ($event->message === 'computed.tamper.overwritten'
            && ($event->context['form_id'] ?? null) === $this->persistenceForm->id) {
            $levels[] = DB::transactionLevel();
        }
    });
    $level = DB::transactionLevel();
    $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, [
            'answer' => 'Changed', 'total' => 999,
        ]),
    )->assertOk();
    $saved = $this->persistenceSubmission->fresh();
    expect($saved->data['subtotal'])->toEqual(7)
        ->and(array_filter($levels, fn (int $observed) => $observed > $level))->not->toBeEmpty();
    if ($enabled) {
        expect($saved->data['total'])->toEqual(10)
            ->and($saved->meta['computed']['values']['total'])->toEqual(10)
            ->and($this->persistenceEvents[0]['meta']['computed'])->toBe($saved->meta['computed']);
    } else {
        expect($saved->data)->not->toHaveKey('total')
            ->and($saved->meta ?? [])->not->toHaveKey('computed');
    }
})->with([true, false]);

it('retains exact archived JSON while the owner replaces live answers', function () {
    $raw = '{"answer":"Original","archived_amount":12345678901234567890.123456789,"archived_object":{}}';
    DB::table('form_submissions')->where('id', $this->persistenceSubmission->id)->update(['data' => $raw]);
    $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, ['answer' => 'Changed']),
    )->assertOk();

    $stored = (string) DB::table('form_submissions')->where('id', $this->persistenceSubmission->id)->value('data');
    expect($stored)->toContain('12345678901234567890.123456789')
        ->toMatch('/"archived_object"\s*:\s*\{\}/')
        ->and($this->persistenceSubmission->fresh()->data['answer'])->toBe('Changed');
});

it('preserves recorded completion and historical signature metadata on an amendment', function () {
    $evidence = ['signed_at' => '2026-08-01T12:00:00+00:00', 'document_hash' => hash('sha256', 'historical fixture')];
    $this->persistenceSubmission->update(['is_signed' => true, 'meta' => ['signature_evidence' => $evidence]]);
    $before = $this->persistenceSubmission->getRawOriginal();
    $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, [
            'answer' => 'Amended', 'completion_time' => 999,
        ]),
    )->assertOk();

    $saved = $this->persistenceSubmission->fresh();
    expect($saved->is_signed)->toBeTrue()
        ->and($saved->meta['signature_evidence'])->toBe($evidence)
        ->and($saved->completion_time)->toBe(27)
        ->and($saved->getRawOriginal('completed_at'))->toBe($before['completed_at'])
        ->and($saved->getRawOriginal('created_at'))->toBe($before['created_at'])
        ->and($saved->public_id)->toBe($before['public_id']);
});

it('keeps answer metadata final signing state and invitation objects distinct', function (bool $driftRecipient) {
    $this->persistenceForm->update(['signing_flow_enabled' => true]);
    FormSigningStep::factory()->forForm($this->persistenceForm)->atOrder(1)->create([
        'assigned_email' => 'manager@example.test',
        'delivery_channel' => FormSigningStep::CHANNEL_EMAIL,
    ]);
    $draft = $this->persistenceForm->submissions()->create([
        'data' => ['answer' => 'Draft'],
        'status' => FormSubmission::STATUS_PARTIAL,
        'public_id' => (string) Str::uuid(),
    ])->refresh()->setRelation('form', $this->persistenceForm);
    $savedSnapshots = [];
    $createdParticipants = [];
    FormSubmission::saved(function (FormSubmission $row) use ($draft, &$savedSnapshots): void {
        if ($row->id === $draft->id) {
            $savedSnapshots[] = ['revision' => $row->submission_revision, 'meta' => $row->meta ?? []];
        }
    });
    FormSubmissionParticipant::created(function (FormSubmissionParticipant $participant) use ($draft, &$createdParticipants): void {
        if ($participant->form_submission_id === $draft->id) {
            $createdParticipants[] = $participant;
        }
    });
    if ($driftRecipient) {
        Event::listen(FormSubmitted::class, function (FormSubmitted $event) use ($draft): void {
            if (($event->data['submission_id'] ?? null) === $draft->id) {
                // Controlled model drift after capture, not a native reassign operation.
                $draft->participants()->sole()->update(['email' => 'changed@example.test']);
            }
        });
    }
    $job = StoreFormSubmissionJob::forOwner(
        $this->persistenceUser,
        $draft,
        $this->persistenceForm->definition_revision,
        $draft->submission_revision,
        ['answer' => 'Completed'],
    );
    $job->handle();

    $captured = $job->committedSubmission();
    $event = $this->persistenceEvents[0];
    expect($savedSnapshots)->not->toBeEmpty()
        ->and($savedSnapshots[0]['meta'])->not->toHaveKey('signing_form_snapshots')
        ->and($event['meta'])->toBe($savedSnapshots[0]['meta'])
        ->and($event['data'])->toBe(['answer' => 'Completed', 'submission_id' => $draft->id])
        ->and($captured->data)->toBe(['answer' => 'Completed'])
        ->and($captured->submission_revision)->toBeGreaterThan($savedSnapshots[0]['revision'])
        ->and($captured->meta)->toHaveKey('signing_form_snapshots')
        ->and($captured->relationLoaded('participants'))->toBeTrue()
        ->and($captured->participants)->toHaveCount(1)
        ->and($createdParticipants)->toHaveCount(1)
        ->and($captured->participants[0])->not->toBe($createdParticipants[0])
        ->and($captured->participants[0]->email)->toBe('manager@example.test')
        ->and($captured->participants[0]->status)->toBe(FormSubmissionParticipant::STATUS_PENDING)
        ->and($captured->form)->toBe($job->form)
        ->and($event['form'])->toBe($job->form);

    $current = $draft->participants()->sole();
    if ($driftRecipient) {
        expect($current->email)->toBe('changed@example.test')
            ->and($current->access_token_hash)->toBeNull()
            ->and($current->invited_at)->toBeNull()
            ->and($createdParticipants[0]->email)->toBe('manager@example.test');
    } else {
        expect($current->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED)
            ->and($current->access_token_hash)->not->toBeNull()
            ->and($createdParticipants[0]->status)->toBe(FormSubmissionParticipant::STATUS_NOTIFIED);
    }
})->with(['unchanged recipient' => false, 'controlled stale recipient' => true]);

it('clears failed persistence results without suppressing real callbacks', function (string $failure) {
    $reject = true;
    Event::listen('eloquent.'.$failure.': '.FormSubmission::class, function (FormSubmission $row) use (&$reject, $failure) {
        if (!$reject || $row->id !== $this->persistenceSubmission->id) {
            return null;
        }
        if ($failure === 'saved') {
            throw new RuntimeException('Post-save fixture failure.');
        }

        return false;
    });
    $job = StoreFormSubmissionJob::forOwner(
        $this->persistenceUser,
        $this->persistenceSubmission,
        $this->persistenceForm->definition_revision,
        $this->persistenceSubmission->submission_revision,
        ['answer' => 'Rejected'],
    );
    $input = $job->submissionData;
    expect(fn () => $job->handle())->toThrow(
        RuntimeException::class,
        $failure === 'saved' ? 'Post-save fixture failure.' : 'Response persistence was cancelled.',
    )->and(fn () => $job->committedSubmission())->toThrow(LogicException::class)
        ->and($job->submissionData)->toBe($input)
        ->and($job->submissionId)->toBe($this->persistenceSubmission->id)
        ->and($job->publicResultData())->toBe([])
        ->and($this->persistenceSubmission->fresh()->data)->toBe(['answer' => 'Original'])
        ->and($this->persistenceSubmission->fresh()->submission_revision)->toBe(1)
        ->and($this->persistenceEvents)->toBe([]);
    $reject = false;
})->with(['saving', 'updating', 'saved']);

it('does not relabel a post-persistence event failure as a rollback or conflict', function () {
    Event::listen(FormSubmitted::class, function (FormSubmitted $event): void {
        if ($event->form->id === $this->persistenceForm->id) {
            throw new RuntimeException('Post-persistence event fixture failure.');
        }
    });
    $this->putJson(
        route('open.forms.submissions.update', [$this->persistenceForm->id, $this->persistenceSubmission->id]),
        answerPersistencePayload($this->persistenceForm, $this->persistenceSubmission, ['answer' => 'Saved']),
    )->assertStatus(500);
    expect($this->persistenceSubmission->fresh()->data)->toBe(['answer' => 'Saved'])
        ->and($this->persistenceSubmission->fresh()->submission_revision)->toBe(2)
        ->and($this->persistenceEvents)->toHaveCount(1);
});
