<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\BatchFill\BatchFillList;
use App\Models\BatchFill\BatchFillRow;
use App\Models\Forms\AI\AiFormCompletion;
use App\Models\Forms\FormSubmission;
use App\Service\AI\FormChat\FormChatBatchFillRows;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| Rows for the batch fill list, read out of a list the owner gave
|--------------------------------------------------------------------------
|
| A treasurer pastes "דירה 1 משה כהן 350, דירה 2 …" into the form assistant.
| The model says which value goes on which field; the executor reads every
| value the way the list stores it, from the saved form, and returns rows on a
| card. Nothing is saved until the owner adds them, no response is created and
| nothing is sent.
|
| These run the queued job end to end with a canned model answer, against a
| real saved form.
|
*/

function committeeFields(array $extra = []): array
{
    return [
        ['id' => 'payer', 'type' => 'text', 'name' => 'התקבל מאת', 'required' => true, 'hidden' => false],
        ['id' => 'apartment', 'type' => 'text', 'name' => 'מספר דירה', 'required' => true, 'hidden' => false],
        ['id' => 'amount', 'type' => 'number', 'name' => 'סכום', 'required' => true, 'hidden' => false],
        ['id' => 'email', 'type' => 'email', 'name' => 'אימייל', 'required' => false, 'hidden' => false],
        ['id' => 'period', 'type' => 'text', 'name' => 'עבור', 'required' => false, 'hidden' => false],
        ...$extra,
    ];
}

function rowsAnswer(array $rows, array $overrides = []): array
{
    return array_replace([
        'intent' => 'edit', 'summary' => 'הכנתי את השורות.', 'answer' => null, 'limitations' => [],
        'operations' => [], 'form_title' => null, 'needs_conditional_logic' => false,
        'form_operations' => [], 'follow_ups' => [], 'prefill_links' => [],
        FormChatOperationSchemas::BATCH_FILL_ROWS => ['rows' => $rows],
    ], $overrides);
}

function tenant(string $apartment, string $name, string $amount, array $more = []): array
{
    return ['cells' => [
        ['ref' => 'b2', 'value' => $apartment],
        ['ref' => 'b1', 'value' => $name],
        ['ref' => 'b3', 'value' => $amount],
        ...$more,
    ]];
}

/**
 * Run one chat turn through the real job.
 *
 * @param  array|null  $saved  the form as saved; null for a form never saved
 * @param  Closure|null  $before  called with the saved form before the turn runs
 */
function runRowsTurn(array $answer, ?array $saved = null, string $tier = 'lite', ?Closure $before = null): AiFormCompletion
{
    // The worker runs in the product's locale, and the chat keeps only Hebrew
    // limitations. The base test case pins English for upstream assertions.
    app()->setLocale('he');

    $user = $tier === 'free'
        ? test()->actingAsGuest()->actingAsUser(test()->createUser())
        : test()->actingAsTierUser($tier);
    $workspace = test()->createUserWorkspace($user);
    PlanPolicy::assertCanGenerateAi($user);

    $model = $saved === null ? null : test()->createForm($user, $workspace, [
        'visibility' => 'public',
        'properties' => $saved,
    ]);
    if ($model !== null && $before !== null) {
        $before($model);
    }

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => 'דירה 1 משה כהן 350, דירה 2 רינה לוי 1,450',
        'form_id' => $model?->id,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => [
            'form' => ['title' => 'קבלה על תשלום ועד בית', 'properties' => $saved ?? committeeFields()],
            'workspace_id' => $workspace->id,
        ],
    ]);

    (new class ($completion, $answer) extends GenerateAiFormChat {
        public function __construct(AiFormCompletion $completion, private array $answer)
        {
            parent::__construct($completion);
        }

        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return $this->answer;
        }

        protected function generateLogic(array $properties): array
        {
            return [];
        }
    })->handle();

    return $completion->fresh()->mergeCasts(['result' => 'array']);
}

