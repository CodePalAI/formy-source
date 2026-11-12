<?php

use App\Jobs\Form\GenerateAiForm;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiAttachment;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;

/**
 * The job around a long document's reading: the author is told what could not
 * be read, and nothing times the reading out before its own budget does.
 */
beforeEach(function () {
    Storage::fake();
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_reading.max_parts' => 10,
    ]);
});

function importPartsJob(AiFormCompletion $completion): GenerateAiForm
{
    return new class ($completion) extends GenerateAiForm {
        protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            return parent::generationPrompt($params, $attachments)->setCompleterFactory(
                fn (string $model) => new ScriptedCompleter(function (ScriptedCompleter $call) {
                    [$from, $to] = array_map('intval', explode('-', $call->attachmentAttribute('transcribe_pages') ?? '1-1'));
                    $answer = [
                        'properties' => array_map(fn (int $page) => [
                            'type' => 'text',
                            'core' => ['ref' => "question_{$page}", 'name' => "שאלה מעמוד {$page}"],
                        ], range($from, $to)),
                        'clarifications' => [],
                    ];

                    return $call->isContinuation() ? $answer : ['title' => 'טופס קליטה'] + $answer;
                }, $model),
            );
        }

        protected function generateLogic(array $blocks): array
        {
            return [];
        }
    };
}

function importPartsCompletion(\App\Models\User $user, int $pages): AiFormCompletion
{
    $contents = DocumentFixtures::pdf($pages);
    $path = "ai-attachments/staging/{$user->id}/intake.pdf";
    Storage::put($path, $contents);

    return AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => '',
        'ip' => '127.0.0.1',
        'context' => ['attachments' => [
            (new AiAttachment('att-1', 'intake.pdf', 'application/pdf', strlen($contents), $path))->toArray(),
        ]],
    ]);
}

it('tells the author which pages were past the ceiling', function () {
    config(['services.openai.document_reading.max_pages' => 4]);
    $user = $this->actingAsUser();
    $completion = importPartsCompletion($user, 6);

    importPartsJob($completion)->handle();

    $completion = $completion->fresh()->mergeCasts(['result' => 'array']);

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and(array_column($completion->result['properties'], 'name'))->toBe(['שאלה מעמוד 1', 'שאלה מעמוד 2', 'שאלה מעמוד 3', 'שאלה מעמוד 4'])
        ->and($completion->result['import_report'])->toBe([
            'pages_total' => 6,
            'pages_read' => 4,
            'missing' => [
                ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 5, 'to' => 6, 'of' => 6, 'reason' => 'page_limit'],
            ],
            'lines' => [
                'The first 4 of 6 pages of "intake.pdf" were read. Up to 4 pages can be read at a time, so the questions on pages 5–6 were not added. Send those pages as a separate file to add them too.',
            ],
        ]);
});

it('says nothing about a document it read in full', function () {
    config(['services.openai.document_reading.max_pages' => 40]);
    $user = $this->actingAsUser();
    $completion = importPartsCompletion($user, 6);

    importPartsJob($completion)->handle();

    $result = $completion->fresh()->mergeCasts(['result' => 'array'])->result;

    expect($result['properties'])->toHaveCount(6)
        ->and($result)->not->toHaveKey('import_report');
});

it('outlives its own reading budget, and the queue outlives the job', function () {
    $job = new GenerateAiForm(new AiFormCompletion());

    // The logic pass and the save come after the reading.
    expect($job->timeout)->toBeGreaterThanOrEqual(GenerateFormPrompt::READING_BUDGET_SECONDS + 180)
        // Otherwise a second worker takes the job over mid-read, and - the job
        // being tried once - fails and refunds it under the first one's feet.
        ->and((int) config('queue.connections.redis.retry_after'))->toBeGreaterThan($job->timeout)
        ->and((int) config('queue.connections.database.retry_after'))->toBeGreaterThan($job->timeout);
});

/**
 * @param  callable(ScriptedCompleter): array  $script
 */
function importPartsJobWith(AiFormCompletion $completion, callable $script): GenerateAiForm
{
    return new class ($completion, $script) extends GenerateAiForm {
        public function __construct(AiFormCompletion $completion, private $script)
        {
            parent::__construct($completion);
        }

        protected function generationPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            return parent::generationPrompt($params, $attachments)->setCompleterFactory(
                fn (string $model) => new ScriptedCompleter($this->script, $model),
            );
        }

        protected function generateLogic(array $blocks): array
        {
            return [];
        }
    };
}

/**
 * B-H12, through the job the author's upload runs on: a dense page whose
 * answer is cut off is read on to its end, and a page the provider never
 * answers is named to the author in Hebrew instead of disappearing.
 */
it('imports a dense page whole, and names in Hebrew the page that never answered', function () {
    config(['services.openai.document_reading.max_pages' => 40]);
    app()->setLocale('he');
    $user = $this->actingAsUser();
    $completion = importPartsCompletion($user, 6);

    importPartsJobWith($completion, function (ScriptedCompleter $call) {
        [$page] = array_map('intval', explode('-', $call->attachmentAttribute('transcribe_pages') ?? '1-1'));

        if ($page === 5) {
            $call->timeOut();
        }

        $questions = $page === 4
            ? array_map(fn (int $number) => [
                'type' => 'select',
                'core' => ['ref' => "health_{$number}", 'name' => "האם אובחנת במחלה {$number}?"],
                'select' => ['options' => [['name' => 'כן', 'id' => 'כן'], ['name' => 'לא', 'id' => 'לא']]],
            ], range(1, 20))
            : [['type' => 'text', 'core' => ['ref' => "question_{$page}", 'name' => "שאלה מעמוד {$page}"]]];
        $resumed = str_contains($call->userText(), '<already_transcribed>');
        $answer = ['properties' => $resumed ? array_slice($questions, 11) : $questions, 'clarifications' => []];
        $answer = $call->isContinuation() ? $answer : ['title' => 'טופס קליטה'] + $answer;

        // Page 4's first answer runs out of tokens inside its twelfth question.
        if ($page === 4 && ! $resumed) {
            $call->cutOffAfter(mb_strpos(json_encode($answer, JSON_UNESCAPED_UNICODE), '"health_12"'));
        }

        return $answer;
    })->handle();

    $result = $completion->fresh()->mergeCasts(['result' => 'array'])->result;

    expect($completion->fresh()->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and(array_column($result['properties'], 'name'))->toBe([
            'שאלה מעמוד 1',
            'שאלה מעמוד 2',
            'שאלה מעמוד 3',
            ...array_map(fn (int $number) => "האם אובחנת במחלה {$number}?", range(1, 20)),
            'שאלה מעמוד 6',
        ])
        ->and($result['import_report'])->toBe([
            'pages_total' => 6,
            'pages_read' => 5,
            'missing' => [
                ['attachment' => 1, 'name' => 'intake.pdf', 'kind' => 'page', 'from' => 5, 'to' => 5, 'of' => 6, 'reason' => 'failed'],
            ],
            'lines' => [
                'עמוד 5 בקובץ "intake.pdf" לא נקרא, ולכן השאלות שבו לא נוספו. אפשר לשלוח את הקובץ שוב ולבקש להוסיף רק את העמוד הזה.',
            ],
        ]);
});
