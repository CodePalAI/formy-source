<?php

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Models\Forms\FormSubmission;
use App\Models\Forms\FormSubmissionSendKey;
use App\Models\Payments\FormPayment;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Str;
use Tests\Helpers\PaymentScenario;

/*
|--------------------------------------------------------------------------
| Repeated public sends
|--------------------------------------------------------------------------
|
| A browser that never heard back from a send repeats it under the same send
| key. Whatever the first try stored is the response: the repeat replaces its
| answers where the respondent could still have changed them, and is
| answered with it unchanged where not. Never a second response, a second
| payment or a second "new response" announcement.
|
*/

beforeEach(function () {
    $this->withoutMiddleware(ThrottleRequests::class);
    $this->keyOwner = $this->actingAsProUser();
    $this->keyWorkspace = $this->createUserWorkspace($this->keyOwner);
    $this->nameId = '7a1f4c2e-5b3d-4e6f-8a9b-0c1d2e3f4a5b';
    $this->emailId = '1b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e';
    $this->keyForm = $this->createForm($this->keyOwner, $this->keyWorkspace, [
        'visibility' => 'public',
        'editable_submissions' => false,
        'enable_partial_submissions' => false,
        'properties' => [
            ['id' => $this->nameId, 'name' => 'Name', 'type' => 'text', 'required' => true, 'hidden' => false],
            ['id' => $this->emailId, 'name' => 'Email', 'type' => 'email', 'required' => false, 'hidden' => false],
        ],
    ]);
    $this->sendKey = (string) Str::uuid();
    $this->send = function (array $answers, int $attempt, array $extra = [], ?string $key = null) {
        $form = $this->keyForm->refresh();

        return $this->postJson(route('forms.answer', $form->slug), array_replace($answers, [
            'expected_form_revision' => $form->definition_revision,
            'send_key' => $key ?? $this->sendKey,
            'send_attempt' => $attempt,
        ], $extra));
    };
    Event::fake([FormSubmitted::class]);
});

it('stores one response when a send is repeated with the same answers', function () {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    ($this->send)([$this->nameId => 'Dana'], 2)->assertOk()
        ->assertJsonPath('processing_status', 'saved')
        ->assertJsonPath('submission_target', 'explicit')
        ->assertJsonPath('submission_hash', $response->public_id)
        ->assertJsonMissingPath('send_kept');

    expect($this->keyForm->submissions()->count())->toBe(1)
        ->and($response->fresh()->submission_revision)->toBe(1);
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    expect(FormSubmissionSendKey::sole())
        ->form_submission_id->toBe($response->id)
        ->attempt->toBe(2)
        ->result_revision->toBe(1);
});