it('reads the rows the way the list stores them, and saves nothing', function () {
    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', '₪350'),
        tenant('2', 'רינה לוי', '1,450'),
    ]), committeeFields());
    $result = $completion->result;
    $proposal = $result['batch_fill'];

    expect($proposal['rows'])->toHaveCount(2)
        ->and($proposal['rows'][0]['values'])->toEqual(['payer' => 'משה כהן', 'apartment' => '1', 'amount' => 350])
        ->and($proposal['rows'][1]['values']['amount'])->toBe(1450)
        ->and($proposal['columns'])->toBe(['payer', 'apartment', 'amount'])
        ->and($proposal['new_columns'])->toBe(['payer', 'apartment', 'amount'])
        ->and(array_column($proposal['fields'], 'name'))->toBe(['התקבל מאת', 'מספר דירה', 'סכום'])
        ->and($proposal['list'])->toMatchArray(['exists' => false, 'rows' => 0, 'max_rows' => 1000])
        ->and($proposal['path'])->toBe('/forms/' . $completion->form->slug . '/show/batch-fill')
        ->and($proposal['notices'])->toBe([])
        ->and($result['execution']['status'])->toBe('rows_ready')
        ->and($result['properties'])->toBeNull();

    // A proposal only: no list, no response, and the receipt says so.
    expect(BatchFillList::count())->toBe(0)
        ->and(BatchFillRow::count())->toBe(0)
        ->and(FormSubmission::count())->toBe(0)
        ->and($result['summary'])->toBe(trans('messages.ai_form_chat.outcome_rows_ready', ['count' => 2]))
        ->and(trans('messages.ai_form_chat.outcome_rows_ready', ['count' => 2], 'he'))->toContain('שום דבר לא נשמר');
});

it('charges a turn that prepared rows once, like a turn that prepared a link', function () {
    $completion = runRowsTurn(rowsAnswer([tenant('1', 'משה כהן', '350')]), committeeFields());

    expect($completion->refunded_at)->toBeNull()
        ->and(PlanPolicy::aiGenerationsUsed($completion->user->fresh()))->toBe(1);
});

it('keeps a value the form would not accept, marked, so the owner sees it on the card', function () {
    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', 'שלוש מאות', [['ref' => 'b4', 'value' => 'not-an-email']]),
    ]), committeeFields());
    $row = $completion->result['batch_fill']['rows'][0];

    expect($row['values']['amount'])->toBe('שלוש מאות')
        ->and($row['problems'])->toBe(['amount' => 'invalid_value', 'email' => 'invalid_value']);
});

it('refuses a payment card number and says which row it was in', function () {
    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', '350'),
        tenant('2', 'רינה לוי', '300', [['ref' => 'b5', 'value' => '4580 0000 0000 0000']]),
    ]), committeeFields());
    $proposal = $completion->result['batch_fill'];

    expect($proposal['rows'][1]['values'])->not->toHaveKey('period')
        ->and($proposal['notices'])->toContain(['code' => 'card_numbers_removed', 'rows' => [2]]);
    expect(json_encode($completion->result))->not->toContain('4580');
});

it('warns when a value looks like an Israeli ID number', function () {
    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', '350', [['ref' => 'b5', 'value' => '000000018']]),
    ]), committeeFields());

    expect(array_column($completion->result['batch_fill']['notices'], 'code'))->toContain('sensitive_values');
});

it('skips a field batch fill cannot fill, and names it', function () {
    $fields = committeeFields([['id' => 'receipt', 'type' => 'files', 'name' => 'קובץ', 'required' => false, 'hidden' => false]]);
    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', '350', [['ref' => 'b6', 'value' => 'scan.pdf'], ['ref' => 'b99', 'value' => 'x']]),
    ]), $fields);
    $proposal = $completion->result['batch_fill'];

    expect($proposal['rows'][0]['values'])->toEqual(['payer' => 'משה כהן', 'apartment' => '1', 'amount' => 350])
        ->and($proposal['notices'])->toContain(['code' => 'fields_skipped', 'fields' => ['קובץ', 'b99']]);
});

it('caps the rows one turn prepares, and says how many were left out', function () {
    config(['batch_fill.ai_max_rows' => 2]);

    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', '350'),
        tenant('2', 'רינה לוי', '300'),
        tenant('3', 'דוד ישראלי', '300'),
    ]), committeeFields());
    $proposal = $completion->result['batch_fill'];

    expect($proposal['rows'])->toHaveCount(2)
        ->and($proposal['notices'])->toContain(['code' => 'too_many_rows', 'count' => 1, 'max' => 2]);
});

