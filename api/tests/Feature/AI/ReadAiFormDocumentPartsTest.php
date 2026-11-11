<?php

use App\Jobs\Form\ReadAiFormDocument;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;

/**
 * An archive import reads a long document whole, says which pages it could
 * not read, and - when the whole form is more than the plan allows in one
 * form - says so with the count instead of failing without a reason.
 *
 * The model is scripted: one field per page it was asked to transcribe.
 */
beforeEach(function () {
    Storage::fake();
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_model' => 'gpt-5.4',
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_reading.max_pages' => 40,
        'services.openai.document_reading.max_parts' => 10,
        'services.openai.attachment_retention_days' => 0,
    ]);
});

/**
 * The job, with the model replaced by a script.
 */
function scriptedDocumentRead(AiFormCompletion $completion): ReadAiFormDocument
{
    return new class ($completion) extends ReadAiFormDocument {
        protected function readerPrompt(string $path, array $context): ReadFormDocumentPrompt
        {
            $answer = function (ScriptedCompleter $call) {
                $range = $call->attachmentAttribute('transcribe_pages');
                [$from, $to] = $range === null ? [1, 2] : array_map('intval', explode('-', $range));

                return [
                    'title' => $from === 1 ? 'טופס קליטה' : '',
                    'summary' => '',
                    'notes' => '',
                    'fields' => array_map(static fn (int $page) => [
                        'label' => "שאלה מעמוד {$page}",
                        'type' => 'text',
                        'required' => false,
                        'options' => [],
                        'help' => '',
                    ], range($from, $to)),
                ];
            };

            $prompt = parent::readerPrompt($path, $context);
            $prompt->setCompleterFactory(fn (string $model) => new ScriptedCompleter($answer, $model));
            $prompt->setGptCompleter(new ScriptedCompleter($answer));

            return $prompt;
        }
    };
}

function longDocumentRead(\App\Models\User $user, int $pages, array $context = []): AiFormCompletion
{
    $path = "ai-documents/{$user->id}/intake.pdf";
    Storage::put($path, DocumentFixtures::pdf($pages));

    return AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_DOCUMENT,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => 'intake.pdf',
        'ip' => '127.0.0.1',
        'context' => [
            'file_path' => $path,
            'mime_type' => 'application/pdf',
            'file_name' => 'intake.pdf',
        ] + $context,
    ]);
}

it('reads every page of a long document into the field list', function () {
    $user = $this->actingAsUser();
    $completion = longDocumentRead($user, 7);

    scriptedDocumentRead($completion)->handle();

    $result = json_decode($completion->fresh()->result, true);

    expect($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and(array_column($result['document']['fields'], 'label'))->toBe(array_map(fn ($page) => "שאלה מעמוד {$page}", range(1, 7)))
        ->and($result['form_prompt'])->toContain('שאלה מעמוד 7')
        ->and($result)->not->toHaveKey('import_report');
});

it('names the pages past the ceiling', function () {
    config(['services.openai.document_reading.max_pages' => 4]);
    $user = $this->actingAsUser();
    $completion = longDocumentRead($user, 6);

    scriptedDocumentRead($completion)->handle();

    $result = json_decode($completion->fresh()->result, true);

    expect($result['import_report'])->toMatchArray(['pages_total' => 6, 'pages_read' => 4])
        ->and($result['import_report']['missing'][0])->toMatchArray(['from' => 5, 'to' => 6, 'reason' => 'page_limit']);
});

it('imports every question as a draft, even past what the plan publishes', function () {
    // An imported form is a draft, and a draft saves at any length: the cap
    // applies when it goes public. Refusing it here used to throw away a form
    // the owner already has on paper.
    config()->set('plans.tiers.free.limits.fields_per_form', 5);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $completion = longDocumentRead($user, 7, ['import' => ['workspace_id' => $workspace->id]]);

    scriptedDocumentRead($completion)->handle();

    $fresh = $completion->fresh();
    $result = json_decode($fresh->result, true);
    $form = \App\Models\Forms\Form::find($fresh->form_id);

    expect($fresh->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($form)->not->toBeNull()
        ->and($form->visibility)->toBe('draft')
        ->and(count($result['document']['fields']))->toBe(7)
        ->and($result)->not->toHaveKey('import_refusal');

    $this->postJson(route('open.forms.bulk-import.status', $workspace->id), ['ids' => [$completion->id]])
        ->assertOk()
        ->assertJsonPath('documents.0.import_refusal', null);
});

it('hands the batch the pages an imported form is missing', function () {
    config(['services.openai.document_reading.max_pages' => 4]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $completion = longDocumentRead($user, 6, ['import' => ['workspace_id' => $workspace->id]]);

    scriptedDocumentRead($completion)->handle();

    $this->postJson(route('open.forms.bulk-import.status', $workspace->id), ['ids' => [$completion->id]])
        ->assertOk()
        ->assertJsonPath('documents.0.form.title', 'טופס קליטה')
        ->assertJsonPath('documents.0.import_report.pages_read', 4)
        ->assertJsonPath('documents.0.import_report.pages_total', 6);
});

it('outlives its own reading budget, and the queue outlives the job', function () {
    $job = new ReadAiFormDocument(new AiFormCompletion());

    expect($job->timeout)->toBeGreaterThanOrEqual(ReadFormDocumentPrompt::READING_BUDGET_SECONDS + 60)
        ->and($job->timeout)->toBeLessThan((int) config('queue.connections.database.retry_after'));
});
