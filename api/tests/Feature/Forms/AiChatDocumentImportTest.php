<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiAttachment;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;

/**
 * A whole form brought into the chat from a file.
 *
 * The owner's complaint this exists for: a long form sent to the chat came
 * back as "just the first page". The chat model now only asks for the import;
 * the document reader reads every page, in parts, and every question lands.
 */
beforeEach(function () {
    Storage::fake();
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_reading.max_parts' => 10,
    ]);
});

/**
 * @param  callable(int): list<array>  $pageQuestions  the questions printed on a page
 */
function chatImportJob(AiFormCompletion $completion, array $answer, callable $pageQuestions): GenerateAiFormChat
{
    return new class ($completion, $answer, $pageQuestions) extends GenerateAiFormChat {
        /** @var list<ScriptedCompleter> */
        public array $readers = [];

        public function __construct(AiFormCompletion $completion, private array $answer, private $pageQuestions)
        {
            parent::__construct($completion);
        }

        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return $this->answer;
        }

        protected function transcriptionPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            $factory = function (string $model): ScriptedCompleter {
                $completer = new ScriptedCompleter(function (ScriptedCompleter $call): array {
                    $pages = $call->attachmentAttribute('transcribe_pages') ?? '1-1';
                    [$from, $to] = array_map('intval', explode('-', $pages));
                    $blocks = array_merge(...array_map(fn (int $page) => ($this->pageQuestions)($page), range($from, $to)));
                    $answer = ['properties' => $blocks, 'clarifications' => []];

                    return $call->isContinuation() ? $answer : ['title' => 'טופס קליטת לקוח'] + $answer;
                }, $model);
                $this->readers[] = $completer;

                return $completer;
            };

            $prompt = parent::transcriptionPrompt($params, $attachments)->setCompleterFactory($factory);
            $prompt->setGptCompleter($factory('gpt-5.4'));

            return $prompt;
        }

        protected function generateLogic(array $properties): array
        {
            return [];
        }
    };
}

function chatImportWorkspace(User $user): Workspace
{
    return $user->workspaces()->first() ?? test()->createUserWorkspace($user);
}

function chatImportCompletion(User $user, int $pages, array $form = [], string $message = 'תבנה את הטופס מהקובץ'): AiFormCompletion
{
    // The worker runs in the product's locale, and the chat keeps only Hebrew
    // limitations. The base test case pins English for upstream assertions.
    app()->setLocale('he');

    $contents = DocumentFixtures::pdf($pages);
    $path = "ai-attachments/staging/{$user->id}/intake.pdf";
    Storage::put($path, $contents);

    return AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'status' => AiFormCompletion::STATUS_PENDING,
        'form_prompt' => $message,
        'ip' => '127.0.0.1',
        'context' => [
            'workspace_id' => chatImportWorkspace($user)->id,
            'form' => array_replace(['title' => 'טופס חדש', 'properties' => [], 'settings' => []], $form),
            'attachments' => [
                (new AiAttachment('att-1', 'intake.pdf', 'application/pdf', strlen($contents), $path))->toArray(),
            ],
        ],
    ]);
}

function chatImportAnswer(array $overrides = []): array
{
    return array_replace([
        'intent' => 'edit', 'summary' => 'מעתיקים את הטופס מהקובץ.', 'answer' => null, 'limitations' => [],
        'needs_conditional_logic' => false, 'operations' => [], 'form_title' => null,
        'settings_operations' => [], 'notification_operations' => [], 'form_operations' => [], 'follow_ups' => [],
        'document_import' => ['attachments' => [1], 'after_ref' => null],
    ], $overrides);
}

function pageQuestions(int $perPage): callable
{
    return fn (int $page) => array_map(fn (int $n) => [
        'type' => 'text',
        'core' => ['ref' => "page_{$page}_question_{$n}", 'name' => "שאלה {$n} בעמוד {$page}"],
    ], range(1, $perPage));
}

function completedChat(AiFormCompletion $completion): AiFormCompletion
{
    return $completion->fresh()->mergeCasts(['result' => 'array']);
}

it('brings every page of a long form into a blank form, in order', function () {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 6);

    $job = chatImportJob($completion, chatImportAnswer(), pageQuestions(2));
    $job->handle();
    $completion = completedChat($completion);

    $expected = [];
    foreach (range(1, 6) as $page) {
        $expected[] = "שאלה 1 בעמוד {$page}";
        $expected[] = "שאלה 2 בעמוד {$page}";
    }

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and(array_column($completion->result['properties'], 'name'))->toBe($expected)
        ->and($completion->result['form_title'])->toBe('טופס קליטת לקוח')
        ->and($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->result['document_import'])->toMatchArray([
            'imported' => 12, 'fields' => 12, 'over_limit' => false, 'pages_read' => null,
        ])
        ->and($completion->refund_reason)->toBeNull()
        ->and(count($job->readers))->toBeGreaterThan(1);
});

