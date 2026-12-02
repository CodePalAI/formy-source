<?php

/*
 * Queued work that carries a respondent's answers, a signer's or invitee's
 * name and address, or a signing or fill link is encrypted, so neither the
 * queue nor a failed job's row in failed_jobs keeps them readable. Only fake
 * data is used here.
 */

use App\Events\Forms\FormSubmitted;
use App\Events\Payments\SubmissionAwaitingPayment;
use App\Jobs\Form\ExportFormSubmissionsJob;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Jobs\Integrations\DeliverWebhookJob;
use App\Jobs\Marketing\SendMetaConversion;
use App\Listeners\Email\AnnounceFormLifecycle;
use App\Listeners\Forms\IssueMorningDocuments;
use App\Listeners\Forms\NotifyFormSubmission;
use App\Listeners\Formy\GenerateSubmissionPdfListener;
use App\Listeners\Signature\ApplySignatureSealListener;
use App\Mail\AnnualReport\AnnualReportInvitationMail;
use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Mail\Employees\EmployeeInvitationMail;
use App\Mail\Evidence\EvidenceCopyMail;
use App\Mail\Fireberry\FillLinkInvitationMail;
use App\Mail\Forms\ResumeLinkMail;
use App\Mail\Forms\SigningInvitationMail;
use App\Mail\Forms\SigningOutcomeMail;
use App\Models\AnnualReport\AnnualReportRequest;
use App\Models\BulkSend;
use App\Models\Forms\FillLink;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningIssuanceFailingNotification;
use Database\Factories\Evidence\EvidenceRequestFactory;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Contracts\Queue\ShouldBeEncrypted;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Encryption\Encrypter;
use Illuminate\Events\CallQueuedListener;
use Illuminate\Queue\CallQueuedHandler;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Facade;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;

const SEALED_LISTENERS = [
    NotifyFormSubmission::class,
    IssueMorningDocuments::class,
    GenerateSubmissionPdfListener::class,
    ApplySignatureSealListener::class,
];

beforeEach(function () {
    config([
        'queue.failed.driver' => 'database-uuids',
        'queue.failed.database' => config('database.default'),
        'queue.failed.table' => 'failed_jobs',
    ]);
    app()->forgetInstance('queue.failer');

    $this->user = $this->createUser();
    $this->form = $this->createForm($this->user, $this->createUserWorkspace($this->user));
    $this->fieldId = $this->form->properties[0]['id'] ?? 'fake_name_field';
    $this->secrets = [
        'name' => 'Fake Respondent Qv7Zx2',
        'email' => 'fake.respondent.qv7zx2@example.test',
        'id_number' => 'fake-id-000000018',
        'answer' => 'fake-answer-Qv7Zx2',
        'ip' => '203.0.113.77',
    ];
    $this->answers = [
        $this->fieldId => $this->secrets['name'],
        'fake_email_field' => $this->secrets['email'],
        'fake_id_field' => $this->secrets['id_number'],
        'fake_note_field' => $this->secrets['answer'],
    ];
});

/** Fixtures are built on the suite's queue; only the work under test goes to the database queue. */
function onDatabaseQueue(callable $push): void
{
    $previous = config('queue.default');
    config(['queue.default' => 'database']);
    try {
        $push();
    } finally {
        config(['queue.default' => $previous]);
    }
}

function fakeSubmittedEvent($test): FormSubmitted
{
    return new FormSubmitted($test->form, $test->answers, ['ip' => $test->secrets['ip']]);
}

function queueListenerThroughDispatcher(string $listener, FormSubmitted $event, string $method = 'handle'): void
{
    onDatabaseQueue(fn () => (fn () => $this->queueHandler($listener, $method, [$event]))->call(app('events')));
}

function queueMailToRespondent($test, $mailable): void
{
    onDatabaseQueue(fn () => Mail::to($test->secrets['email'], $test->secrets['name'])->queue($mailable));
}

function queuedCommand(array $payload): object
{
    return (fn () => $this->getCommand($payload['data']))->call(app(CallQueuedHandler::class));
}

function useAppKeys(string $key, array $previous): void
{
    config(['app.key' => $key, 'app.previous_keys' => $previous]);
    app()->forgetInstance('encrypter');
    Facade::clearResolvedInstance('encrypter');
}

function freshAppKey(): string
{
    return 'base64:'.base64_encode(Encrypter::generateKey(config('app.cipher')));
}

