<?php

use App\Jobs\Form\ReadAiFormDocument;
use App\Jobs\Studio\RunStudioChatTurn;
use App\Models\AdminAuditLog;
use App\Models\AI\AiUsageEvent;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Studio\StudioChatMessage;
use App\Models\Studio\StudioConversation;
use App\Models\Studio\StudioGeneratedForm;
use App\Models\Studio\StudioRun;
use App\Models\Studio\StudioRunItem;
use App\Models\Studio\StudioTemplate;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\AI\Prompts\Studio\DescribeQuickTemplatePrompt;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Studio\StudioChat;
use App\Service\Studio\StudioTemplateDescriber;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Pipeline\Pipeline;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Helpers\StudioFakes;
use Tests\Support\EnterpriseFixtures;

/**
 * Document Studio under an enterprise contract, over its real routes: a
 * question, a change request, a template description, a new-form message and
 * a document made an online form are each charged to the organisation's AI
 * pool once, at the quote's weight. The model calls that work a request are
 * free, and so is a turn the model never answered: one answered by code, one
 * that failed on our side, one cancelled before it ran. Studio without a
 * contract writes nothing to the pool.
 *
 * The docs engine and the model are scripted as in tests/Feature/Studio.
 */
beforeEach(function () {
    Storage::fake();
    Mail::fake();
    StudioFakes::configure();
    StudioFakes::engine([
        'inspect' => fn (Request $request) => StudioFakes::inspect(['text' => esmText((string) $request['filename'])]),
        'generate' => fn () => [
            'engine_version' => '0.1.0',
            'docx_b64' => base64_encode(DocumentFixtures::docx('טופס חדש')),
            'pdf_b64' => base64_encode(DocumentFixtures::pdf(1)),
            'page_count' => 1,
            'previews' => [['page' => 1, 'png_b64' => base64_encode(StudioFakes::png())]],
        ],
    ]);

    // A member of a workspace the organisation's contract covers. Studio
    // comes with the contract's document_studio feature, not a grant.
    $this->customer = EnterpriseFixtures::customer();
    $this->contract = EnterpriseFixtures::activeContract($this->customer);
    $this->workspace = $this->createUserWorkspace($this->createUser());
    EnterpriseFixtures::link($this->customer, $this->workspace);
    $this->member = $this->createUser();
    EnterpriseFixtures::addMember($this->workspace, $this->member, 'user');
    $this->actingAsUser($this->member);

    $this->understood = [];
    $this->edits = [];
    $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
        return match (true) {
            StudioFakes::isUnderstand($call) => array_shift($this->understood) ?? throw new RuntimeException('no scripted understanding'),
            StudioFakes::isPlan($call) => StudioFakes::planAnswer(),
            isset($call->schema['properties']['ops']) => array_shift($this->edits) ?? throw new RuntimeException('no scripted edit'),
            isset($call->schema['properties']['spec']) => esmFormSpec(),
            isset($call->schema['properties']['org_name_he']) => esmDescribed(['org_name_he' => 'עיריית הדוגמה']),
            default => StudioFakes::disambiguate($call),
        };
    });

    esmLibrary();
});

/** The text the engine reads in a library document, by its file name. */
function esmText(string $filename): string
{
    return str_starts_with($filename, 'b')
        ? 'מהמוסד לביטוח לאומי נמסר. פנו אלינו בוואטסאפ 050-1234567.'
        : "המוסד לביטוח לאומי\nטופס בקשה. יש להגיש למוסד לביטוח לאומי עד סוף החודש.\nאני נותן בזה את הסכמתי למוסד לביטוח לאומי לקבל מידע רפואי.\nאם המוסד יפקיד את הכסף לחשבון הבנק.\nפקס: 02-6709000";
}

/** Two forms in the acting workspace's library: a.pdf and b.pdf. */
function esmLibrary(): void
{
    $test = test();

    // Page counts kept apart: the library refuses a second copy of the same file.
    foreach (['a' => 1, 'b' => 3] as $name => $pages) {
        $test->{$name} = $test->post(route('studio.documents.store', $test->workspace), [
            'files' => [UploadedFile::fake()->createWithContent("{$name}.pdf", DocumentFixtures::pdf($pages))],
            'paths' => ["כללי/{$name}.pdf"],
        ], ['Accept' => 'application/json'])->json('accepted.0.document.id');

        expect($test->{$name})->toBeString();
    }
}

/**
 * The contract's AI ledger, oldest first.
 *
 * @return list<array{0: string, 1: int, 2: string, 3: ?string}> operation, units, status, refund reason
 */
function esmLedger(): array
{
    return EnterpriseUsageLedgerEntry::query()
        ->where('enterprise_contract_id', test()->contract->id)
        ->where('metric', 'ai_units')
        ->orderBy('id')
        ->get()
        ->map(fn (EnterpriseUsageLedgerEntry $entry) => [$entry->operation, (int) $entry->units, $entry->status, $entry->refund_reason])
        ->all();
}