it('keeps the saved list\'s columns first, and says when adding would overflow it', function () {
    config(['batch_fill.max_list_rows' => 3]);

    $completion = runRowsTurn(rowsAnswer([
        tenant('1', 'משה כהן', '350'),
        tenant('2', 'רינה לוי', '300'),
    ]), committeeFields(), 'lite', function ($form) {
        $list = BatchFillList::create(['form_id' => $form->id, 'workspace_id' => $form->workspace_id, 'columns' => ['apartment', 'email'], 'version' => 3]);
        BatchFillRow::create(['list_id' => $list->id, 'key' => (string) \Illuminate\Support\Str::uuid(), 'position' => 0, 'values' => ['apartment' => '9'], 'source' => 'manual']);
        BatchFillRow::create(['list_id' => $list->id, 'key' => (string) \Illuminate\Support\Str::uuid(), 'position' => 1, 'values' => ['apartment' => '10'], 'source' => 'manual']);
    });
    $proposal = $completion->result['batch_fill'];

    expect($proposal['columns'])->toBe(['apartment', 'email', 'payer', 'amount'])
        ->and($proposal['new_columns'])->toBe(['payer', 'amount'])
        ->and($proposal['list'])->toMatchArray(['exists' => true, 'rows' => 2, 'version' => 3, 'max_rows' => 3])
        ->and($proposal['notices'])->toContain(['code' => 'list_would_overflow', 'max' => 3]);
    // The saved list is untouched.
    expect(BatchFillRow::count())->toBe(2)
        ->and(BatchFillList::first()->version)->toBe(3);
});

it('prepares nothing on Free, and says which plan has batch fill', function () {
    $completion = runRowsTurn(rowsAnswer([tenant('1', 'משה כהן', '350')]), committeeFields(), 'free');
    $result = $completion->result;

    expect($result['batch_fill'])->toBeNull()
        ->and($result['limitations'])->toContain(trans('messages.ai_form_chat.batch_fill.unavailable', ['plan' => 'Lite']));
});

it('prepares nothing for a form that collects a signature, and points to bulk send', function () {
    $fields = committeeFields([['id' => 'sig', 'type' => 'signature', 'name' => 'חתימה', 'required' => true, 'hidden' => false]]);
    $completion = runRowsTurn(rowsAnswer([tenant('1', 'משה כהן', '350')]), $fields);

    expect($completion->result['batch_fill'])->toBeNull()
        ->and($completion->result['limitations'])->toContain(trans('messages.ai_form_chat.batch_fill.ineligible'));

    $listing = FormChatBatchFillRows::promptListing(
        [FormChatBatchFillRows::PARAM_CONTEXT => ['saved' => true, 'enabled' => true, 'available' => true, 'eligible' => false, 'blockers' => ['signature_field']]],
        [],
    );
    expect($listing)->toContain('never signs on someone\'s behalf')
        ->and($listing)->toContain('שליחה מרוכזת');
});

it('prepares nothing for a form that was never saved', function () {
    $completion = runRowsTurn(rowsAnswer([tenant('1', 'משה כהן', '350')]));

    expect($completion->result['batch_fill'])->toBeNull()
        ->and($completion->result['limitations'])->toContain(trans('messages.ai_form_chat.batch_fill.form_not_saved'));
});

it('tells the model the list it would add to, by field ref', function () {
    $listing = FormChatBatchFillRows::promptListing(
        [FormChatBatchFillRows::PARAM_CONTEXT => [
            'saved' => true, 'enabled' => true, 'available' => true, 'eligible' => true,
            'list' => ['version' => 2, 'columns' => ['payer', 'amount'], 'rows' => 12],
        ]],
        ['b1' => committeeFields()[0], 'b2' => committeeFields()[1], 'b3' => committeeFields()[2]],
    );

    expect($listing)->toContain('b1 (התקבל מאת), b2 (מספר דירה), b3 (סכום)')
        ->and($listing)->toContain('The list has 12 rows, with these columns: b1, b3.');
});