it('keeps an import that is over the plan and says so, instead of undoing all of it', function () {
    $user = $this->actingAsUser();
    $limit = PlanPolicy::workspaceLimit(chatImportWorkspace($user), 'fields_per_form');
    expect($limit)->toBeInt();
    $perPage = intdiv($limit, 6) + 2;

    $completion = chatImportCompletion($user, 6);
    chatImportJob($completion, chatImportAnswer(), pageQuestions($perPage))->handle();
    $completion = completedChat($completion);

    expect($completion->result['properties'])->toHaveCount($perPage * 6)
        ->and($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->result['execution']['reason_codes'] ?? [])->not->toContain('field_limit')
        ->and($completion->result['document_import'])->toMatchArray([
            'imported' => $perPage * 6, 'fields' => $perPage * 6, 'limit' => $limit, 'over_limit' => true,
        ]);
});

it('still holds the plan limit on a live form, on a turn that imports nothing', function () {
    $user = $this->actingAsUser();
    $limit = PlanPolicy::workspaceLimit(chatImportWorkspace($user), 'fields_per_form');
    $completion = chatImportCompletion($user, 1, ['visibility' => 'public']);

    chatImportJob($completion, chatImportAnswer([
        'document_import' => null,
        'operations' => array_map(fn (int $n) => [
            'action' => 'add', 'after_ref' => null,
            'block' => ['type' => 'text', 'core' => ['ref' => "q{$n}", 'name' => "שאלה {$n}"]],
        ], range(1, $limit + 1)),
    ]), pageQuestions(1))->handle();
    $completion = completedChat($completion);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result)->not->toHaveKey('document_import')
        ->and(array_unique(array_column($completion->result['outcomes'], 'reason')))->toBe(['field_limit']);
});

it('lets a draft grow past the plan limit, since only publishing is capped', function () {
    $user = $this->actingAsUser();
    $limit = PlanPolicy::workspaceLimit(chatImportWorkspace($user), 'fields_per_form');
    $completion = chatImportCompletion($user, 1, ['visibility' => 'draft']);

    chatImportJob($completion, chatImportAnswer([
        'document_import' => null,
        'operations' => array_map(fn (int $n) => [
            'action' => 'add', 'after_ref' => null,
            'block' => ['type' => 'text', 'core' => ['ref' => "q{$n}", 'name' => "שאלה {$n}"]],
        ], range(1, $limit + 1)),
    ]), pageQuestions(1))->handle();
    $completion = completedChat($completion);

    expect(count($completion->result['properties'] ?? []))->toBe($limit + 1)
        ->and(array_column($completion->result['outcomes'], 'reason'))->not->toContain('field_limit');
});

it('places the questions where the owner asked, and at the end when the place does not exist', function (?string $afterRef, array $expected) {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 1, [
        'title' => 'בקשת הצעת מחיר',
        'properties' => [
            ['id' => 'name-id', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'phone-id', 'type' => 'phone_number', 'name' => 'טלפון'],
        ],
    ]);

    chatImportJob($completion, chatImportAnswer([
        'document_import' => ['attachments' => [1], 'after_ref' => $afterRef],
    ]), pageQuestions(2))->handle();
    $completion = completedChat($completion);

    expect(array_column($completion->result['properties'], 'name'))->toBe($expected)
        ->and($completion->result['form_title'])->toBeNull();
})->with([
    'after the first block' => ['b1', ['שם מלא', 'שאלה 1 בעמוד 1', 'שאלה 2 בעמוד 1', 'טלפון']],
    'an anchor that is not there' => ['b7', ['שם מלא', 'טלפון', 'שאלה 1 בעמוד 1', 'שאלה 2 בעמוד 1']],
    'the end' => [null, ['שם מלא', 'טלפון', 'שאלה 1 בעמוד 1', 'שאלה 2 בעמוד 1']],
]);

