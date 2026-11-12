<?php

use App\Http\Resources\FormResource;
use App\Jobs\Form\GenerateAiForm;
use App\Jobs\Form\GenerateAiFormChat;
use App\Jobs\Form\ReadAiFormDocument;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseUsageCounter;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\AiAttachmentStore;
use App\Service\AI\AiCompletionAcceptance;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\ReadFormDocumentPrompt;
use App\Service\Enterprise\EnterpriseAiQuota;
use App\Service\Enterprise\EnterpriseContractLifecycle;
use App\Service\Enterprise\EnterpriseQuota;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanUsageCounter;
use Illuminate\Contracts\Bus\Dispatcher;
use Illuminate\Http\UploadedFile;
use Illuminate\Pipeline\Pipeline;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\Helpers\DocumentFixtures;
use Tests\Helpers\ScriptedCompleter;
use Tests\Support\EnterpriseFixtures;

/**
 * The online form editor's AI, inside a workspace an enterprise contract
 * covers. Every request is charged to the organisation's pooled `ai_units`,
 * once, on the ledger under `ai_completion:{id}`, and never to the member's
 * own monthly count:
 *
 * - a form from a prompt costs 3, a chat turn 1, and the first message on a
 *   blank new form 3; a blank form's history marks a follow-up only while
 *   the ledger holds the author's charged chat turn on an unsaved form in
 *   that workspace;
 * - fields and a formula cost 1 each;
 * - a document costs 5, then the pages past five once the reader knows them,
 *   whether it is read, attached or brought into a chat; the generation or
 *   chat turn built from a read is free;
 * - a failed or empty turn is refunded to the ledger;
 * - a spent pool under `pause` refuses AI only.
 *
 * The same calls in a workspace no contract covers spend the member's own
 * allowance exactly as before, and write nothing to the ledger.
 */