/** The pool's counter for the current period. */
function esmUsed(): int
{
    return (int) app(EnterpriseAiQuota::class)->snapshot(test()->contract->fresh())['used'];
}

function esmExpectPool(array $rows, int $used): void
{
    expect(esmLedger())->toBe($rows)
        ->and(esmUsed())->toBe($used);
}

/** A chat message, worked through (the queue is sync), and its turn as the client reads it. */
function esmAsk(string $message): array
{
    $response = test()->postJson(route('studio.chat.store', test()->workspace), ['message' => $message])->assertStatus(202);

    return test()->getJson(route('studio.chat.turns.show', [test()->workspace, $response->json('turn.id')]))->assertOk()->json('turn')
        + ['conversation_id' => $response->json('conversation_id')];
}

/** The model's reading of "which forms mention a fax?". */
function esmFaxQuestion(): array
{
    return StudioFakes::understood('question', ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])]);
}

/** The model's reading of "replace 02-6709000 with *7070": a change code plans alone. */
function esmPhoneChange(): array
{
    return StudioFakes::understood('change', [
        'search' => [['kind' => 'phrase'] + StudioFakes::phrase('02-6709000', 'none', true)],
        'ops' => [['op' => 'replace_text', 'find' => ['02-6709000'], 'new_text' => '*7070', 'scope' => null]],
        'scope' => ['target' => 'library', 'query' => null],
    ]);
}

function esmRequestChange(): TestResponse
{
    return test()->postJson(route('studio.runs.store', test()->workspace), [
        'instruction' => 'שנו את המוסד לביטוח לאומי להביטוח הלאומי',
        'document_ids' => [test()->a, test()->b],
    ]);
}

function esmMatch(string $id, string $kind, string $text, string $before, string $after, bool $needsDecision = false): array
{
    return [
        'occurrence_id' => $id, 'rule_id' => 'r1', 'kind' => $kind, 'variant' => $text, 'text' => $text,
        'replacement' => null, 'needs_decision' => $needsDecision, 'page' => 1, 'bbox' => [300, 40, 500, 60],
        'line_break' => false, 'context' => ['before' => $before, 'match' => $text, 'after' => $after], 'hints' => [],
    ];
}

function esmDescribe(string $text): TestResponse
{
    return test()->postJson(route('studio.templates.quick.describe', test()->workspace), ['text' => $text, 'fields' => []]);
}

/** The describer's answer: every field, null unless given. */
function esmDescribed(array $fields): array
{
    return $fields + array_fill_keys(array_keys(DescribeQuickTemplatePrompt::schema()['properties']), null);
}

/** The acting workspace's default template, made once. */
function esmTemplate(): StudioTemplate
{
    Artisan::call('studio:template', ['workspace' => test()->workspace->id]);

    return StudioTemplate::forWorkspace(test()->workspace)->firstOrFail();
}

function esmGenerate(array $fields): TestResponse
{
    return test()->postJson(route('studio.generate', test()->workspace), ['template_id' => test()->template->id] + $fields);
}

function esmFirstMessage(?string $turnId = null): TestResponse
{
    return esmGenerate(['messages' => [['role' => 'user', 'content' => 'טופס בקשה לאישור עבודה נוספת']], 'turn_id' => $turnId ?? (string) Str::uuid()]);
}

function esmFollowUp(string $formId, ?string $turnId = null): TestResponse
{
    return esmGenerate([
        'generated_form_id' => $formId,
        'messages' => [
            ['role' => 'user', 'content' => 'טופס בקשה לאישור עבודה נוספת'],
            ['role' => 'assistant', 'content' => 'הכנתי'],
            ['role' => 'user', 'content' => 'הוסיפו סעיף פרטי בנק'],
        ],
        'turn_id' => $turnId ?? (string) Str::uuid(),
        'base_revision' => 1,
    ]);
}

/** The model's first answer in the new-form chat: a whole form. */
function esmFormSpec(): array
{
    return [
        'reply_he' => 'הכנתי טופס בקשה לעבודה נוספת עם פרטי העובד והחתימות.',
        'spec' => [
            'title' => 'בקשה לאישור עבודה נוספת',
            'to' => 'אגף משאבי אנוש',
            'from' => null,
            'intro' => null,
            'sections' => [[
                'n' => 1,
                'title' => 'פרטי העובד',
                'rows' => [[
                    ['type' => 'text', 'label' => 'שם משפחה', 'options' => [], 'check_digit' => null, 'width' => null],
                    ['type' => 'id_number', 'label' => 'מספר זהות', 'options' => [], 'check_digit' => true, 'width' => null],
                ]],
            ]],
            'declaration' => null,
            'signatures' => [['role' => 'המבקש']],
            'form_code' => '9001',
            'version_label' => '10.2026',
        ],
    ];
}