/** @return array{0: string, 1: list<string>} the class on the payload and the fake values it must hide */
function queueSealedWork(string $kind, $test): array
{
    $all = array_values($test->secrets);
    $recipient = [$test->secrets['email'], $test->secrets['name']];
    $token = 'fake-link-token-Hk4Wd9';

    switch ($kind) {
        case 'store submission':
            onDatabaseQueue(fn () => dispatch(new StoreFormSubmissionJob($test->form, $test->answers + [
                'fake_ip_field' => $test->secrets['ip'],
            ])));

            return [StoreFormSubmissionJob::class, $all];
        case 'webhook delivery':
            onDatabaseQueue(fn () => dispatch(new DeliverWebhookJob(
                $test->form,
                $test->answers,
                ['ip' => $test->secrets['ip']],
                false,
                1,
                (string) Str::uuid(),
            )));

            return [DeliverWebhookJob::class, $all];
        case 'submission export search':
            onDatabaseQueue(fn () => dispatch(new ExportFormSubmissionsJob(
                $test->form,
                [],
                [],
                (string) Str::uuid(),
                $test->user->id,
                'csv',
                $test->secrets['name'],
            )));

            return [ExportFormSubmissionsJob::class, [$test->secrets['name']]];
        case 'form lifecycle announcement':
            queueListenerThroughDispatcher(AnnounceFormLifecycle::class, fakeSubmittedEvent($test), 'submitted');

            return [AnnounceFormLifecycle::class, $all];
        case 'meta conversion':
            onDatabaseQueue(fn () => dispatch(new SendMetaConversion([
                'event_name' => 'Lead',
                'user_data' => [
                    'em' => [hash('sha256', $test->secrets['email'])],
                    'client_ip_address' => $test->secrets['ip'],
                ],
            ])));

            return [SendMetaConversion::class, [hash('sha256', $test->secrets['email']), $test->secrets['ip']]];
        case 'signing outcome mail':
            $submission = $test->form->submissions()->create(['data' => [], 'status' => 'completed']);
            queueMailToRespondent($test, new SigningOutcomeMail(
                $test->form,
                $submission,
                'declined',
                'he',
                $test->secrets['name'],
                $test->secrets['answer'],
            ));

            return [SigningOutcomeMail::class, [$test->secrets['name'], $test->secrets['email'], $test->secrets['answer']]];
        case 'signing invitation mail':
            $submission = $test->form->submissions()->create(['data' => [], 'status' => 'completed']);
            $participant = $submission->participants()->create([
                'revision' => 1,
                'routing_order' => 1,
                'action' => FormSigningStep::ACTION_SIGN,
                'status' => FormSubmissionParticipant::STATUS_PENDING,
                'email' => $test->secrets['email'],
            ]);
            queueMailToRespondent($test, new SigningInvitationMail(
                $participant,
                $test->form,
                'https://forms.example.test/signing/'.$token,
            ));

            return [SigningInvitationMail::class, [...$recipient, $token]];
        case 'bulk fill invitation mail':
            $bulk = BulkSend::query()->forceCreate(['workspace_id' => $test->form->workspace_id, 'form_id' => $test->form->id]);
            $row = $bulk->recipients()->create(['email' => $test->secrets['email']]);
            queueMailToRespondent($test, new BulkFillInvitationMail($row, $test->form, 'https://forms.example.test/f/'.$token));

            return [BulkFillInvitationMail::class, [...$recipient, $token]];
        case 'fill link invitation mail':
            $link = FillLink::query()->create([
                'form_id' => $test->form->id,
                'workspace_id' => $test->form->workspace_id,
                'token_hash' => FillLink::hashToken($token),
                'status' => FillLink::STATUS_SENT,
                'channel' => 'email',
                'is_test' => false,
                'expires_at' => now()->addDays(30),
            ]);
            queueMailToRespondent($test, new FillLinkInvitationMail(
                $link,
                'https://forms.example.test/l/'.$token,
                'Fake form',
                'Fake office',
            ));

            return [FillLinkInvitationMail::class, [...$recipient, $token]];
        case 'evidence copy mail':
            $request = EvidenceRequestFactory::new()->create([
                'workspace_id' => $test->form->workspace_id,
                'form_id' => $test->form->id,
            ]);
            queueMailToRespondent($test, new EvidenceCopyMail($request, 'https://forms.example.test/evidence/'.$token));

            return [EvidenceCopyMail::class, [...$recipient, $token]];
        case 'annual report invitation mail':
            $request = AnnualReportRequest::query()->forceCreate([
                'uuid' => (string) Str::uuid(),
                'workspace_id' => $test->form->workspace_id,
                'form_id' => $test->form->id,
                'token_hash' => hash('sha256', $token),
                'client_name' => $test->secrets['name'],
                'client_email' => $test->secrets['email'],
                'source_sha256' => str_repeat('0', 64),
                'source_byte_length' => 1,
                'source_page_count' => 1,
                'source_file_name' => 'fake.pdf',
                'attestation' => [],
            ]);
            queueMailToRespondent($test, new AnnualReportInvitationMail(
                $request,
                'https://forms.example.test/annual/'.$token,
                'Fake sender',
                'Fake office',
            ));

            return [AnnualReportInvitationMail::class, [...$recipient, $token]];
        case 'employee invitation mail':
            queueMailToRespondent($test, new EmployeeInvitationMail(
                'Fake subject',
                ['Fake paragraph'],
                'https://forms.example.test/portal/'.$token,
                'Fake org',
            ));

            return [EmployeeInvitationMail::class, [...$recipient, $token]];
        case 'morning issuance failing notification':
            $integration = FormIntegration::factory()->create(['form_id' => $test->form->id]);
            $issuance = MorningDocumentIssuance::factory()->create([
                'form_integration_id' => $integration->id,
                'workspace_id' => $test->form->workspace_id,
            ]);
            $reason = 'Morning refused client '.$test->secrets['name'];
            onDatabaseQueue(fn () => $test->user->notify(new MorningIssuanceFailingNotification($issuance, 'Fake form', $reason)));

            return [MorningIssuanceFailingNotification::class, [$test->secrets['name']]];
        default:
            queueListenerThroughDispatcher($kind, fakeSubmittedEvent($test));

            return [$kind, $all];
    }
}