it('treats an answer left empty the same on the repeat as on its first try', function (mixed $empty) {
    // A browser sends every field, the unanswered ones empty. The first try
    // stores a new response, which leaves them out; the repeat replaces
    // answers, which writes them as null. Production, 30 Oct: the repeat
    // bumped the revision and was announced as an edit, so the owner's
    // notifications went out twice for one unchanged response.
    $this->actingAsGuest();
    $answers = [$this->nameId => 'Dana', $this->emailId => $empty];
    ($this->send)($answers, 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    ($this->send)($answers, 2)->assertOk()
        ->assertJsonPath('submission_hash', $response->public_id)
        ->assertJsonPath('submission_revision', 1)
        ->assertJsonMissingPath('send_kept');

    expect($response->fresh())
        ->submission_revision->toBe(1)
        ->data->toBe([$this->nameId => 'Dana']);
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
    expect(FormSubmissionSendKey::sole())->attempt->toBe(2)->result_revision->toBe(1);
})->with(['empty string' => [''], 'null' => [null]]);

it('clears an answer the respondent emptied before repeating', function () {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana', $this->emailId => 'dana@example.test'], 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    ($this->send)([$this->nameId => 'Dana', $this->emailId => ''], 2)->assertOk()
        ->assertJsonPath('submission_revision', 2);

    expect($response->fresh()->data[$this->emailId] ?? null)->toBeNull();
    Event::assertDispatchedTimes(FormSubmitted::class, 2);
});

it('replaces the stored answers when the respondent changed them before repeating', function () {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    ($this->send)([$this->nameId => 'Dana Cohen', $this->emailId => 'dana@example.test'], 2)->assertOk()
        ->assertJsonPath('submission_hash', $response->public_id)
        ->assertJsonPath('submission_revision', 2)
        ->assertJsonMissingPath('send_kept');

    expect($this->keyForm->submissions()->count())->toBe(1)
        ->and($response->fresh()->data)->toMatchArray([
            $this->nameId => 'Dana Cohen',
            $this->emailId => 'dana@example.test',
        ]);
    // Announced once as new, then once as an update: a "new response"
    // automation skips the update (isEdit without a value match).
    Event::assertDispatchedTimes(FormSubmitted::class, 2);
    $events = Event::dispatched(FormSubmitted::class)->map(fn ($call) => $call[0]);
    expect($events->map(fn ($event) => [$event->isEdit, $event->matchedExisting])->all())
        ->toBe([[false, false], [true, false]]);
});

it('answers with the stored response, unchanged, once the form is full', function () {
    $this->keyForm->update(['max_submissions_count' => 1]);
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    ($this->send)([$this->nameId => 'Someone else'], 2)->assertOk()
        ->assertJsonPath('processing_status', 'saved')
        ->assertJsonPath('submission_hash', $response->public_id)
        ->assertJsonPath('send_kept', true);
    ($this->send)([$this->nameId => 'Dana'], 1, [], (string) Str::uuid())->assertForbidden();

    expect($this->keyForm->submissions()->count())->toBe(1)
        ->and($response->fresh()->data[$this->nameId])->toBe('Dana');
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
});

it('answers with a signed or since-changed response unchanged', function (string $since) {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();
    if ($since === 'signed') {
        // As a signature would leave it, without moving the revision.
        DB::table('form_submissions')->where('id', $response->id)->update(['is_signed' => true]);
    } else {
        $response->update(['data' => [$this->nameId => 'Corrected by the owner']]);
    }

    ($this->send)([$this->nameId => 'Dana Cohen'], 2)->assertOk()
        ->assertJsonPath('submission_hash', $response->public_id)
        ->assertJsonPath('send_kept', true);

    expect($response->fresh()->data[$this->nameId])
        ->toBe($since === 'signed' ? 'Dana' : 'Corrected by the owner');
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
})->with(['signed', 'owner edit']);

it('never lets an earlier try that arrives late overwrite a later one', function () {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Later'], 2)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    // The queued first try, run after the retry stored the response.
    $late = new StoreFormSubmissionJob($this->keyForm->refresh(), [
        $this->nameId => 'Earlier',
        'expected_form_revision' => $this->keyForm->definition_revision,
        'send_key' => $this->sendKey,
        'send_attempt' => 1,
    ]);
    $late->handle();

    expect($late->keptEarlierSend())->toBeTrue()
        ->and($this->keyForm->submissions()->count())->toBe(1)
        ->and($response->fresh()->data[$this->nameId])->toBe('Later');
    Event::assertDispatchedTimes(FormSubmitted::class, 1);
});

it('answers a late try with nothing new when its response was deleted since', function () {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 2)->assertOk();
    $this->keyForm->submissions()->sole()->delete();

    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk()
        ->assertJsonPath('processing_status', 'accepted')
        ->assertJsonPath('send_kept', true);
    expect($this->keyForm->submissions()->count())->toBe(0);
});