/** The model's answer to a follow-up: add a bank details section. */
function esmBankSection(): array
{
    return ['question_he' => null, 'ops' => [[
        'op' => 'add_section', 'section' => null, 'field' => null, 'after' => 's1', 'same_row' => null, 'title' => 'פרטי בנק',
        'rows' => [[['type' => 'text', 'label' => 'שם הבנק', 'options' => [], 'check_digit' => null, 'width' => null]]],
        'new_field' => null, 'changes' => null, 'key' => null, 'value' => null, 'roles' => null,
    ]]];
}

/** The document reader, with the model replaced by a script: one question per page it is asked to read. */
function esmScriptedRead(AiFormCompletion $completion): ReadAiFormDocument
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

/**
 * Upload a document of `$pages` pages, ask Studio to make it an online form,
 * and work the read job the way the queue does: through its middleware,
 * which is where its model calls meet the contract's charge.
 */
function esmImportForm(string $name, int $pages): AiFormCompletion
{
    $test = test();
    $id = $test->post(route('studio.documents.store', $test->workspace), [
        'files' => [UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($pages))],
    ], ['Accept' => 'application/json'])->assertJsonPath('accepted.0.filename', $name)->json('accepted.0.document.id');

    $completion = AiFormCompletion::query()->findOrFail(
        $test->postJson(route('studio.documents.import-form', [$test->workspace, $id]))->assertStatus(202)->json('completion_id'),
    );

    $job = esmScriptedRead($completion);
    app(Pipeline::class)->send($job)->through($job->middleware())->then(fn (ReadAiFormDocument $job) => $job->handle());

    $completion->refresh();
    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED);

    return $completion;
}

function esmReadsDocuments(): void
{
    Queue::fake([ReadAiFormDocument::class]);
    config([
        'services.openai.api_key' => 'test-key',
        'services.openai.document_model' => 'gpt-5.4',
        'services.openai.document_reading.qpdf_binary' => '',
        'services.openai.document_reading.max_pages' => 40,
        'services.openai.document_reading.max_parts' => 10,
        'services.openai.attachment_retention_days' => 0,
    ]);
}

function esmDescribesTemplates(): void
{
    // Offered: switched on and a model configured (both off by default).
    config(['services.openai.api_key' => 'sk-test']);
    StudioTemplateDescriber::switchTo(true, 'test');
}

/** Every Studio request that asks the model, each refused for `$reason`. */
function esmExpectAiRefused(string $reason, ?string $generatedFormId = null): void
{
    $test = test();
    $workspace = $test->workspace;

    $responses = [
        'chat' => $test->postJson(route('studio.chat.store', $workspace), ['message' => 'אילו טפסים מזכירים פקס?']),
        'change request' => esmRequestChange(),
        'describe' => esmDescribe('עיריית הדוגמה'),
        'new form' => esmFirstMessage(),
        'document import' => $test->postJson(route('studio.documents.import-form', [$workspace, $test->a])),
    ];
    if ($generatedFormId !== null) {
        $responses['new form follow-up'] = esmFollowUp($generatedFormId);
    }

    foreach ($responses as $request => $response) {
        expect([$request => [$response->status(), $response->json('code'), $response->json('context.reason')]])
            ->toBe([$request => [403, 'enterprise_ai_quota', $reason]]);
    }
    Queue::assertNotPushed(ReadAiFormDocument::class);
}