function expectSealedPayload(string $raw, array $secrets): void
{
    $payload = json_decode($raw, true, flags: JSON_THROW_ON_ERROR);

    expect($payload['data']['command'])->not->toStartWith('O:');
    foreach ($secrets as $secret) {
        expect($raw)->not->toContain($secret)
            // The control: the value was really queued, only sealed.
            ->and(decrypt($payload['data']['command']))->toContain($secret);
    }
}

it('marks every queued class that carries submission data as encrypted', function (string $class) {
    expect(is_subclass_of($class, ShouldBeEncrypted::class))->toBeTrue();
})->with([
    StoreFormSubmissionJob::class,
    DeliverWebhookJob::class,
    ExportFormSubmissionsJob::class,
    SendMetaConversion::class,
    AnnounceFormLifecycle::class,
    ...SEALED_LISTENERS,
    SigningInvitationMail::class,
    SigningOutcomeMail::class,
    BulkFillInvitationMail::class,
    FillLinkInvitationMail::class,
    EvidenceCopyMail::class,
    AnnualReportInvitationMail::class,
    EmployeeInvitationMail::class,
    ResumeLinkMail::class,
    MorningIssuanceFailingNotification::class,
]);

it('keeps the queued payload and the failed_jobs row free of plaintext', function (string $kind) {
    [$class, $secrets] = queueSealedWork($kind, $this);

    $queued = DB::table('jobs')->sole();
    $payload = json_decode($queued->payload, true);
    expect($payload['displayName'])->toBe($class);
    expectSealedPayload($queued->payload, $secrets);

    // Past its last attempt, the worker fails the job without running it and
    // the database-uuids failer writes the row, as in production.
    DB::table('jobs')->update(['attempts' => 50]);
    Artisan::call('queue:work', [
        'connection' => 'database', '--queue' => $queued->queue,
        '--once' => true, '--sleep' => 0, '--force' => true,
    ]);

    expect(DB::table('jobs')->count())->toBe(0);
    $failed = DB::table('failed_jobs')->sole();
    expectSealedPayload($failed->payload, $secrets);
    foreach ($secrets as $secret) {
        expect($failed->exception)->not->toContain($secret);
    }
})->with([
    'store submission',
    'webhook delivery',
    'submission export search',
    'meta conversion',
    'form lifecycle announcement',
    ...SEALED_LISTENERS,
    'signing outcome mail',
    'signing invitation mail',
    'bulk fill invitation mail',
    'fill link invitation mail',
    'evidence copy mail',
    'annual report invitation mail',
    'employee invitation mail',
    'morning issuance failing notification',
]);