it('finishes the draft an earlier try of the send stored', function () {
    $this->keyForm->update(['enable_partial_submissions' => true]);
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Da'], 1, ['is_partial' => true])->assertOk();
    $draft = $this->keyForm->submissions()->sole();
    expect($draft->status)->toBe(FormSubmission::STATUS_PARTIAL);

    ($this->send)([$this->nameId => 'Dana'], 2)->assertOk()
        ->assertJsonPath('submission_hash', $draft->public_id)
        ->assertJsonPath('submission_status', 'completed');

    expect($this->keyForm->submissions()->count())->toBe(1)
        ->and($draft->fresh())->status->toBe(FormSubmission::STATUS_COMPLETED)
        ->and($draft->fresh()->data[$this->nameId])->toBe('Dana');
    $events = Event::dispatched(FormSubmitted::class)->map(fn ($call) => $call[0]);
    expect($events->map(fn ($event) => $event->isEdit)->all())->toBe([false]);
});

it('does not let a draft save reopen the response the send completed', function () {
    $this->keyForm->update(['enable_partial_submissions' => true]);
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    $response = $this->keyForm->submissions()->sole();

    ($this->send)([$this->nameId => 'Dana Cohen'], 2, ['is_partial' => true])->assertOk()
        ->assertJsonPath('send_kept', true)
        ->assertJsonPath('submission_status', 'completed');
    expect($response->fresh()->data[$this->nameId])->toBe('Dana');
});