/** Everything in Studio that never asks the model, each answered. */
function esmUseStudioWithoutAi(): void
{
    $test = test();
    $workspace = $test->workspace;

    $test->postJson(route('studio.query', $workspace), ['query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('פקס') + ['not' => null]]])])
        ->assertOk()
        ->assertJsonPath('kind', 'question');
    $test->getJson(route('studio.documents.index', $workspace))->assertOk();
    $test->getJson(route('studio.documents.show', [$workspace, $test->a]))->assertOk();
    $test->getJson(route('studio.documents.download', [$workspace, $test->a, 1]))->assertOk();
    $export = $test->postJson(route('studio.exports.store', $workspace), ['document_ids' => [$test->a, $test->b]])->assertStatus(202)->json('export');
    $test->getJson(route('studio.exports.show', [$workspace, $export['id']]))->assertOk();
    $test->postJson(route('studio.exports.list', $workspace), ['document_ids' => [$test->a, $test->b], 'title_he' => 'טפסים'])->assertCreated();
}

describe('the library chat', function () {
    it('charges a question the model reads 1, to the member who asked it', function () {
        $this->understood[] = esmFaxQuestion();

        $turn = esmAsk('אילו טפסים מזכירים פקס?');

        expect($turn['status'])->toBe('done')
            ->and($turn['result']['kind'])->toBe('question')
            ->and(count($this->calls))->toBe(1);
        esmExpectPool([['studio_chat', 1, 'charged', null]], 1);
        expect(EnterpriseUsageLedgerEntry::query()->sole()->only(['workspace_id', 'user_id', 'idempotency_key', 'source_type', 'source_id']))->toBe([
            'workspace_id' => $this->workspace->id,
            'user_id' => $this->member->id,
            'idempotency_key' => 'studio_chat:' . $turn['id'],
            'source_type' => 'studio_chat_turn',
            'source_id' => $turn['id'],
        ]);
    });

    it('gives back a turn code answered without the model', function () {
        $turn = esmAsk('מה אתה יודע לעשות?');

        expect($turn['status'])->toBe('done')
            ->and($turn['result']['kind'])->toBe('clarify')
            ->and(count($this->calls))->toBe(0);
        esmExpectPool([['studio_chat', 1, 'refunded', 'no_model']], 0);
    });

    it('charges a change asked in the chat once: the question pays for the run it plans, and working the run adds nothing', function () {
        $this->understood[] = esmPhoneChange();

        $turn = esmAsk('החליפו את 02-6709000 ב-*7070');
        $runId = $turn['result']['run']['id'];

        expect($turn['result']['kind'])->toBe('change')
            ->and(StudioRun::query()->findOrFail($runId)->plan_status)->toBe('ready');
        esmExpectPool([['studio_chat', 1, 'charged', null]], 1);

        $this->postJson(route('studio.runs.preview', [$this->workspace, $runId]), ['document_ids' => [$this->a]])->assertStatus(202);
        $this->postJson(route('studio.runs.start', [$this->workspace, $runId]))->assertStatus(202);

        esmExpectPool([['studio_chat', 1, 'charged', null]], 1);
    });

    it('gives back a turn the model failed', function () {
        $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('model down'));

        $turn = esmAsk('אילו טפסים מזכירים פקס?');

        expect($turn['status'])->toBe('failed');
        esmExpectPool([['studio_chat', 1, 'refunded', 'failed']], 0);
    });

    it('gives back a turn whose worker died', function () {
        Queue::fake([RunStudioChatTurn::class]);
        $turnId = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'אילו טפסים מזכירים פקס?'])->assertStatus(202)->json('turn.id');
        esmExpectPool([['studio_chat', 1, 'charged', null]], 1);

        (new RunStudioChatTurn($turnId))->failed(new RuntimeException('worker lost'));

        expect(StudioChatMessage::query()->findOrFail($turnId)->status)->toBe('failed');
        esmExpectPool([['studio_chat', 1, 'refunded', 'failed']], 0);
    });

    it('gives back a turn cancelled before it ran', function () {
        Queue::fake([RunStudioChatTurn::class]);
        $turnId = $this->postJson(route('studio.chat.store', $this->workspace), ['message' => 'אילו טפסים מזכירים פקס?'])->assertStatus(202)->json('turn.id');

        $this->postJson(route('studio.chat.turns.cancel', [$this->workspace, $turnId]))->assertOk()->assertJsonPath('turn.status', 'cancelled');
        app(StudioChat::class)->process($turnId);

        expect(count($this->calls))->toBe(0);
        esmExpectPool([['studio_chat', 1, 'refunded', 'cancelled']], 0);
    });

    // The quote refunds failures on Formy's side. A turn the person cancels
    // once the model has been asked was answered at Formy's cost, so it stays
    // charged, as the first message of a new-form chat does when abandoned.
    it('keeps a turn cancelled while the model was answering it charged', function () {
        $this->understood[] = esmFaxQuestion();
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
            // "ביטול" pressed while the model is answering.
            app(StudioChat::class)->cancel(StudioChatMessage::query()->where('role', StudioChatMessage::ROLE_ASSISTANT)->latest('created_at')->firstOrFail());

            return array_shift($this->understood);
        });

        $turn = esmAsk('אילו טפסים מזכירים פקס?');

        expect($turn['status'])->toBe('cancelled')
            ->and(count($this->calls))->toBe(1);
        esmExpectPool([['studio_chat', 1, 'charged', null]], 1);
    });
});