beforeEach(function () {
    Mail::fake();
    Queue::fake();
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

function editorMeteringContract(Workspace $workspace, array $attributes = []): EnterpriseContract
{
    $customer = EnterpriseFixtures::customer();
    $contract = EnterpriseFixtures::activeContract($customer, $attributes);
    EnterpriseFixtures::link($customer, $workspace);
    $workspace->flush();

    return $contract;
}

function editorMeteringUsed(EnterpriseContract $contract): int
{
    return (int) (EnterpriseUsageCounter::query()
        ->where('enterprise_contract_id', $contract->id)
        ->where('metric', EnterpriseAiQuota::METRIC)
        ->value('used') ?? 0);
}

function editorMeteringSpend(EnterpriseContract $contract, int $used): void
{
    $counter = app(EnterpriseQuota::class)->counter($contract, EnterpriseAiQuota::METRIC);

    DB::table('enterprise_usage_counters')->where('id', $counter->id)->update(['used' => $used]);
}

/**
 * @return list<array{0: string, 1: int, 2: string}>
 */
function editorMeteringLedger(): array
{
    return EnterpriseUsageLedgerEntry::query()
        ->where('metric', EnterpriseAiQuota::METRIC)
        ->orderBy('id')
        ->get()
        ->map(fn (EnterpriseUsageLedgerEntry $entry) => [$entry->operation, $entry->units, $entry->status])
        ->all();
}

function editorMeteringPersonal(User $user): int
{
    return PlanPolicy::aiGenerationsUsed($user);
}

/**
 * Run a job the way the worker does: through its middleware, which attributes
 * the job's model calls - and its page count - to the completion's charge.
 */
function editorMeteringRun(object $job): void
{
    app(Pipeline::class)
        ->send($job)
        ->through($job->middleware())
        ->then(fn (object $job) => $job->handle());
}

function editorMeteringPdf(string $name, int $pages): UploadedFile
{
    return UploadedFile::fake()->createWithContent($name, DocumentFixtures::pdf($pages));
}

/**
 * A document read with the model scripted: one field per page it is asked to
 * transcribe, or none at all.
 */
function editorMeteringReader(AiFormCompletion $completion, bool $readsFields = true): ReadAiFormDocument
{
    return new class ($completion, $readsFields) extends ReadAiFormDocument {
        public function __construct(AiFormCompletion $completion, private bool $readsFields)
        {
            parent::__construct($completion);
        }

        protected function readerPrompt(string $path, array $context): ReadFormDocumentPrompt
        {
            $readsFields = $this->readsFields;
            $answer = function (ScriptedCompleter $call) use ($readsFields) {
                $range = $call->attachmentAttribute('transcribe_pages');
                [$from, $to] = $range === null ? [1, 2] : array_map('intval', explode('-', $range));

                return [
                    'title' => $from === 1 ? 'טופס קליטה' : '',
                    'summary' => '',
                    'notes' => '',
                    'fields' => $readsFields ? array_map(static fn (int $page) => [
                        'label' => "שאלה מעמוד {$page}",
                        'type' => 'text',
                        'required' => false,
                        'options' => [],
                        'help' => '',
                    ], range($from, $to)) : [],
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
 * A form generation with the model scripted: one question per page it reads.
 */
function editorMeteringGenerator(AiFormCompletion $completion): GenerateAiForm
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

/**
 * A chat turn whose outcome the test decides.
 */
function editorMeteringChatTurn(AiFormCompletion $completion): GenerateAiFormChat
{
    return new class ($completion) extends GenerateAiFormChat {
        public function refundNothing(array $changes, array $proposals): void
        {
            $this->refundIfNothingHappened($changes, $proposals);
        }
    };
}

/**
 * A chat turn that brings its attached document into the form, with the model
 * scripted: the chat asks for the import, and the reader finds one question
 * per page.
 */
function editorMeteringChatImport(AiFormCompletion $completion): GenerateAiFormChat
{
    return new class ($completion) extends GenerateAiFormChat {
        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return [
                'intent' => 'edit', 'summary' => 'מעתיקים את הטופס מהקובץ.', 'answer' => null, 'limitations' => [],
                'needs_conditional_logic' => false, 'operations' => [], 'form_title' => null,
                'settings_operations' => [], 'notification_operations' => [], 'form_operations' => [], 'follow_ups' => [],
                'document_import' => ['attachments' => [1], 'after_ref' => null],
            ];
        }

        protected function transcriptionPrompt(array $params, array $attachments): GenerateFormPrompt
        {
            $factory = fn (string $model) => new ScriptedCompleter(function (ScriptedCompleter $call) {
                [$from, $to] = array_map('intval', explode('-', $call->attachmentAttribute('transcribe_pages') ?? '1-1'));
                $answer = [
                    'properties' => array_map(fn (int $page) => [
                        'type' => 'text',
                        'core' => ['ref' => "page_{$page}", 'name' => "שאלה מעמוד {$page}"],
                    ], range($from, $to)),
                    'clarifications' => [],
                ];

                return $call->isContinuation() ? $answer : ['title' => 'טופס קליטה'] + $answer;
            }, $model);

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

function editorMeteringChat(array $overrides = []): array
{
    return array_merge([
        'chat_prompt' => 'הוסיפו שדה טלפון',
        'current_form_structure' => [
            'title' => 'טופס יצירת קשר',
            'properties' => [
                ['id' => (string) Str::uuid(), 'type' => 'text', 'name' => 'שם מלא'],
                ['id' => (string) Str::uuid(), 'type' => 'email', 'name' => 'אימייל'],
            ],
        ],
    ], $overrides);
}

function editorMeteringBlankForm(): array
{
    return ['title' => '', 'properties' => []];
}

/**
 * A chat turn on a blank form that is not saved, carrying earlier turns as
 * its history: what the editor sends for a follow-up before the first
 * question lands on the canvas.
 */
function editorMeteringFollowUp(Workspace $workspace): array
{
    return editorMeteringChat([
        'workspace_id' => $workspace->id,
        'current_form_structure' => editorMeteringBlankForm(),
        'history' => [
            ['role' => 'user', 'content' => 'טופס הרשמה לחוג'],
            ['role' => 'assistant', 'content' => 'אילו פרטים לאסוף?'],
        ],
    ]);
}

describe('charges by operation', function () {
    it('charges a form generated from a text prompt 3 units to the pool, not to the member', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        $response = $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה לחוג קיץ',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();

        $id = $response->json('ai_form_completion_id');
        $entry = EnterpriseUsageLedgerEntry::query()->sole();

        expect(editorMeteringLedger())->toBe([['form_generate', 3, 'charged']])
            ->and($entry->idempotency_key)->toBe(AiCompletionAcceptance::ledgerKey($id))
            ->and($entry->idempotency_key)->toBe("ai_completion:{$id}")
            ->and((int) $entry->enterprise_contract_id)->toBe($contract->id)
            ->and((int) $entry->workspace_id)->toBe($workspace->id)
            ->and((int) $entry->user_id)->toBe($member->id)
            ->and($entry->source_type)->toBe('ai_completion')
            ->and($entry->source_id)->toBe((string) $id)
            ->and(editorMeteringUsed($contract))->toBe(3)
            ->and(editorMeteringPersonal($member))->toBe(0)
            ->and($response->json('ai_usage.scope'))->toBe('contract')
            ->and($response->json('ai_usage.used'))->toBe(3)
            ->and($response->json('ai_usage.remaining'))->toBe(4997);
        Queue::assertPushed(GenerateAiForm::class, 1);
    });

    it('charges a form built from an attached document 5, topped up by its pages past five once they are known', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $attachment = app(AiAttachmentStore::class)->store(editorMeteringPdf('intake.pdf', 7), $member);

        $id = $this->postJson(route('forms.ai.generate'), [
            'attachment_ids' => [$attachment->id],
            'workspace_id' => $workspace->id,
        ])->assertSuccessful()->json('ai_form_completion_id');

        // The pages are not known yet: the base alone.
        expect(editorMeteringLedger())->toBe([['document', 5, 'charged']])
            ->and(editorMeteringUsed($contract))->toBe(5);

        editorMeteringRun(editorMeteringGenerator(AiFormCompletion::findOrFail($id)));

        $key = AiCompletionAcceptance::ledgerKey($id);
        $topUp = EnterpriseUsageLedgerEntry::query()->where('operation', EnterpriseAiQuota::OP_DOCUMENT_PAGES)->sole();

        expect(AiFormCompletion::findOrFail($id)->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
            // 5 + (7 - 5).
            ->and(editorMeteringLedger())->toBe([['document', 5, 'charged'], ['document_pages', 2, 'charged']])
            ->and($topUp->idempotency_key)->toBe("{$key}:pages")
            ->and($topUp->parent_key)->toBe($key)
            ->and($topUp->source_type)->toBe('ai_completion')
            ->and($topUp->source_id)->toBe((string) $id)
            ->and($topUp->meta)->toBe(['pages' => 7, 'base_operation' => 'document'])
            ->and(editorMeteringUsed($contract))->toBe(7)
            ->and(editorMeteringPersonal($member))->toBe(0);

        // Learning the page count a second time charges nothing more.
        app(EnterpriseAiQuota::class)->topUpDocument($key, 7);

        expect(editorMeteringUsed($contract))->toBe(7)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(2);
    });

    it('charges a two-step import once: the read at 5 plus its pages, the form generated from it free', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        $readId = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('intake.pdf', 7),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful()->json('ai_form_completion_id');

        expect(editorMeteringLedger())->toBe([['document', 5, 'charged']]);

        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($readId)));

        expect(AiFormCompletion::findOrFail($readId)->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
            ->and(editorMeteringLedger())->toBe([['document', 5, 'charged'], ['document_pages', 2, 'charged']]);

        $generated = $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס קליטה מהמסמך',
            'source_completion_id' => $readId,
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();

        expect(editorMeteringLedger())->toBe([['document', 5, 'charged'], ['document_pages', 2, 'charged']])
            ->and((int) AiFormCompletion::findOrFail($generated->json('ai_form_completion_id'))->source_completion_id)->toBe($readId)
            ->and(editorMeteringUsed($contract))->toBe(7)
            ->and($generated->json('ai_usage.used'))->toBe(7)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('charges a chat turn 1, and 3 only for the first message on a blank new form', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $form = $this->createForm($member, $workspace);

        // A turn on a saved form.
        $this->postJson(route('forms.ai.chat'), editorMeteringChat(['form_id' => $form->id]))->assertSuccessful();

        // The first message on a blank new form: no form yet, no history, no fields.
        $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'current_form_structure' => editorMeteringBlankForm(),
        ]))->assertSuccessful();

        // Its follow-up, which carries the conversation so far.
        $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'current_form_structure' => editorMeteringBlankForm(),
            'history' => [
                ['role' => 'user', 'content' => 'טופס הרשמה לחוג'],
                ['role' => 'assistant', 'content' => 'אילו פרטים לאסוף?'],
            ],
        ]))->assertSuccessful();

        // The first message on a generated form that is not saved yet: it already has fields.
        $this->postJson(route('forms.ai.chat'), editorMeteringChat(['workspace_id' => $workspace->id]))->assertSuccessful();

        expect(editorMeteringLedger())->toBe([
            ['form_chat', 1, 'charged'],
            ['form_chat_first', 3, 'charged'],
            ['form_chat', 1, 'charged'],
            ['form_chat', 1, 'charged'],
        ])
            ->and(editorMeteringUsed($contract))->toBe(6)
            ->and(editorMeteringPersonal($member))->toBe(0);
        Queue::assertPushed(GenerateAiFormChat::class, 4);
    });

    it('believes a blank form’s history only while the server holds a charged turn of that conversation', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $followUp = fn () => $this->postJson(route('forms.ai.chat'), editorMeteringFollowUp($workspace))
            ->assertSuccessful()
            ->json('ai_form_completion_id');

        // Earlier turns the server never charged: the client's word alone
        // does not make this a follow-up.
        $followUp();
        // A real follow-up to that turn, within the day.
        $followUp();
        // The same conversation picked up a day later is a new form again.
        $this->travel(AiCompletionAcceptance::CHAT_CONVERSATION_HOURS + 1)->hours();
        $followUp();

        expect(editorMeteringLedger())->toBe([
            ['form_chat_first', 3, 'charged'],
            ['form_chat', 1, 'charged'],
            ['form_chat_first', 3, 'charged'],
        ])
            ->and(editorMeteringUsed($contract))->toBe(7);
    });

    it('charges the turn that goes on to build the form as the new form when the first turn was given back', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        // The first message on a blank form only asked a question back, so
        // it changed nothing and was refunded.
        $first = $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'current_form_structure' => editorMeteringBlankForm(),
        ]))->assertSuccessful()->json('ai_form_completion_id');
        editorMeteringChatTurn(AiFormCompletion::findOrFail($first))->refundNothing([], []);

        // The answer to that question is what builds the form.
        $this->postJson(route('forms.ai.chat'), editorMeteringFollowUp($workspace))->assertSuccessful();

        expect(editorMeteringLedger())->toBe([
            ['form_chat_first', 3, 'refunded'],
            ['form_chat_first', 3, 'charged'],
        ])
            ->and(editorMeteringUsed($contract))->toBe(3);
    });

    it('does not take a chat about a saved form, by another member or in another workspace, as the author’s conversation', function () {
        $member = $this->createUser();
        $colleague = $this->createUser();
        $first = $this->createUserWorkspace($member);
        $second = $this->createUserWorkspace($this->createUser());
        EnterpriseFixtures::addMember($first, $colleague, 'user');
        EnterpriseFixtures::addMember($second, $member, 'user');
        $contract = editorMeteringContract($first);
        EnterpriseFixtures::link($contract->customer, $second);
        $second->flush();
        $saved = $this->createForm($member, $second);

        // The member's conversation on a blank form in the first workspace.
        $this->actingAs($member);
        $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $first->id,
            'current_form_structure' => editorMeteringBlankForm(),
        ]))->assertSuccessful();
        // The member's chat about a saved form in the second workspace.
        $this->postJson(route('forms.ai.chat'), editorMeteringChat(['form_id' => $saved->id]))->assertSuccessful();
        // The member, on a blank form in the second workspace: neither is this conversation.
        $this->postJson(route('forms.ai.chat'), editorMeteringFollowUp($second))->assertSuccessful();
        // A colleague, on a blank form in the first workspace.
        $this->actingAs($colleague);
        $this->postJson(route('forms.ai.chat'), editorMeteringFollowUp($first))->assertSuccessful();

        $entries = EnterpriseUsageLedgerEntry::query()->orderBy('id')->get();

        expect(editorMeteringLedger())->toBe([
            ['form_chat_first', 3, 'charged'],
            ['form_chat', 1, 'charged'],
            ['form_chat_first', 3, 'charged'],
            ['form_chat_first', 3, 'charged'],
        ])
            ->and($entries->map(fn (EnterpriseUsageLedgerEntry $entry) => [(int) $entry->user_id, (int) $entry->workspace_id])->all())
            ->toBe([[$member->id, $first->id], [$member->id, $second->id], [$member->id, $second->id], [$colleague->id, $first->id]])
            ->and(editorMeteringUsed($contract))->toBe(10);
    });

    it('charges a chat turn that brings in an attached document as a document: 5, plus its pages past five', function () {
        app()->setLocale('he');
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $attachment = app(AiAttachmentStore::class)->store(editorMeteringPdf('intake.pdf', 7), $member);

        $id = $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'attachment_ids' => [$attachment->id],
        ]))->assertSuccessful()->json('ai_form_completion_id');

        // A chat turn until the chat asks for the import.
        expect(editorMeteringLedger())->toBe([['form_chat', 1, 'charged']]);

        editorMeteringRun(editorMeteringChatImport(AiFormCompletion::findOrFail($id)));

        $completion = AiFormCompletion::findOrFail($id)->mergeCasts(['result' => 'array']);
        $key = AiCompletionAcceptance::ledgerKey($id);
        $topUp = EnterpriseUsageLedgerEntry::query()->where('operation', EnterpriseAiQuota::OP_DOCUMENT_PAGES)->sole();

        expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
            ->and($completion->result['document_import']['imported'])->toBe(7)
            // 1 + 6 = 5 + (7 - 5).
            ->and(editorMeteringLedger())->toBe([['form_chat', 1, 'charged'], ['document_pages', 6, 'charged']])
            ->and($topUp->parent_key)->toBe($key)
            ->and($topUp->meta)->toBe(['pages' => 7, 'base_operation' => 'form_chat'])
            ->and(editorMeteringUsed($contract))->toBe(7)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('charges nothing for a chat turn that acts on a document just read', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        $readId = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('scan.pdf', 2),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful()->json('ai_form_completion_id');
        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($readId)));

        $turn = $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'source_completion_id' => $readId,
        ]))->assertSuccessful();

        expect(editorMeteringLedger())->toBe([['document', 5, 'charged']])
            ->and((int) AiFormCompletion::findOrFail($turn->json('ai_form_completion_id'))->source_completion_id)->toBe($readId)
            ->and(editorMeteringUsed($contract))->toBe(5)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('charges generated fields 1 and a formula 1', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $form = $this->createForm($member, $workspace);

        $this->postJson(route('forms.ai.generate-fields'), [
            'fields_prompt' => 'שדות לכתובת מלאה',
            'form_id' => $form->id,
        ])->assertSuccessful();
        $this->postJson(route('forms.ai.generate-fields'), [
            'fields_prompt' => 'שדות לפרטי איש קשר',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();
        $formula = $this->postJson(route('forms.ai.generate-formula'), [
            'formula_prompt' => 'סכום שני השדות',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();

        expect(editorMeteringLedger())->toBe([
            ['form_fields', 1, 'charged'],
            ['form_fields', 1, 'charged'],
            ['form_formula', 1, 'charged'],
        ])
            ->and(editorMeteringUsed($contract))->toBe(3)
            ->and($formula->json('ai_usage.used'))->toBe(3)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('charges each document of a bulk import 5, plus its own pages past five', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        $response = $this->post(route('open.forms.bulk-import', $workspace->id), [
            'files' => [editorMeteringPdf('a.pdf', 7), editorMeteringPdf('b.pdf', 3)],
        ], ['Accept' => 'application/json'])
            ->assertSuccessful()
            ->assertJsonCount(2, 'accepted')
            ->assertJsonCount(0, 'rejected');

        expect(editorMeteringLedger())->toBe([['document', 5, 'charged'], ['document', 5, 'charged']])
            ->and($response->json('ai_usage.used'))->toBe(10);

        foreach ($response->json('accepted') as $accepted) {
            editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($accepted['completion_id'])));
        }

        $completions = AiFormCompletion::query()->orderBy('id')->get();
        $topUp = EnterpriseUsageLedgerEntry::query()->where('operation', EnterpriseAiQuota::OP_DOCUMENT_PAGES)->sole();

        expect($completions->pluck('status')->all())->toBe([AiFormCompletion::STATUS_COMPLETED, AiFormCompletion::STATUS_COMPLETED])
            ->and($completions->whereNotNull('form_id'))->toHaveCount(2)
            ->and(Form::query()->where('workspace_id', $workspace->id)->count())->toBe(2)
            // Only the seven-page document has pages past five.
            ->and(editorMeteringLedger())->toBe([['document', 5, 'charged'], ['document', 5, 'charged'], ['document_pages', 2, 'charged']])
            ->and($topUp->parent_key)->toBe(AiCompletionAcceptance::ledgerKey($response->json('accepted.0.completion_id')))
            ->and(editorMeteringUsed($contract))->toBe(12)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });
});