/** @return list<array{0: string, 1: string}> each registered listener as [class, method] */
function registeredListeners(string $event): array
{
    return collect(Event::getRawListeners()[$event] ?? [])
        ->map(function ($listener) use ($event) {
            if (is_string($listener)) {
                return array_pad(explode('@', $listener, 2), 2, 'handle');
            }
            if (is_array($listener) && is_string($listener[0] ?? null)) {
                return [$listener[0], $listener[1] ?? 'handle'];
            }

            // A closure runs inline; a queueable() one would carry the event
            // in a serialized closure, which this guard cannot vouch for.
            throw new LogicException("Unrecognised {$event} listener: ".get_debug_type($listener));
        })
        ->all();
}

it('encrypts every queued listener of an event that carries the answers', function (string $event) {
    $listeners = registeredListeners($event);
    expect($listeners)->not->toBeEmpty();

    $unsealed = collect($listeners)
        ->map(fn (array $listener) => $listener[0])
        ->filter(fn (string $class) => is_subclass_of($class, ShouldQueue::class))
        ->reject(fn (string $class) => is_subclass_of($class, ShouldBeEncrypted::class));

    expect($unsealed->values()->all())->toBe([]);
})->with([
    'FormSubmitted' => [FormSubmitted::class],
    'SubmissionAwaitingPayment' => [SubmissionAwaitingPayment::class],
]);

it('handles an old plaintext job and a new encrypted one alike during a rolling deploy', function () {
    $event = fakeSubmittedEvent($this);

    // As a node without this change queues it: the same job, unencrypted.
    [, $legacy] = (fn () => $this->createListenerAndJob(NotifyFormSubmission::class, 'handle', [$event]))
        ->call(app('events'));
    $legacy->shouldBeEncrypted = false;
    app('queue')->connection('database')->push($legacy);
    queueListenerThroughDispatcher(NotifyFormSubmission::class, $event);

    $payloads = DB::table('jobs')->orderBy('id')->pluck('payload')
        ->map(fn ($raw) => json_decode($raw, true))->all();
    expect($payloads)->toHaveCount(2)
        ->and($payloads[0]['data']['command'])->toStartWith('O:')
        ->and($payloads[1]['data']['command'])->not->toStartWith('O:');

    foreach ($payloads as $payload) {
        $command = queuedCommand($payload);
        expect($command)->toBeInstanceOf(CallQueuedListener::class)
            ->and($command->class)->toBe(NotifyFormSubmission::class)
            ->and($command->data[0]->data)->toBe($this->answers);
    }

    DB::table('jobs')->update(['attempts' => 50]);
    foreach ($payloads as $ignored) {
        Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--force' => true]);
    }
    expect(DB::table('jobs')->count())->toBe(0)
        ->and(DB::table('failed_jobs')->count())->toBe(2);
});

it('reads a job queued under a rotated key only while APP_PREVIOUS_KEYS keeps it', function () {
    $oldKey = freshAppKey();
    $newKey = freshAppKey();

    useAppKeys($oldKey, []);
    queueSealedWork('webhook delivery', $this);
    $payload = json_decode(DB::table('jobs')->value('payload'), true);

    useAppKeys($newKey, [$oldKey]);
    expect(queuedCommand($payload))->toBeInstanceOf(DeliverWebhookJob::class)
        ->and(queuedCommand($payload)->answers)->toBe($this->answers);

    // Rotated without the old key: the job fails, but its row is kept and
    // reads again once the old key is back (then queue:retry can run it).
    useAppKeys($newKey, []);
    expect(fn () => queuedCommand($payload))->toThrow(DecryptException::class);
    DB::table('jobs')->update(['attempts' => 50]);
    Artisan::call('queue:work', ['connection' => 'database', '--once' => true, '--sleep' => 0, '--force' => true]);
    $failed = DB::table('failed_jobs')->sole();
    expect($failed->payload)->not->toContain($this->secrets['name']);

    useAppKeys($newKey, [$oldKey]);
    expect(queuedCommand(json_decode($failed->payload, true))->answers)->toBe($this->answers);
});