describe('change requests', function () {
    beforeEach(function () {
        StudioFakes::btlProfile($this->workspace);
        StudioFakes::engine([
            'match' => fn (Request $request) => ['engine_version' => '0.1.0', 'matches' => str_starts_with((string) $request['filename'], 'b')
                ? [esmMatch('b1', 'name', 'מהמוסד לביטוח לאומי', '', 'נמסר')]
                : [
                    esmMatch('a1', 'name', 'המוסד לביטוח לאומי', '', 'טופס בקשה'),
                    esmMatch('a2', 'name', 'למוסד לביטוח לאומי', 'יש להגיש', 'עד סוף החודש'),
                    esmMatch('a3', 'name', 'למוסד לביטוח לאומי', 'אני נותן בזה את הסכמתי', 'לקבל מידע רפואי'),
                    esmMatch('a4', 'ambiguous', 'המוסד', 'אם', 'יפקיד את הכסף לחשבון הבנק', true),
                ]],
            'apply' => fn (Request $request) => str_starts_with((string) $request['filename'], 'b')
                ? ['engine_version' => '0.1.0', 'changed' => true, 'ops' => [],
                    'qa' => ['grade' => 'red', 'checks' => [['id' => 'raster', 'ok' => false, 'detail' => 'pixels', 'detail_he' => 'שינוי מחוץ לאזור העריכה']], 'reasons_he' => ['שינוי מחוץ לאזור העריכה']],
                    'previews' => []]
                : [
                    'engine_version' => '0.1.0',
                    'changed' => true,
                    'ops' => [['op_id' => 'op1', 'occurrence_id' => 'a1', 'rule_id' => 'r1', 'type' => 'replace_text', 'page' => 1,
                        'bbox' => [300, 40, 500, 60], 'before' => 'המוסד לביטוח לאומי', 'after' => 'הביטוח הלאומי', 'method' => 'embedded_font']],
                    'skipped' => [],
                    'qa' => ['grade' => 'green', 'checks' => [], 'reasons_he' => []],
                    'previews' => [['page' => 1, 'bbox' => [0, 0, 600, 200], 'before_b64' => base64_encode(StudioFakes::png()), 'after_b64' => base64_encode(StudioFakes::png())]],
                    'output_b64' => base64_encode('%PDF-1.7 edited'),
                    'output_format' => 'pdf',
                ],
        ]);
    });

    it('charges a change request 1 when it is made, and nothing for the model calls that compile, plan, preview, start, retry and approve it', function () {
        $runId = esmRequestChange()->assertCreated()->assertJsonPath('run.plan_status', 'ready')->json('run.id');
        $compiled = count($this->calls);

        $charged = [['studio_run', 1, 'charged', null]];
        esmExpectPool($charged, 1);
        expect($compiled)->toBeGreaterThan(0)
            ->and(EnterpriseUsageLedgerEntry::query()->sole()->only(['workspace_id', 'user_id', 'idempotency_key', 'source_type', 'source_id']))->toBe([
                'workspace_id' => $this->workspace->id,
                'user_id' => $this->member->id,
                'idempotency_key' => 'studio_run:' . $runId,
                'source_type' => 'studio_run',
                'source_id' => $runId,
            ]);

        $workspace = $this->workspace;
        $this->patchJson(route('studio.runs.plan', [$workspace, $runId]), [
            'rules' => [['id' => 'r1', 'ambiguous' => [['pattern' => 'המוסד', 'decision' => 'ai']]]],
        ])->assertOk();
        $this->patchJson(route('studio.runs.plan', [$workspace, $runId]), ['answers' => ['legal_contexts' => 'replace']])->assertOk();
        $this->getJson(route('studio.runs.occurrences', [$workspace, $runId]))->assertOk();
        $this->postJson(route('studio.runs.preview', [$workspace, $runId]), ['document_ids' => [$this->a]])->assertStatus(202);
        $this->postJson(route('studio.runs.start', [$workspace, $runId]), ['answers' => ['legal_contexts' => 'review']])->assertStatus(202);
        $this->postJson(route('studio.runs.retry-failed', [$workspace, $runId]))->assertStatus(202);
        $item = StudioRunItem::query()->where('run_id', $runId)->where('document_id', $this->a)->where('is_preview', false)->firstOrFail();
        $this->postJson(route('studio.runs.items.approve', [$workspace, $runId, $item->id]))->assertOk();
        $this->postJson(route('studio.runs.approve-green', [$workspace, $runId]))->assertOk();
        $this->postJson(route('studio.runs.rollback', [$workspace, $runId]))->assertOk();

        // The model was asked again along the way, and none of it was charged.
        expect(count($this->calls))->toBeGreaterThan($compiled);
        esmExpectPool($charged, 1);
    });

    it('gives a change request back when its plan fails to compile', function () {
        $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('model down'));

        esmRequestChange()->assertCreated()->assertJsonPath('run.plan_status', 'failed');

        esmExpectPool([['studio_run', 1, 'refunded', 'plan_failed']], 0);
    });
});

describe('describing a template in words', function () {
    beforeEach(function () {
        esmDescribesTemplates();
    });

    it('charges 1 for words the model reads', function () {
        esmDescribe('עיריית הדוגמה')->assertOk()->assertJsonPath('fields.org_name_he', 'עיריית הדוגמה');

        esmExpectPool([['studio_describe', 1, 'charged', null]], 1);
        $entry = EnterpriseUsageLedgerEntry::query()->sole();
        expect($entry->only(['workspace_id', 'user_id', 'source_type']))->toBe([
            'workspace_id' => $this->workspace->id,
            'user_id' => $this->member->id,
            'source_type' => 'studio_template_describe',
        ])->and($entry->idempotency_key)->toStartWith('studio_describe:');
    });

    it('charges nothing when there are no words to read', function () {
        esmDescribe('')->assertOk()->assertJsonPath('fields', []);
        esmDescribe('  ?! ')->assertOk()->assertJsonPath('fields', []);

        expect(count($this->calls))->toBe(0);
        esmExpectPool([], 0);
    });

    it('gives back a reading the model failed, or a model it could not reach', function () {
        StudioFakes::llm(fn () => throw new RuntimeException('model down'));
        esmDescribe('עיריית הדוגמה')->assertStatus(503);

        app()->instance(\App\Service\Studio\StudioCompleterFactory::class, new class () extends \App\Service\Studio\StudioCompleterFactory {
            public function make(string $model): \App\Service\OpenAi\GptCompleter
            {
                throw new TypeError('no API key');
            }
        });
        esmDescribe('עיריית הדוגמה')->assertStatus(503);

        esmExpectPool([['studio_describe', 1, 'refunded', 'model_failed'], ['studio_describe', 1, 'refunded', 'model_failed']], 0);
    });
});