describe('refunds', function () {
    it('refunds a failed job to the pool, once, and leaves the member’s own count alone', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_USER, $member->id, PlanUsageCounter::METRIC_AI_GENERATIONS, 4);

        $id = $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה לחוג קיץ',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful()->json('ai_form_completion_id');

        (new GenerateAiForm(AiFormCompletion::findOrFail($id)))->failed(new RuntimeException('provider fault'));
        // The worker reporting the same failure again gives nothing back twice.
        (new GenerateAiForm(AiFormCompletion::findOrFail($id)))->failed(new RuntimeException('provider fault'));

        $entry = EnterpriseUsageLedgerEntry::query()->sole();
        $completion = AiFormCompletion::findOrFail($id);

        expect($entry->status)->toBe(EnterpriseUsageLedgerEntry::STATUS_REFUNDED)
            ->and($entry->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE)
            ->and($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
            ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE)
            ->and(editorMeteringUsed($contract))->toBe(0)
            ->and(editorMeteringPersonal($member))->toBe(4);
    });

    it('refunds a document read that found nothing, its page top-up with it', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        $id = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('scan.pdf', 7),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful()->json('ai_form_completion_id');

        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($id), readsFields: false));

        expect(AiFormCompletion::findOrFail($id)->status)->toBe(AiFormCompletion::STATUS_FAILED)
            ->and(editorMeteringLedger())->toBe([['document', 5, 'refunded'], ['document_pages', 2, 'refunded']])
            ->and(EnterpriseUsageLedgerEntry::query()->pluck('refund_reason')->unique()->all())->toBe([AiFormCompletion::REFUND_REASON_FAILURE])
            ->and(editorMeteringUsed($contract))->toBe(0)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('refunds a request the queue could not take', function () {
        $member = $this->createUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $dispatcher = Mockery::mock(Dispatcher::class);
        $dispatcher->shouldReceive('dispatch')->once()->andThrow(new RuntimeException('Queue transport unavailable'));

        expect(fn () => (new AiCompletionAcceptance($dispatcher))->accept($member, [
            'type' => AiFormCompletion::TYPE_FORM,
            'form_prompt' => 'טופס הרשמה',
            'status' => AiFormCompletion::STATUS_PENDING,
            'ip' => '127.0.0.1',
            'user_id' => $member->id,
        ], $workspace))->toThrow(RuntimeException::class, 'Queue transport unavailable');

        expect(editorMeteringLedger())->toBe([['form_generate', 3, 'refunded']])
            ->and(EnterpriseUsageLedgerEntry::query()->sole()->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE)
            ->and(editorMeteringUsed($contract))->toBe(0)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('refunds an empty chat turn and a failed one, and keeps the charge for a turn that changed the form', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $form = $this->createForm($member, $workspace);

        $turns = collect(range(1, 3))->map(fn () => $this->postJson(
            route('forms.ai.chat'),
            editorMeteringChat(['form_id' => $form->id]),
        )->assertSuccessful()->json('ai_form_completion_id'))->all();

        expect(editorMeteringUsed($contract))->toBe(3);

        // An answer that changed nothing and proposed nothing.
        editorMeteringChatTurn(AiFormCompletion::findOrFail($turns[0]))->refundNothing([], []);
        // A turn the provider failed.
        (new GenerateAiFormChat(AiFormCompletion::findOrFail($turns[1])))->failed(new RuntimeException('provider fault'));
        // A turn that changed the form keeps its charge.
        editorMeteringChatTurn(AiFormCompletion::findOrFail($turns[2]))->refundNothing([['type' => 'add_field']], []);

        $reasons = EnterpriseUsageLedgerEntry::query()->orderBy('id')->pluck('refund_reason')->all();

        expect(editorMeteringLedger())->toBe([
            ['form_chat', 1, 'refunded'],
            ['form_chat', 1, 'refunded'],
            ['form_chat', 1, 'charged'],
        ])
            ->and($reasons)->toBe([AiFormCompletion::REFUND_REASON_NO_CHANGE, AiFormCompletion::REFUND_REASON_FAILURE, null])
            ->and(editorMeteringUsed($contract))->toBe(1)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('fails a document whose pages the pool cannot cover under pause, and refunds its base', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        // Room for the base (5), not for the two pages past five.
        editorMeteringSpend($contract, 4994);

        $id = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('intake.pdf', 7),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful()->json('ai_form_completion_id');

        expect(editorMeteringUsed($contract))->toBe(4999);

        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($id)));

        $completion = AiFormCompletion::findOrFail($id);

        expect($completion->status)->toBe(AiFormCompletion::STATUS_FAILED)
            ->and($completion->error_code)->toBe('enterprise_ai_quota')
            ->and($completion->form_id)->toBeNull()
            ->and(editorMeteringLedger())->toBe([['document', 5, 'refunded']])
            ->and(editorMeteringUsed($contract))->toBe(4994)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });

    it('drops a chat import whose pages the pool cannot cover under pause, and gives back a turn left with nothing', function () {
        app()->setLocale('he');
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        // Room for the turn (1), not for the document it brings in (6 more).
        editorMeteringSpend($contract, 4996);
        $attachment = app(AiAttachmentStore::class)->store(editorMeteringPdf('intake.pdf', 7), $member);

        $id = $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'attachment_ids' => [$attachment->id],
        ]))->assertSuccessful()->json('ai_form_completion_id');

        expect(editorMeteringUsed($contract))->toBe(4997);

        editorMeteringRun(editorMeteringChatImport(AiFormCompletion::findOrFail($id)));

        $completion = AiFormCompletion::findOrFail($id)->mergeCasts(['result' => 'array']);

        expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
            ->and($completion->result['properties'] ?? null)->toBeNull()
            // Said as the organisation's pool refusing, not as a broken file.
            ->and($completion->result['limitations'][0])->toBe(trans('messages.plan_limit.enterprise_ai_quota', ['limit' => '5,000']))
            ->and($completion->result['limitations'])->not->toContain(trans('messages.ai_form_chat.import_failed'))
            ->and(editorMeteringLedger())->toBe([['form_chat', 1, 'refunded']])
            ->and(EnterpriseUsageLedgerEntry::query()->value('refund_reason'))->toBe(AiFormCompletion::REFUND_REASON_NO_CHANGE)
            ->and(editorMeteringUsed($contract))->toBe(4996)
            ->and(editorMeteringPersonal($member))->toBe(0);
    });
});