it('repeats an edit without a revision conflict, and still refuses a real one', function () {
    $this->keyForm->update(['editable_submissions' => true]);
    $response = $this->keyForm->submissions()->create([
        'data' => [$this->nameId => 'Original'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'public_id' => (string) Str::uuid(),
    ])->refresh();
    $this->actingAsGuest();
    $edit = fn (string $name, int $attempt, int $expected, ?string $key = null) => ($this->send)(
        [$this->nameId => $name],
        $attempt,
        ['submission_hash' => $response->public_id, 'expected_submission_revision' => $expected],
        $key,
    );

    $edit('First edit', 1, 1)->assertOk()->assertJsonPath('submission_revision', 2);
    // The reply was lost: the same edit, changed, against the revision it was made on.
    $edit('First edit, corrected', 2, 1)->assertOk()->assertJsonPath('submission_revision', 3);
    expect($response->fresh()->data[$this->nameId])->toBe('First edit, corrected');

    // A different edit made on the same old revision is a conflict.
    $edit('Stale tab', 1, 1, (string) Str::uuid())->assertStatus(412);

    // So is a repeat that someone else's edit overtook.
    $other = (string) Str::uuid();
    $edit('Second edit', 1, 3, $other)->assertOk()->assertJsonPath('submission_revision', 4);
    $response->fresh()->update(['data' => [$this->nameId => 'Owner fix']]);
    $edit('Second edit, again', 2, 3, $other)->assertStatus(412)
        ->assertJsonPath('code', 'submission_revision_conflict');
    expect($response->fresh()->data[$this->nameId])->toBe('Owner fix');
});

it('refuses a repeat that names a different response than its key stored', function () {
    $this->keyForm->update(['editable_submissions' => true]);
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    $other = $this->keyForm->submissions()->create([
        'data' => [$this->nameId => 'Other'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'public_id' => (string) Str::uuid(),
    ])->refresh();

    ($this->send)([$this->nameId => 'Dana'], 2, [
        'submission_hash' => $other->public_id,
        'expected_submission_revision' => 1,
    ])->assertStatus(422);
    expect($other->fresh()->data[$this->nameId])->toBe('Other');
});

it('keeps a repeated value-matched send on the record it matched', function () {
    $this->keyForm->update(['database_fields_update' => [$this->emailId]]);
    $record = $this->keyForm->submissions()->create([
        'data' => [$this->nameId => 'Old', $this->emailId => 'dana@example.test'],
        'status' => FormSubmission::STATUS_COMPLETED,
        'public_id' => (string) Str::uuid(),
    ])->refresh();
    $this->actingAsGuest();

    ($this->send)([$this->nameId => 'Dana', $this->emailId => 'dana@example.test'], 1)->assertOk()
        ->assertJsonPath('submission_target', 'matched');
    // Corrected the email before repeating: still the record the send matched.
    ($this->send)([$this->nameId => 'Dana', $this->emailId => 'dana.cohen@example.test'], 2)->assertOk()
        ->assertJsonPath('submission_target', 'matched')
        ->assertJsonMissingPath('submission_hash');

    expect($this->keyForm->submissions()->count())->toBe(1)
        ->and($record->fresh()->data[$this->emailId])->toBe('dana.cohen@example.test');
});

describe('a kept repeat tells its sender no more than its first reply did', function () {
    beforeEach(function () {
        $this->noteId = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b';
        $this->keyForm->update([
            'properties' => array_merge($this->keyForm->properties, [
                ['id' => $this->noteId, 'name' => 'Note', 'type' => 'text', 'required' => false, 'hidden' => false],
            ]),
            'redirect_url' => 'https://example.com/?name=<span mention mention-field-id="' . $this->nameId . '"></span>'
                . '&note=<span mention mention-field-id="' . $this->noteId . '"></span>',
            'ending_rules' => [[
                'action' => 'message',
                'conditions' => [
                    'operatorIdentifier' => 'and',
                    'children' => [[
                        'identifier' => $this->noteId,
                        'value' => [
                            'operator' => 'equals',
                            'property_meta' => ['id' => $this->noteId, 'type' => 'text'],
                            'value' => 'vip',
                        ],
                    ]],
                ],
                'submitted_text' => '<p>Welcome back, VIP.</p>',
            ]],
        ]);
        $this->actingAsGuest();
    });

    it('answers a matched send from its own answers, never the record someone changed since', function (bool $late) {
        $this->keyForm->update(['database_fields_update' => [$this->emailId]]);
        $record = $this->keyForm->submissions()->create([
            'data' => [$this->nameId => 'Old', $this->emailId => 'dana@example.test'],
            'status' => FormSubmission::STATUS_COMPLETED,
            'public_id' => (string) Str::uuid(),
        ])->refresh();
        $answers = [$this->nameId => 'Dana', $this->emailId => 'dana@example.test'];
        ($this->send)($answers, $late ? 2 : 1)->assertOk()->assertJsonPath('submission_target', 'matched');

        // Someone else who knows the matching value writes to the record.
        $record->fresh()->update(['data' => [
            $this->nameId => 'Carmel', $this->emailId => 'dana@example.test', $this->noteId => 'vip',
        ]]);

        // The reply was lost (or an earlier try arrives late): kept.
        ($this->send)($answers, $late ? 1 : 2)->assertOk()
            ->assertJsonPath('send_kept', true)
            ->assertJsonPath('submission_target', 'matched')
            ->assertJsonPath('redirect', true)
            ->assertJsonPath('redirect_url', 'https://example.com/?name=Dana&note=')
            ->assertJsonMissingPath('submitted_text')
            ->assertJsonMissingPath('submission_hash')
            ->assertJsonMissingPath('submission_revision');

        expect($record->fresh()->data[$this->noteId])->toBe('vip');
    })->with(['repeated' => false, 'arriving late' => true]);

    it('answers from its own answers, at its own revision and without a fresh PDF, once the owner changed the response', function () {
        config(['pdf.enabled' => true]);
        $this->keyForm->update(['pdf_settings' => ['enabled' => true, 'show_on_thank_you' => true]]);
        ($this->send)([$this->nameId => 'Dana'], 1)->assertOk()
            ->assertJsonPath('redirect_url', 'https://example.com/?name=Dana&note=')
            ->assertJsonStructure(['pdf_url']);
        $response = $this->keyForm->submissions()->sole();
        $response->update(['data' => [$this->nameId => 'Dana', $this->noteId => 'vip']]);
        expect($response->fresh()->submission_revision)->toBe(2);

        ($this->send)([$this->nameId => 'Dana'], 2)->assertOk()
            ->assertJsonPath('send_kept', true)
            ->assertJsonPath('submission_hash', $response->public_id)
            ->assertJsonPath('submission_revision', 1)
            ->assertJsonPath('etag', '"response-' . $response->public_id . '-v1"')
            ->assertJsonPath('redirect_url', 'https://example.com/?name=Dana&note=')
            ->assertJsonMissingPath('submitted_text')
            ->assertJsonMissingPath('pdf_url');
    });

    it('answers with exactly what it stored while nobody changed it', function () {
        config(['pdf.enabled' => true]);
        $this->keyForm->update([
            'max_submissions_count' => 1,
            'pdf_settings' => ['enabled' => true, 'show_on_thank_you' => true],
        ]);
        ($this->send)([$this->nameId => 'Dana', $this->noteId => 'vip'], 1)->assertOk()
            ->assertJsonPath('submitted_text', '<p>Welcome back, VIP.</p>');
        $response = $this->keyForm->submissions()->sole();

        // The form filled up, so the changed repeat is kept: it is told what
        // it stored, which is its own.
        ($this->send)([$this->nameId => 'Dana Cohen'], 2)->assertOk()
            ->assertJsonPath('send_kept', true)
            ->assertJsonPath('submission_revision', 1)
            ->assertJsonPath('submitted_text', '<p>Welcome back, VIP.</p>')
            ->assertJsonStructure(['pdf_url']);
        expect($response->fresh()->data[$this->nameId])->toBe('Dana');
    });
});

it('refuses a malformed send key rather than ignoring it', function (array $key) {
    $this->actingAsGuest();
    $form = $this->keyForm->refresh();
    $this->postJson(route('forms.answer', $form->slug), [
        $this->nameId => 'Dana',
        'expected_form_revision' => $form->definition_revision,
    ] + $key)->assertStatus(422)->assertJsonPath('code', 'submission_revision_invalid');
    expect($this->keyForm->submissions()->count())->toBe(0);
})->with([
    'not a uuid' => [['send_key' => 'not-a-key', 'send_attempt' => 1]],
    'no attempt' => [['send_key' => '11111111-1111-4111-8111-111111111111']],
    'attempt zero' => [['send_key' => '11111111-1111-4111-8111-111111111111', 'send_attempt' => 0]],
    'attempt too high' => [['send_key' => '11111111-1111-4111-8111-111111111111', 'send_attempt' => 10001]],
]);

it('forgets send keys after seven days', function () {
    $this->actingAsGuest();
    ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
    ($this->send)([$this->nameId => 'Noa'], 1, [], (string) Str::uuid())->assertOk();
    FormSubmissionSendKey::query()->where('send_key', $this->sendKey)
        ->update(['created_at' => now()->subDays(7)->subMinute()]);

    $this->artisan('forms:prune-send-keys')
        ->expectsOutput('Deleted 1 send key(s) older than 7 days.')
        ->assertSuccessful();
    expect(FormSubmissionSendKey::query()->pluck('send_key')->all())->not->toContain($this->sendKey)
        ->and(FormSubmissionSendKey::count())->toBe(1);
});

describe('the signed-document allowance', function () {
    beforeEach(function () {
        // A free account: five signed documents, all but `$left` already used.
        $this->signatureId = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';
        $owner = $this->createUser();
        $this->keyForm = $this->createForm($owner, $this->createUserWorkspace($owner), [
            'visibility' => 'public',
            'editable_submissions' => false,
            'enable_partial_submissions' => false,
            'properties' => [
                ['id' => $this->nameId, 'name' => 'Name', 'type' => 'text', 'required' => true, 'hidden' => false],
                ['id' => $this->signatureId, 'name' => 'Signature', 'type' => 'signature', 'required' => false, 'hidden' => false],
            ],
        ]);
        $this->useSignedDocuments = function (int $count): void {
            for ($i = 0; $i < $count; $i++) {
                FormSubmission::forceCreate([
                    'form_id' => $this->keyForm->id,
                    'status' => FormSubmission::STATUS_COMPLETED,
                    'is_signed' => true,
                    'data' => [$this->signatureId => \Tests\Helpers\SignatureFixtures::png()],
                ]);
            }
        };
        $this->signature = [$this->signatureId => \Tests\Helpers\SignatureFixtures::png()];
        $this->actingAsGuest();
    });

    it('does not count the signed response an earlier try stored a second time', function () {
        ($this->useSignedDocuments)(4);
        ($this->send)([$this->nameId => 'Dana'] + $this->signature, 1)->assertOk();
        $response = $this->keyForm->submissions()->latest('id')->first();
        expect($response->is_signed)->toBeTrue();

        // The allowance is now used up, by this very response.
        ($this->send)([$this->nameId => 'Dana'] + $this->signature, 2)->assertOk()
            ->assertJsonPath('submission_hash', $response->public_id)
            ->assertJsonPath('send_kept', true);

        expect($this->keyForm->submissions()->count())->toBe(5);
    });

    it('meters a signature that the repeat adds to the response its earlier try stored', function () {
        ($this->useSignedDocuments)(5);
        ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
        $response = $this->keyForm->submissions()->latest('id')->first();
        expect($response->is_signed)->toBeFalse();

        ($this->send)([$this->nameId => 'Dana'] + $this->signature, 2)
            ->assertStatus(403)
            ->assertJsonPath('code', 'signed_submissions');

        expect($response->fresh())
            ->is_signed->toBeFalse()
            ->data->not->toHaveKey($this->signatureId)
            ->and($this->keyForm->submissions()->count())->toBe(6);
    });

    it('still checks the storage a repeat adds to the response its earlier try stored', function () {
        ($this->send)([$this->nameId => 'Dana'], 1)->assertOk();
        $response = $this->keyForm->submissions()->sole();
        $workspace = $this->keyForm->workspace;
        $workspace->forceFill(['storage_used_bytes' => $workspace->max_storage_bytes])->save();

        ($this->send)([$this->nameId => 'Dana'] + $this->signature, 2)
            ->assertStatus(403)
            ->assertJsonPath('code', 'workspace_storage');

        expect($response->fresh())
            ->is_signed->toBeFalse()
            ->data->not->toHaveKey($this->signatureId);
    });
});

describe('a payment form', function () {
    beforeEach(function () {
        PaymentScenario::enable();
        Http::preventStrayRequests();
        Notification::fake();
        Event::fake([FormSubmitted::class, SubmissionAwaitingPayment::class]);
    });

    it('sends a repeated send to the same payment, never a second one', function () {
        $this->actingAsGuest();
        $scenario = PaymentScenario::create($this);
        $this->keyForm = $scenario->form;
        $answers = ['name' => 'דנה כהן', 'email' => 'dana@example.test', 'phone' => '+972501234567'];
        $this->actingAsGuest();

        $first = ($this->send)($answers, 1)->assertSuccessful()->assertJsonPath('payment.required', true);
        $repeat = ($this->send)(array_replace($answers, ['name' => 'דנה']), 2)->assertSuccessful()
            ->assertJsonPath('payment.required', true)
            ->assertJsonPath('send_kept', true);

        expect($repeat->json('payment.token'))->toBe($first->json('payment.token'))
            ->and(FormPayment::count())->toBe(1)
            ->and($scenario->form->submissions()->count())->toBe(1)
            ->and($scenario->form->submissions()->sole()->data['name'])->toBe('דנה כהן');
        Event::assertDispatchedTimes(SubmissionAwaitingPayment::class, 1);
        Event::assertNotDispatched(FormSubmitted::class);
    });
});