describe('the new-form chat', function () {
    beforeEach(function () {
        StudioFakes::btlProfile($this->workspace);
        $this->template = esmTemplate();
    });

    it('charges 3 for the message that makes a form and 1 for each message after it', function () {
        $turnId = (string) Str::uuid();
        $id = esmFirstMessage($turnId)->assertOk()->assertJsonPath('status', 'ready')->json('generated_form_id');

        esmExpectPool([['studio_generate_first', 3, 'charged', null]], 3);
        expect(EnterpriseUsageLedgerEntry::query()->sole()->only(['workspace_id', 'user_id', 'idempotency_key', 'source_type', 'source_id']))->toBe([
            'workspace_id' => $this->workspace->id,
            'user_id' => $this->member->id,
            'idempotency_key' => "studio_generate:{$id}:{$turnId}",
            'source_type' => 'studio_generated_form',
            'source_id' => $id,
        ]);

        $this->edits[] = esmBankSection();
        esmFollowUp($id)->assertOk()->assertJsonPath('revision', 2);

        esmExpectPool([['studio_generate_first', 3, 'charged', null], ['studio_generate_followup', 1, 'charged', null]], 4);
    });

    it('charges nothing for a message sent again under its turn', function () {
        $first = (string) Str::uuid();
        $id = esmFirstMessage($first)->assertOk()->json('generated_form_id');
        $this->edits[] = esmBankSection();
        $next = (string) Str::uuid();
        esmFollowUp($id, $next)->assertOk();
        $calls = count($this->calls);

        esmFirstMessage($first)->assertOk()->assertJsonPath('replayed', true)->assertJsonPath('generated_form_id', $id);
        esmFollowUp($id, $next)->assertOk()->assertJsonPath('replayed', true)->assertJsonPath('revision', 2);

        expect(count($this->calls))->toBe($calls);
        esmExpectPool([['studio_generate_first', 3, 'charged', null], ['studio_generate_followup', 1, 'charged', null]], 4);
    });

    it('gives back a message another message overtook while the model answered', function () {
        $id = esmFirstMessage()->assertOk()->json('generated_form_id');
        $this->calls = StudioFakes::llm(function () use ($id) {
            // Meanwhile, a turn sent before it completes.
            StudioGeneratedForm::query()->whereKey($id)->update(['revision' => 2]);

            return esmBankSection();
        });

        esmFollowUp($id)->assertStatus(409)->assertJsonPath('conflict', 'stale');

        esmExpectPool([['studio_generate_first', 3, 'charged', null], ['studio_generate_followup', 1, 'refunded', 'conflict']], 3);
    });

    it('gives back a message the model failed', function () {
        $this->calls = StudioFakes::llm(fn () => throw new RuntimeException('model down'));

        esmFirstMessage()->assertOk()->assertJsonPath('error', trans('studio.generate.failed', [], 'he'));

        esmExpectPool([['studio_generate_first', 3, 'refunded', 'model_failed']], 0);
    });

    it('charges nothing to show a form, render it again or save it to the library', function () {
        $id = esmFirstMessage()->assertOk()->json('generated_form_id');
        $calls = count($this->calls);

        $this->getJson(route('studio.generated.show', [$this->workspace, $id]))->assertOk();
        $this->postJson(route('studio.generated.render', [$this->workspace, $id]), ['base_revision' => 1])->assertOk();
        $this->postJson(route('studio.generated.save', [$this->workspace, $id]))->assertCreated();

        expect(count($this->calls))->toBe($calls);
        esmExpectPool([['studio_generate_first', 3, 'charged', null]], 3);
    });
});

describe('Studio without the model', function () {
    it('charges nothing to search, browse, download or export the library, or to upload to it', function () {
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('c.pdf', DocumentFixtures::pdf(4))],
        ], ['Accept' => 'application/json'])->assertSuccessful()->assertJsonPath('accepted.0.filename', 'c.pdf');

        esmUseStudioWithoutAi();

        expect(count($this->calls))->toBe(0);
        esmExpectPool([], 0);
    });
});