describe('the member and the pool', function () {
    it('never stops a Free member at Free’s monthly AI cap inside the contract workspace', function () {
        $member = $this->createUser();
        // The member's own workspace first: creating it re-syncs their memberships.
        $own = $this->createUserWorkspace($member);
        $org = $this->createUserWorkspace($this->createUser());
        EnterpriseFixtures::addMember($org, $member, 'user');
        $contract = editorMeteringContract($org);
        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_USER, $member->id, PlanUsageCounter::METRIC_AI_GENERATIONS, 10);
        $this->actingAsUser($member);

        expect(PlanPolicy::tierForUser($member))->toBe(PlanPolicy::TIER_FREE);

        // Free's cap is spent where it applies...
        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $own->id,
        ])->assertForbidden()->assertJsonPath('code', 'ai_generations');

        // ...and does not apply in the organisation's workspace.
        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $org->id,
        ])->assertSuccessful();
        $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $org->id,
            'current_form_structure' => editorMeteringBlankForm(),
        ]))->assertSuccessful();
        $this->postJson(route('forms.ai.generate-formula'), [
            'formula_prompt' => 'סכום',
            'workspace_id' => $org->id,
        ])->assertSuccessful();

        expect(editorMeteringLedger())->toBe([
            ['form_generate', 3, 'charged'],
            ['form_chat_first', 3, 'charged'],
            ['form_formula', 1, 'charged'],
        ])
            ->and(EnterpriseUsageLedgerEntry::query()->pluck('user_id')->map(fn ($id) => (int) $id)->unique()->values()->all())->toBe([$member->id])
            ->and(editorMeteringUsed($contract))->toBe(7)
            ->and(editorMeteringPersonal($member))->toBe(10);
    });

    it('refuses AI with enterprise_ai_quota once the pool is spent under pause, and keeps the form editor working', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);
        $form = $this->createForm($member, $workspace);
        editorMeteringSpend($contract, 5000);

        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $workspace->id,
        ])
            ->assertForbidden()
            ->assertJsonPath('type', 'plan_limit')
            ->assertJsonPath('code', 'enterprise_ai_quota')
            ->assertJsonPath('feature', 'ai_units')
            ->assertJsonPath('context.scope', 'contract')
            ->assertJsonPath('context.reason', 'exhausted');
        $this->postJson(route('forms.ai.chat'), editorMeteringChat(['form_id' => $form->id]))
            ->assertForbidden()
            ->assertJsonPath('code', 'enterprise_ai_quota');
        $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('intake.pdf', 2),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])
            ->assertForbidden()
            ->assertJsonPath('code', 'enterprise_ai_quota');
        $this->post(route('open.forms.bulk-import', $workspace->id), [
            'files' => [editorMeteringPdf('a.pdf', 2)],
        ], ['Accept' => 'application/json'])
            ->assertSuccessful()
            ->assertJsonCount(0, 'accepted')
            ->assertJsonCount(1, 'rejected')
            // The file is refused in the pool's words, not as a broken document.
            ->assertJsonPath('rejected.0.message', trans('messages.plan_limit.enterprise_ai_quota', ['limit' => '5,000']))
            ->assertJsonPath('ai_usage.scope', 'contract')
            ->assertJsonPath('ai_usage.paused', true);

        expect(AiFormCompletion::query()->count())->toBe(0)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(editorMeteringUsed($contract))->toBe(5000)
            ->and(editorMeteringPersonal($member))->toBe(0);
        Queue::assertNotPushed(GenerateAiForm::class);
        Queue::assertNotPushed(GenerateAiFormChat::class);
        Queue::assertNotPushed(ReadAiFormDocument::class);

        // Everything that is not AI still works.
        $skeleton = (new FormResource($this->makeForm($member, $workspace)))->toArray(request());
        $this->postJson(route('open.forms.store'), array_merge($skeleton, ['workspace_id' => $workspace->id]))
            ->assertSuccessful();
        $this->getJson(route('open.workspaces.forms.index', $workspace->id))->assertSuccessful();

        // A manual pause refuses with its own reason, even with units left.
        editorMeteringSpend($contract, 0);
        app(EnterpriseContractLifecycle::class)->pauseAi($contract, 'invoice overdue');

        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $workspace->id,
        ])
            ->assertForbidden()
            ->assertJsonPath('code', 'enterprise_ai_quota')
            ->assertJsonPath('context.reason', 'paused');
        $this->getJson(route('open.workspaces.forms.index', $workspace->id))->assertSuccessful();

        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);
    });

    // Policy: the second step finishes a read the contract already charged
    // for, like the free calls inside a run's lifecycle, so a pause landing
    // between the two steps does not strand an import the customer paid for.
    it('lets the free second half of an import already paid for finish while AI is paused', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $contract = editorMeteringContract($workspace);

        $readId = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('intake.pdf', 2),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful()->json('ai_form_completion_id');
        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($readId)));
        app(EnterpriseContractLifecycle::class)->pauseAi($contract, 'invoice overdue');

        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס קליטה מהמסמך',
            'workspace_id' => $workspace->id,
        ])->assertForbidden()->assertJsonPath('context.reason', 'paused');
        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס קליטה מהמסמך',
            'source_completion_id' => $readId,
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();

        expect(editorMeteringLedger())->toBe([['document', 5, 'charged']]);
        Queue::assertPushed(GenerateAiForm::class, 1);
    });

    it('reports the pool on the usage endpoint in a contract workspace, and the member’s own allowance elsewhere', function () {
        $member = $this->createUser();
        $own = $this->createUserWorkspace($member);
        $org = $this->createUserWorkspace($this->createUser());
        EnterpriseFixtures::addMember($org, $member, 'user');
        $contract = editorMeteringContract($org);
        editorMeteringSpend($contract, 1234);
        PlanUsageCounter::increment(PlanUsageCounter::SCOPE_USER, $member->id, PlanUsageCounter::METRIC_AI_GENERATIONS, 4);
        $this->actingAsUser($member);
        [, $periodEnd] = $contract->periodFor();

        expect($this->getJson(route('forms.ai.usage', ['workspace_id' => $org->id]))->assertOk()->json('ai_usage'))->toBe([
            'scope' => 'contract',
            'used' => 1234,
            'limit' => 5000,
            'remaining' => 3766,
            'percent' => EnterpriseQuota::percent(1234, 5000),
            'paused' => false,
            'paused_manually' => false,
            'period_end' => $periodEnd->toIso8601String(),
            'target_plan' => null,
        ]);

        // Paused by Formy, with units left.
        app(EnterpriseContractLifecycle::class)->pauseAi($contract, 'invoice overdue');
        $paused = $this->getJson(route('forms.ai.usage', ['workspace_id' => $org->id]))->json('ai_usage');

        expect($paused['paused'])->toBeTrue()
            ->and($paused['paused_manually'])->toBeTrue()
            ->and($paused['remaining'])->toBe(3766);

        // Spent, under `pause`.
        app(EnterpriseContractLifecycle::class)->resumeAi($contract);
        editorMeteringSpend($contract, 5000);
        $spent = $this->getJson(route('forms.ai.usage', ['workspace_id' => $org->id]))->json('ai_usage');

        expect($spent['paused'])->toBeTrue()
            ->and($spent['paused_manually'])->toBeFalse()
            ->and($spent['remaining'])->toBe(0);

        // The member's own workspace, and no workspace at all: the per-user shape, unchanged.
        foreach ([['workspace_id' => $own->id], []] as $query) {
            $usage = $this->getJson(route('forms.ai.usage', $query))->assertOk()->json('ai_usage');

            expect(array_keys($usage))->toBe(['used', 'limit', 'remaining', 'target_plan'])
                ->and($usage['used'])->toBe(4)
                ->and($usage['limit'])->toBe(10)
                ->and($usage['remaining'])->toBe(6);
        }
    });
});