it('tells the owner which pages were past the ceiling', function () {
    config(['services.openai.document_reading.max_pages' => 4]);
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 6);

    chatImportJob($completion, chatImportAnswer(), pageQuestions(1))->handle();
    $completion = completedChat($completion);

    expect(array_column($completion->result['properties'], 'name'))->toBe([
        'שאלה 1 בעמוד 1', 'שאלה 1 בעמוד 2', 'שאלה 1 בעמוד 3', 'שאלה 1 בעמוד 4',
    ])
        ->and($completion->result['limitations'])->toBe([
            trans('messages.ai_form_chat.import_page_limit', ['range' => '5–6', 'name' => 'intake.pdf', 'of' => 6, 'read' => 4, 'max' => 4]),
        ])
        ->and($completion->result['execution']['status'])->toBe('partial')
        ->and($completion->result['document_import'])->toMatchArray(['pages_read' => 4, 'pages_total' => 6]);
});

it('keeps the rest of the turn and says so when the file cannot be read', function () {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 1, [
        'properties' => [['id' => 'name-id', 'type' => 'text', 'name' => 'שם מלא']],
    ]);

    chatImportJob($completion, chatImportAnswer([
        'operations' => [['action' => 'update', 'ref' => 'b1', 'changed_keys' => ['name'], 'block' => ['type' => 'text', 'name' => 'שם פרטי']]],
    ]), fn () => throw new RuntimeException('provider down'))->handle();
    $completion = completedChat($completion);

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and(array_column($completion->result['properties'], 'name'))->toBe(['שם פרטי'])
        ->and($completion->result['limitations'])->toBe([trans('messages.ai_form_chat.import_failed')])
        ->and($completion->result['document_import'])->toMatchArray(['imported' => 0, 'over_limit' => false]);
});

it('does not empty the form it was asked to replace when the file cannot be read', function () {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 1, [
        'title' => 'בקשת הצעת מחיר',
        'properties' => [
            ['id' => 'name-id', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'phone-id', 'type' => 'phone_number', 'name' => 'טלפון'],
        ],
    ], 'תחליף את הטופס בקובץ');

    chatImportJob($completion, chatImportAnswer([
        'operations' => [['action' => 'delete', 'ref' => 'b1'], ['action' => 'delete', 'ref' => 'b2']],
    ]), fn () => throw new RuntimeException('provider down'))->handle();
    $completion = completedChat($completion);

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->result['changes'])->toBe([])
        ->and($completion->result['limitations'])->toBe([
            trans('messages.ai_form_chat.import_kept_blocks'),
            trans('messages.ai_form_chat.import_failed'),
        ])
        ->and($completion->refund_reason)->not->toBeNull();
});

it('replaces the section the owner named with the file, keeping what surrounds it', function () {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 1, [
        'title' => 'בקשת הצעת מחיר',
        'properties' => [
            ['id' => 'name-id', 'type' => 'text', 'name' => 'שם מלא'],
            ['id' => 'old-id', 'type' => 'text', 'name' => 'פרטי ההזמנה'],
            ['id' => 'phone-id', 'type' => 'phone_number', 'name' => 'טלפון'],
        ],
    ], 'תחליף את פרטי ההזמנה בשאלות מהקובץ');

    chatImportJob($completion, chatImportAnswer([
        'operations' => [['action' => 'delete', 'ref' => 'b2']],
        'document_import' => ['attachments' => [1], 'after_ref' => 'b2'],
    ]), pageQuestions(2))->handle();
    $completion = completedChat($completion);

    expect(array_column($completion->result['properties'], 'name'))
        ->toBe(['שם מלא', 'שאלה 1 בעמוד 1', 'שאלה 2 בעמוד 1', 'טלפון'])
        ->and($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->result['document_import'])->toMatchArray(['imported' => 2]);
});

it('refunds a turn whose import read nothing and changed nothing', function () {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 1);

    chatImportJob($completion, chatImportAnswer(), fn () => throw new RuntimeException('provider down'))->handle();
    $completion = completedChat($completion);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['limitations'])->toBe([trans('messages.ai_form_chat.import_failed')])
        ->and($completion->refund_reason)->not->toBeNull();
});

it('gives the reader the owner\'s message and none of the plan\'s field cap', function () {
    $user = $this->actingAsUser();
    $completion = chatImportCompletion($user, 1, [], 'תעתיק רק את החלק של הפרטים האישיים');

    $job = chatImportJob($completion, chatImportAnswer(), pageQuestions(1));
    $job->handle();

    $reader = collect($job->readers)->first(fn (ScriptedCompleter $call) => $call->calls > 0);

    expect($reader)->not->toBeNull()
        ->and($reader->userText())->toContain('תעתיק רק את החלק של הפרטים האישיים')
        ->and($reader->system . $reader->userText())->not->toContain('Size limit');
});