describe('a library document made an online form', function () {
    beforeEach(function () {
        esmReadsDocuments();
    });

    it('charges a two-page document the base 5, as one charge', function () {
        $completion = esmImportForm('intake-2.pdf', 2);

        esmExpectPool([['document', 5, 'charged', null]], 5);
        expect(EnterpriseUsageLedgerEntry::query()->sole()->only(['workspace_id', 'user_id', 'idempotency_key', 'source_type']))->toBe([
            'workspace_id' => $this->workspace->id,
            'user_id' => $this->member->id,
            'idempotency_key' => 'ai_completion:' . $completion->id,
            'source_type' => 'ai_completion',
        ]);
    });

    it('charges a seven-page document 7: the base 5, topped up by a page beyond five each once its pages are known', function () {
        $completion = esmImportForm('intake-7.pdf', 7);

        esmExpectPool([['document', 5, 'charged', null], ['document_pages', 2, 'charged', null]], 7);
        expect(EnterpriseUsageLedgerEntry::query()->where('operation', 'document_pages')->sole()->only(['idempotency_key', 'parent_key']))->toBe([
            'idempotency_key' => "ai_completion:{$completion->id}:pages",
            'parent_key' => "ai_completion:{$completion->id}",
        ]);
    });
});

/*
 * The API review (October 23): an answer's edited phrase looked up in the
 * forms' Arabic (POST /query `arabic_for`, with the lookup on) asked the model
 * whatever the contract said. It is asked only while the contract's AI is
 * open, and charged as a request when it is: given back when it fails.
 */
describe('an edited answer\'s phrase looked up in the forms\' Arabic', function () {
    beforeEach(function () {
        StudioFakes::engine(['inspect' => fn () => StudioFakes::inspect(['text' => "משרד הבריאות\nوزارة الصحة"])]);
        $this->post(route('studio.documents.store', $this->workspace), [
            'files' => [UploadedFile::fake()->createWithContent('c.pdf', DocumentFixtures::pdf(5))],
        ], ['Accept' => 'application/json'])->assertSuccessful();
        \App\Service\Studio\StudioArabicLookup::switchTo(true, 'test');
        $this->lookups = 0;
        $this->lookupFails = false;
        $this->calls = StudioFakes::llm(function (ScriptedCompleter $call) {
            $this->lookups++;
            if (! StudioFakes::isArabicLookup($call) || $this->lookupFails) {
                throw new RuntimeException('OpenAI is down');
            }

            return ['names' => [['id' => 'n1', 'find_ar' => 'وزارة الصحة', 'new_text_ar' => null]]];
        });
        $this->edited = fn () => $this->postJson(route('studio.query', $this->workspace), [
            'query' => StudioFakes::dsl(['all' => [StudioFakes::phrase('משרד הבריאות', 'he_definite_np')]]),
            'arabic_for' => ['משרד הבריאות'],
        ])->assertOk();
    });

    it('charges the lookup 1 when the model is asked, to the member who edited the answer', function () {
        $edited = ($this->edited)();

        expect($edited->json('query.all.0.equivalents.0.phrase'))->toBe('وزارة الصحة')
            ->and($this->lookups)->toBe(1);
        esmExpectPool([['studio_chat', 1, 'charged', null]], 1);
        expect(EnterpriseUsageLedgerEntry::query()->sole())
            ->workspace_id->toBe($this->workspace->id)
            ->user_id->toBe($this->member->id)
            ->source_type->toBe('studio_query_lookup')
            ->and(EnterpriseUsageLedgerEntry::query()->sole()->idempotency_key)->toStartWith('studio_query:');
    });

    it('gives the lookup back when the model fails, and the phrase stays Hebrew', function () {
        $this->lookupFails = true;

        $edited = ($this->edited)();

        expect($edited->json('query.all.0'))->not->toHaveKey('equivalents');
        esmExpectPool([['studio_chat', 1, 'refunded', 'studio_query_lookup_failed']], 0);
    });

    it('never asks the model while the contract\'s AI is paused: the phrase stays Hebrew, and the answer comes', function () {
        $this->contract = app(EnterpriseContractLifecycle::class)->pauseAi($this->contract, 'בדיקה');

        $edited = ($this->edited)();

        expect($edited->json('kind'))->toBe('question')
            ->and($edited->json('query.all.0'))->not->toHaveKey('equivalents')
            ->and($this->lookups)->toBe(0);
        esmExpectPool([], 0);
    });
});