describe('outside a contract', function () {
    it('leaves a workspace no contract covers on the member’s own allowance, with nothing on a ledger', function () {
        // Another organisation's contract is live; none of it may reach this member.
        $foreign = $this->createUserWorkspace($this->createUser());
        editorMeteringContract($foreign);

        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        $form = $this->createForm($member, $workspace);

        $generated = $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();
        $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'current_form_structure' => editorMeteringBlankForm(),
        ]))->assertSuccessful();
        $this->postJson(route('forms.ai.chat'), editorMeteringChat(['form_id' => $form->id]))->assertSuccessful();
        $this->postJson(route('forms.ai.generate-fields'), [
            'fields_prompt' => 'שדות לכתובת מלאה',
            'form_id' => $form->id,
        ])->assertSuccessful();
        $this->postJson(route('forms.ai.generate-formula'), [
            'formula_prompt' => 'סכום',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();
        $read = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('intake.pdf', 7),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful();
        // Naming a contract workspace the member does not belong to spends nothing of its pool.
        $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $foreign->id,
        ])->assertSuccessful();

        expect(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(editorMeteringPersonal($member))->toBe(7)
            ->and(array_keys($generated->json('ai_usage')))->toBe(['used', 'limit', 'remaining', 'target_plan'])
            ->and($read->json('ai_usage.used'))->toBe(6)
            ->and($read->json('ai_usage.limit'))->toBe(10);

        // A read's pages are not metered on the personal allowance.
        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($read->json('ai_form_completion_id'))));

        expect(AiFormCompletion::findOrFail($read->json('ai_form_completion_id'))->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
            ->and(editorMeteringPersonal($member))->toBe(7)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);

        // A failure gives the generation back to the member, as before.
        (new GenerateAiForm(AiFormCompletion::findOrFail($generated->json('ai_form_completion_id'))))->failed(new RuntimeException('provider fault'));

        expect(editorMeteringPersonal($member))->toBe(6)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0);
    });

    it('meters nothing while pricing is off', function () {
        $member = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($member);
        editorMeteringContract($workspace);
        config(['formy.pricing_enabled' => false]);

        $generated = $this->postJson(route('forms.ai.generate'), [
            'form_prompt' => 'טופס הרשמה',
            'workspace_id' => $workspace->id,
        ])->assertSuccessful();
        $this->postJson(route('forms.ai.chat'), editorMeteringChat([
            'workspace_id' => $workspace->id,
            'current_form_structure' => editorMeteringBlankForm(),
        ]))->assertSuccessful();
        $read = $this->post(route('forms.ai.read-document'), [
            'file' => editorMeteringPdf('intake.pdf', 7),
            'workspace_id' => $workspace->id,
        ], ['Accept' => 'application/json'])->assertSuccessful();

        editorMeteringRun(editorMeteringReader(AiFormCompletion::findOrFail($read->json('ai_form_completion_id'))));

        expect(AiFormCompletion::findOrFail($read->json('ai_form_completion_id'))->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
            ->and(EnterpriseUsageLedgerEntry::query()->count())->toBe(0)
            ->and(EnterpriseUsageCounter::query()->sum('used'))->toEqual(0)
            ->and(editorMeteringPersonal($member))->toBe(0)
            ->and($generated->json('ai_usage'))->toBeNull()
            ->and($this->getJson(route('forms.ai.usage', ['workspace_id' => $workspace->id]))->assertOk()->json('ai_usage'))->toBeNull();
    });
});
