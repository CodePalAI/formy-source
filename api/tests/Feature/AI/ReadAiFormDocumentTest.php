<?php

use App\Jobs\Form\ReadAiFormDocument;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachmentStore;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Storage;

/**
 * Reading a scan is charged before the model is called, so every way the read
 * can end has to either produce a form or give the charge back. The one that
 * did neither was a read the model answered with no fields in it: the schema
 * was satisfied, so nothing had failed, so nothing was refunded - and the
 * author got a heading with no fields under it, called it a failure, and
 * uploaded the same scan again.
 *
 * Which reads count as empty is `ReadFormDocumentPromptTest`. These are about
 * what the job does with the answer, and about the upload not outliving it.
 */
function documentRead(\App\Models\User $user, ?string $path): AiFormCompletion
{
    return AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => 'scan.pdf',
        'ip' => '127.0.0.1',
        'context' => [
            'file_path' => $path,
            'mime_type' => 'application/pdf',
            'file_name' => 'scan.pdf',
        ],
    ]);
}

it('refunds the read when the upload is no longer there to read', function () {
    Storage::fake();
    $user = $this->actingAsUser();

    PlanPolicy::assertCanGenerateAi($user);
    $completion = documentRead($user, 'ai-documents/gone.pdf');

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(1);

    (new ReadAiFormDocument($completion))->handle();

    expect($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and(PlanPolicy::aiGenerationsUsed($user))->toBe(0);
});

it('tells the author what to do rather than naming the internal failure', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $completion = documentRead($user, 'ai-documents/gone.pdf');

    (new ReadAiFormDocument($completion))->handle();

    // "Try a clearer photo, or describe the form in words instead" is the right
    // advice for a scan that could not be read, whatever the reason was.
    expect($completion->fresh()->error)->toBe(trans('messages.ai_form.document_failed'));
});

it('deletes the scan even when the read fails', function () {
    config(['services.openai.attachment_retention_days' => 0]);
    Storage::fake();
    $user = $this->actingAsUser();

    Storage::put('ai-documents/contract.pdf', 'not a real pdf');
    $completion = documentRead($user, 'ai-documents/contract.pdf');

    // The read cannot succeed on this, and the upload is someone's signed
    // paperwork - a failure is not a reason to keep holding it.
    (new ReadAiFormDocument($completion))->handle();

    expect($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and(Storage::exists('ai-documents/contract.pdf'))->toBeFalse();
});

it('retains the scan at job start when retention is enabled', function () {
    config(['filesystems.default' => 'local', 'services.openai.attachment_retention_days' => 30]);
    Storage::fake('local');
    $user = $this->actingAsUser();

    Storage::put('ai-documents/contract.pdf', 'not a real pdf');
    $completion = documentRead($user, 'ai-documents/contract.pdf');

    (new ReadAiFormDocument($completion))->handle();

    $completion->refresh();
    expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
        ->and($completion->attachments_expire_at)->not->toBeNull()
        ->and(AiAttachmentStore::isRetainedPath($completion->context['file_path']))->toBeTrue()
        ->and(Storage::exists($completion->context['file_path']))->toBeTrue()
        ->and(Storage::get($completion->context['file_path']))->toBe('not a real pdf');
});

it('refunds a read exactly once when the queue also reports it failed', function () {
    Storage::fake();
    $user = $this->actingAsUser();

    PlanPolicy::assertCanGenerateAi($user);
    $completion = documentRead($user, 'ai-documents/gone.pdf');

    $job = new ReadAiFormDocument($completion);
    $job->handle();
    // `handle()` swallows the exception, so Laravel would not normally call
    // this - but a timeout or a fatal reaches `failed()` directly, and the two
    // paths must not both give the charge back.
    $job->failed(new RuntimeException('worker died'));

    expect(PlanPolicy::aiGenerationsUsed($user))->toBe(0);
});

/*
| The import branch.
|
| A read that is part of an archive import builds the form itself, instead of
| handing the transcription back for a second, paid generation call. The rest of
| `handle()` cannot run in a test without calling the model, so these exercise
| that branch directly — it is the part with the decisions in it.
*/

function runImportBranch(ReadAiFormDocument $job, array $context, array $document): ?App\Models\Forms\Form
{
    $method = new ReflectionMethod($job, 'importedForm');

    return $method->invoke($job, $context, $document);
}

function scannedDocument(): array
{
    return [
        'title' => 'בקשה לקצבת ילדים',
        'summary' => 'טופס בקשה',
        'notes' => '',
        'fields' => [
            ['label' => 'שם מלא', 'type' => 'text', 'required' => true, 'options' => [], 'help' => ''],
        ],
    ];
}

it('builds no form for an ordinary single upload', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $completion = documentRead($user, 'ai-documents/scan.pdf');

    $form = runImportBranch(
        new ReadAiFormDocument($completion),
        $completion->context,
        scannedDocument()
    );

    // The single-document flow still goes the long way round: the author reads
    // the transcription and asks for a generation. Only a batch import skips
    // that, because at six hundred documents nobody is reviewing each one.
    expect($form)->toBeNull();
});

it('builds the form when the read was part of an import', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $completion = documentRead($user, 'ai-documents/scan.pdf');

    $context = $completion->context;
    $context['import'] = ['workspace_id' => $workspace->id];

    $form = runImportBranch(new ReadAiFormDocument($completion), $context, scannedDocument());

    expect($form)->not->toBeNull()
        ->and($form->title)->toBe('בקשה לקצבת ילדים')
        ->and($form->workspace_id)->toBe($workspace->id)
        ->and($form->visibility)->toBe('draft');
});

it('keeps a paid transcription when the form cannot be built', function () {
    Storage::fake();
    $user = $this->actingAsUser();
    $completion = documentRead($user, 'ai-documents/scan.pdf');

    $context = $completion->context;
    $context['import'] = ['workspace_id' => 999999];

    // The read succeeded and was charged for. Failing the whole job — and
    // refunding — because one form could not be saved would throw away work the
    // customer already paid for, so this reports a read with no form attached.
    expect(runImportBranch(new ReadAiFormDocument($completion), $context, scannedDocument()))
        ->toBeNull();
});