describe('a paused pool', function () {
    beforeEach(function () {
        esmDescribesTemplates();
        esmReadsDocuments();
        $this->template = esmTemplate();
    });

    it('refuses every Studio AI request while staff pause the contract\'s AI, keeps nothing of them, and leaves the rest of Studio open', function () {
        $this->contract = app(EnterpriseContractLifecycle::class)->pauseAi($this->contract, 'בדיקה');

        esmExpectAiRefused('paused');

        expect(count($this->calls))->toBe(0)
            ->and(StudioConversation::query()->count())->toBe(0)
            ->and(StudioRun::query()->count())->toBe(0)
            ->and(StudioGeneratedForm::query()->count())->toBe(0)
            ->and(AiFormCompletion::query()->count())->toBe(0);
        esmExpectPool([], 0);

        esmUseStudioWithoutAi();
    });

    it('refuses them once the pool is spent under the pause policy, and leaves the rest of Studio open', function () {
        $this->contract = app(EnterpriseContractLifecycle::class)->update($this->contract, ['quotas' => ['ai_units' => 3, 'messages' => 6000]]);
        expect($this->contract->ai_overage_policy)->toBe('pause');

        $id = esmFirstMessage()->assertOk()->json('generated_form_id');
        $calls = count($this->calls);
        esmExpectPool([['studio_generate_first', 3, 'charged', null]], 3);

        esmExpectAiRefused('exhausted', $id);

        expect(count($this->calls))->toBe($calls)
            ->and(StudioGeneratedForm::query()->count())->toBe(1);
        esmExpectPool([['studio_generate_first', 3, 'charged', null]], 3);

        esmUseStudioWithoutAi();
    });
});

describe('the usage log', function () {
    it('records the model calls of a chat turn, a new form and a description against the member and the workspace', function () {
        esmDescribesTemplates();
        $this->template = esmTemplate();
        $this->understood[] = esmFaxQuestion();

        esmAsk('אילו טפסים מזכירים פקס?');
        esmFirstMessage()->assertOk();
        esmDescribe('עיריית הדוגמה')->assertOk();

        $rows = AiUsageEvent::query()->orderBy('id')->get(['operation', 'step', 'user_id', 'workspace_id']);

        expect($rows->pluck('step')->all())->toBe(['StudioUnderstandPrompt', 'GenerateStudioFormSpecPrompt', 'DescribeQuickTemplatePrompt'])
            ->and($rows->map(fn (AiUsageEvent $row) => $row->only(['operation', 'user_id', 'workspace_id']))->unique()->values()->all())->toBe([
                ['operation' => 'studio', 'user_id' => $this->member->id, 'workspace_id' => $this->workspace->id],
            ]);
    });
});

describe('the audit log', function () {
    it('files each chat question by its turn, its author and its length, never its words', function () {
        config(['audit.categories.workspace' => true]);
        $this->understood[] = esmFaxQuestion();
        $message = 'אילו טפסים מזכירים פקס? מספר תיק 778899';

        $turn = esmAsk($message);

        $row = AdminAuditLog::query()->where('action', 'studio.chat.asked')->sole();
        expect($row->only(['actor_id', 'workspace_id']))->toBe(['actor_id' => $this->member->id, 'workspace_id' => $this->workspace->id])
            ->and($row->meta)->toBe([
                'surface' => 'library',
                'conversation_id' => $turn['conversation_id'],
                'turn_id' => $turn['id'],
                'length' => mb_strlen($message),
            ])
            ->and(json_encode($row->getAttributes(), JSON_UNESCAPED_UNICODE))->not->toContain('778899')->not->toContain('מזכירים');
    });
});

describe('self-serve Studio', function () {
    beforeEach(function () {
        // A workspace no contract covers, opened to Studio by a grant.
        $this->actingAsGuest();
        [$this->member, $this->workspace] = StudioFakes::actingMember();
        esmLibrary();
        esmDescribesTemplates();
        esmReadsDocuments();
        StudioFakes::btlProfile($this->workspace);
        $this->template = esmTemplate();
    });

    it('writes nothing to any contract\'s pool for a chat, a change, a description or a new form', function () {
        $this->understood[] = esmFaxQuestion();
        expect(esmAsk('אילו טפסים מזכירים פקס?')['status'])->toBe('done')
            ->and(esmAsk('מה אתה יודע לעשות?')['status'])->toBe('done');
        $this->understood[] = esmPhoneChange();
        expect(esmAsk('החליפו את 02-6709000 ב-*7070')['result']['kind'])->toBe('change');

        $runId = esmRequestChange()->assertCreated()->assertJsonPath('run.plan_status', 'ready')->json('run.id');
        $this->postJson(route('studio.runs.preview', [$this->workspace, $runId]), ['document_ids' => [$this->a]])->assertStatus(202);

        esmDescribe('עיריית הדוגמה')->assertOk();

        $id = esmFirstMessage()->assertOk()->json('generated_form_id');
        $this->edits[] = esmBankSection();
        esmFollowUp($id)->assertOk()->assertJsonPath('revision', 2);

        expect(count($this->calls))->toBeGreaterThan(3)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(esmUsed())->toBe(0);
    });

    it('writes nothing to any contract\'s pool for a document made an online form', function () {
        esmImportForm('intake-7.pdf', 7);

        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(esmUsed())->toBe(0);
    });
});
