<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\FormChat\FormChatPrefillLinks;
use App\Service\AI\FormChat\FormChatResult;
use App\Service\AI\FormChat\FormChatTurnExecutor;
use App\Service\AI\Prompts\Form\FormChatOperationSchemas;
use App\Service\Forms\PrefillLinkValue;
use App\Service\Plans\PlanPolicy;

/*
|--------------------------------------------------------------------------
| Personal prefilled links, prepared by the form assistant
|--------------------------------------------------------------------------
|
| An owner asked support how to send a client intake form where a few fields
| differ for every client. The answer was a personal link per client, made by
| hand on the share tab. The assistant now prepares it: the model names who the
| link is for and which value goes on which field, and the executor builds the
| link from the saved form — never from the model's own transcription of field
| identifiers and percent-encoded Hebrew.
|
| These run the queued job end to end with a canned model answer, against a
| real saved form, so what is asserted is the link that reaches the owner.
|
*/

function intakeFields(): array
{
    return [
        ['id' => 'client-name', 'type' => 'text', 'name' => 'שם הלקוח', 'required' => true, 'hidden' => false],
        [
            'id' => 'package', 'type' => 'select', 'name' => 'חבילה', 'required' => true, 'hidden' => false,
            'select' => ['options' => [
                ['id' => 'p1', 'name' => 'חבילה 1'],
                ['id' => 'p2', 'name' => 'חבילה 2'],
                ['id' => 'p3', 'name' => 'חבילה 3'],
            ]],
        ],
        ['id' => 'price', 'type' => 'number', 'name' => 'מחיר', 'required' => true, 'hidden' => false],
        ['id' => 'signature', 'type' => 'signature', 'name' => 'חתימה', 'required' => true, 'hidden' => false],
    ];
}

function linkAnswer(array $links, array $overrides = []): array
{
    return array_replace([
        'intent' => 'edit', 'summary' => 'הכנתי את הקישור.', 'answer' => null, 'limitations' => [],
        'operations' => [], 'form_title' => null, 'needs_conditional_logic' => false,
        'form_operations' => [], 'follow_ups' => [], 'prefill_links' => $links,
    ], $overrides);
}

function danaLink(bool $lock = false): array
{
    return [
        'recipient' => 'דנה כהן',
        'fields' => [
            ['ref' => 'b2', 'values' => ['חבילה 2'], 'lock' => $lock],
            ['ref' => 'b3', 'values' => ['13,000'], 'lock' => $lock],
        ],
    ];
}

/**
 * Run one chat turn through the real job.
 *
 * @param  array|null  $saved  the form as saved; null for a form never saved
 * @param  array|null  $editor  the form as the editor holds it; the saved form when null
 */
function runPrefillTurn(array $answer, ?array $saved = null, ?array $editor = null, array $form = []): AiFormCompletion
{
    $user = test()->actingAsTierUser('lite');
    $workspace = test()->createUserWorkspace($user);
    PlanPolicy::assertCanGenerateAi($user);

    $model = $saved === null ? null : test()->createForm($user, $workspace, array_replace([
        'visibility' => 'public',
        'properties' => $saved,
    ], $form));

    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => 'תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000',
        'form_id' => $model?->id,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => [
            'form' => ['title' => 'קליטת לקוח', 'properties' => $editor ?? $saved ?? intakeFields()],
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

function linkQuery(string $url): array
{
    parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

    return $query;
}

it('builds the client link from the saved form, in the share tab\'s encoding', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()]), intakeFields());
    $result = $completion->result;
    $form = $completion->form;

    expect($result['prefill_links'])->toHaveCount(1);
    $link = $result['prefill_links'][0];

    // Exactly what `URLSearchParams` writes for these values, in form order.
    expect($link['url'])->toBe($form->share_url . '?package=%D7%97%D7%91%D7%99%D7%9C%D7%94+2&price=13000')
        ->and($link['recipient'])->toBe('דנה כהן')
        ->and(array_column($link['fields'], 'value'))->toBe(['חבילה 2', '13000'])
        ->and(array_column($link['fields'], 'locked'))->toBe([false, false])
        ->and($result['execution']['status'])->toBe('link_ready')
        ->and($result['execution']['counts'])->toBe(['applied' => 1, 'no_change' => 0, 'rejected' => 0])
        ->and($result['properties'])->toBeNull()
        ->and(array_column($result['prefill_notices'], 'code'))->toBe(['values_visible']);

    // Nothing was sent, and the receipt says so instead of the model's prose.
    expect($result['summary'])->toBe(trans('messages.ai_form_chat.outcome_link_ready', ['recipients' => 'דנה כהן']))
        ->and(trans('messages.ai_form_chat.outcome_link_ready', ['recipients' => 'דנה כהן'], 'he'))->toContain('לא נשלח');
});

it('charges a turn that prepared a link like any other turn, once for all its recipients', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink(), [
        'recipient' => 'יוסי לוי',
        'fields' => [['ref' => 'b2', 'values' => ['חבילה 1'], 'lock' => false], ['ref' => 'b3', 'values' => ['8000'], 'lock' => false]],
    ]]), intakeFields());

    expect($completion->result['prefill_links'])->toHaveCount(2)
        ->and(linkQuery($completion->result['prefill_links'][1]['url']))->toBe(['package' => 'חבילה 1', 'price' => '8000'])
        ->and($completion->refunded_at)->toBeNull()
        ->and(PlanPolicy::aiGenerationsUsed($completion->user->fresh()))->toBe(1);
});

it('gives back a turn whose only link could not be built, as an answer is', function () {
    $completion = runPrefillTurn(linkAnswer([[
        'recipient' => 'יוסי לוי',
        'fields' => [['ref' => 'b2', 'values' => ['חבילה 5'], 'lock' => false]],
    ]]), intakeFields());

    expect($completion->result['prefill_links'])->toBe([])
        ->and($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_NO_CHANGE);
});

it('respects the form\'s custom domain and slug', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()]), intakeFields(), null, ['custom_domain' => 'forms.example.co.il']);

    expect($completion->result['prefill_links'][0]['url'])
        ->toStartWith('https://forms.example.co.il/forms/' . $completion->form->slug . '?');
});

it('locks exactly the fields the owner asked to lock, and says what a lock does', function () {
    $completion = runPrefillTurn(linkAnswer([[
        'recipient' => 'דנה כהן',
        'fields' => [
            ['ref' => 'b2', 'values' => ['חבילה 2'], 'lock' => true],
            ['ref' => 'b3', 'values' => ['13000'], 'lock' => true],
            ['ref' => 'b1', 'values' => ['דנה כהן'], 'lock' => false],
        ],
    ]]), intakeFields());
    $result = $completion->result;
    $byId = collect($result['properties'])->keyBy('id');

    expect($byId['package']['disabled'])->toBeTrue()
        ->and($byId['price']['disabled'])->toBeTrue()
        ->and($byId['client-name']['disabled'] ?? false)->toBeFalse()
        ->and($byId['signature']['disabled'] ?? false)->toBeFalse()
        ->and($result['execution']['status'])->toBe('changed')
        ->and(collect($result['prefill_links'][0]['fields'])->pluck('locked', 'id')->all())
            ->toBe(['client-name' => false, 'package' => true, 'price' => true]);

    // Both are required: whoever opens the plain link meets two empty, locked
    // fields and cannot send the form. That is said, not left to be found.
    expect(array_column($result['prefill_notices'], 'code'))->toBe([
        'values_visible', 'lock_after_save_required', 'lock_not_tamper_proof_no_flow',
    ]);
    expect($result['prefill_notices'][1]['fields'])->toBe(['חבילה', 'מחיר']);
});

it('names the signing request as the tamper-proof route, and what it needs where the form lacks it', function () {
    $published = static fn (bool $flow): array => [
        'share_url' => 'https://formy.co.il/forms/intake', 'visibility' => 'public', 'closed' => false,
        'password' => false, 'signing_flow' => $flow, 'properties' => intakeFields(),
    ];
    $built = FormChatPrefillLinks::build(
        FormChatPrefillLinks::requested([danaLink(true)]),
        \App\Service\AI\FormChat\FormChatEditor::mapRefs(intakeFields()),
        [],
        $published(true),
    );
    $locked = array_map(
        static fn (array $field): array => in_array($field['id'], ['package', 'price'], true) ? $field + ['disabled' => true] : $field,
        intakeFields(),
    );

    $codes = static fn (bool $flow): array => array_column(
        FormChatPrefillLinks::finish($built, $locked, ['b2' => 'no_change', 'b3' => 'no_change'], $published($flow))['notices'],
        'code',
    );

    expect($codes(true))->toBe(['values_visible', 'lock_for_everyone_required', 'lock_not_tamper_proof'])
        ->and($codes(false))->toBe(['values_visible', 'lock_for_everyone_required', 'lock_not_tamper_proof_no_flow']);
});

it('reads whether the saved form can take a signing request', function () {
    $user = $this->actingAsTierUser('lite');
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['signing_flow_enabled' => true]);

    expect(FormChatPrefillLinks::publishedForm($form)['signing_flow'])->toBeFalse();

    $form->signingSteps()->create([
        'routing_order' => 1, 'action' => 'sign', 'assignment_mode' => 'recipient',
        'delivery_channel' => 'email', 'can_request_changes' => false,
    ]);

    expect(FormChatPrefillLinks::publishedForm($form->fresh())['signing_flow'])->toBeTrue();
});

it('merges a lock into the update the model already wrote for the same field', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink(true)], [
        'operations' => [[
            'action' => 'update', 'ref' => 'b3', 'changed_keys' => ['name'],
            'block' => ['type' => 'number', 'name' => 'מחיר חודשי'],
        ]],
    ]), intakeFields());
    $price = collect($completion->result['properties'])->firstWhere('id', 'price');

    expect($price['name'])->toBe('מחיר חודשי')
        ->and($price['disabled'])->toBeTrue()
        ->and($completion->result['execution']['reason_codes'])->not->toContain('conflicting_operations');
});

it('never writes a recipient\'s value into a field default, and keeps the rest of the update', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink(true)], [
        'operations' => [
            [
                'action' => 'update', 'ref' => 'b3', 'changed_keys' => ['prefill', 'disabled'],
                'block' => ['type' => 'number', 'core' => ['name' => 'מחיר', 'prefill' => '13000', 'disabled' => true]],
            ],
            [
                'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['prefill'],
                'block' => ['type' => 'text', 'core' => ['name' => 'שם הלקוח', 'prefill' => 'דנה כהן']],
            ],
        ],
    ]), intakeFields());
    $result = $completion->result;
    $byId = collect($result['properties'])->keyBy('id');

    expect($byId['price']['prefill'] ?? null)->toBeNull()
        ->and($byId['price']['disabled'])->toBeTrue()
        ->and($byId['client-name']['prefill'] ?? null)->toBeNull()
        ->and($result['prefill_links'])->toHaveCount(1)
        ->and($result['execution']['reason_codes'])->toContain(FormChatPrefillLinks::RECIPIENT_VALUE_NOT_DEFAULT)
        ->and(collect($result['outcomes'])->where('reason', FormChatPrefillLinks::RECIPIENT_VALUE_NOT_DEFAULT)->pluck('name')->all())
            ->toBe(['מחיר', 'שם הלקוח']);
});

it('keeps a recipient\'s value out of a field added in the same turn', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()], [
        'operations' => [[
            'action' => 'add', 'after_ref' => null,
            'block' => ['type' => 'text', 'core' => ['ref' => 'agreed_price', 'name' => 'המחיר שסוכם', 'prefill' => '13,000']],
        ]],
    ]), intakeFields());
    $added = collect($completion->result['properties'])->firstWhere('name', 'המחיר שסוכם');

    expect($added)->not->toBeNull()
        ->and($added['prefill'] ?? null)->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->toContain(FormChatPrefillLinks::RECIPIENT_VALUE_NOT_DEFAULT);
});

it('refuses a link for a form that has never been saved', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()]), null);

    expect($completion->result['prefill_links'])->toBe([])
        ->and($completion->result['execution']['reason_codes'])->toBe([FormChatPrefillLinks::FORM_NOT_SAVED])
        ->and($completion->result['execution']['status'])->toBe('blocked');
});

it('refuses a field that exists only in the editor, or has unsaved changes', function (array $editor) {
    $completion = runPrefillTurn(linkAnswer([danaLink()]), intakeFields(), $editor);

    expect($completion->result['prefill_links'])->toBe([])
        ->and($completion->result['outcomes'][0])->toMatchArray([
            'action' => FormChatPrefillLinks::ACTION, 'status' => 'rejected',
            'reason' => FormChatPrefillLinks::FIELD_NOT_SAVED, 'name' => 'דנה כהן',
        ]);
})->with([
    'a new field' => [[
        intakeFields()[0], intakeFields()[1],
        ['id' => 'price-new', 'type' => 'number', 'name' => 'מחיר', 'required' => true],
    ]],
    'renamed options' => [[
        intakeFields()[0],
        array_replace(intakeFields()[1], ['select' => ['options' => [['id' => 'p1', 'name' => 'בסיס'], ['id' => 'p2', 'name' => 'חבילה 2']]]]),
        intakeFields()[2],
    ]],
]);

it('adds a field the owner asked for and leaves its link for after the save', function () {
    $completion = runPrefillTurn(linkAnswer([[
        'recipient' => 'דנה כהן',
        'fields' => [
            ['ref' => 'b2', 'values' => ['חבילה 2'], 'lock' => false],
            ['ref' => 'coupon_code', 'values' => ['SUMMER'], 'lock' => false],
        ],
    ]], [
        'operations' => [[
            'action' => 'add', 'after_ref' => null,
            'block' => ['type' => 'text', 'core' => ['ref' => 'coupon_code', 'name' => 'קוד קופון', 'prefill' => null]],
        ]],
    ]), intakeFields());
    $result = $completion->result;

    expect(collect($result['properties'])->pluck('name'))->toContain('קוד קופון')
        ->and($result['prefill_links'])->toBe([])
        ->and($result['execution']['status'])->toBe('partial')
        ->and(collect($result['outcomes'])->firstWhere('action', FormChatPrefillLinks::ACTION))->toMatchArray([
            'reason' => FormChatPrefillLinks::FIELD_NOT_SAVED, 'field' => 'קוד קופון',
        ]);
});

it('reports each refused value with what the owner needs to fix it', function (array $field, string $reason, array $extra) {
    $completion = runPrefillTurn(linkAnswer([['recipient' => 'יוסי לוי', 'fields' => [$field]]]), intakeFields());
    $outcome = collect($completion->result['outcomes'])->firstWhere('action', FormChatPrefillLinks::ACTION);

    expect($completion->result['prefill_links'])->toBe([])
        ->and($outcome)->toMatchArray(array_merge(['status' => 'rejected', 'reason' => $reason, 'name' => 'יוסי לוי'], $extra))
        ->and(FormChatResult::REASON_CODES)->toContain($reason);
})->with([
    'an option the field does not have' => [
        ['ref' => 'b2', 'values' => ['חבילה 5'], 'lock' => false],
        PrefillLinkValue::INVALID_OPTION,
        ['field' => 'חבילה', 'value' => 'חבילה 5', 'options' => ['חבילה 1', 'חבילה 2', 'חבילה 3']],
    ],
    'an option that could be several' => [
        ['ref' => 'b2', 'values' => ['חבילה'], 'lock' => false],
        PrefillLinkValue::AMBIGUOUS_OPTION,
        ['field' => 'חבילה', 'options' => ['חבילה 1', 'חבילה 2', 'חבילה 3']],
    ],
    'a field the form does not have' => [
        ['ref' => 'b9', 'values' => ['4'], 'lock' => false],
        FormChatPrefillLinks::UNKNOWN_FIELD,
        [],
    ],
    'a signature' => [
        ['ref' => 'b4', 'values' => ['דנה'], 'lock' => false],
        PrefillLinkValue::UNSUPPORTED,
        ['field' => 'חתימה'],
    ],
    'a price that is not a number' => [
        ['ref' => 'b3', 'values' => ['הרבה'], 'lock' => false],
        PrefillLinkValue::INVALID_VALUE,
        ['field' => 'מחיר', 'value' => 'הרבה'],
    ],
]);

it('reads an option written loosely when it can only mean one', function () {
    $completion = runPrefillTurn(linkAnswer([[
        'recipient' => 'דנה כהן',
        'fields' => [['ref' => 'b2', 'values' => ['2'], 'lock' => false]],
    ]]), intakeFields());

    expect(linkQuery($completion->result['prefill_links'][0]['url']))->toBe(['package' => 'חבילה 2']);
});

it('still builds the link for a field locked against AI, and only refuses its lock', function () {
    $fields = intakeFields();
    $fields[2]['ai_locked'] = true;

    $completion = runPrefillTurn(linkAnswer([danaLink(true)]), $fields);
    $result = $completion->result;

    expect($result['prefill_links'])->toHaveCount(1)
        ->and(collect($result['properties'])->firstWhere('id', 'price')['disabled'] ?? false)->toBeFalse()
        ->and(collect($result['properties'])->firstWhere('id', 'package')['disabled'])->toBeTrue()
        ->and($result['execution']['status'])->toBe('partial')
        ->and($result['execution']['reason_codes'])->toContain('locked');
});

it('does not lock a field whose own rule a locked field cannot carry', function () {
    $fields = intakeFields();
    $fields[2]['logic'] = [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
            'identifier' => 'c1',
            'value' => ['property_meta' => ['id' => 'client-name', 'type' => 'text'], 'operator' => 'is_empty', 'value' => true],
        ]]],
        'actions' => ['hide-block'],
    ];

    $completion = runPrefillTurn(linkAnswer([danaLink(true)]), $fields);
    $result = $completion->result;

    expect($result['prefill_links'])->toHaveCount(1)
        ->and(collect($result['properties'])->firstWhere('id', 'price')['disabled'] ?? false)->toBeFalse()
        ->and(collect($result['properties'])->firstWhere('id', 'package')['disabled'])->toBeTrue()
        ->and($result['execution']['reason_codes'])->toContain(FormChatPrefillLinks::LOCK_CONFLICTS_LOGIC)
        ->and($result['execution']['validation'])->not->toBe('rejected');
});

it('tells the owner what a link to this form will meet', function (array $form, array $fields, array $codes) {
    $completion = runPrefillTurn(linkAnswer([[
        'recipient' => 'דנה כהן',
        'fields' => [['ref' => 'b1', 'values' => ['123456782'], 'lock' => false]],
    ]]), $fields, null, $form);

    expect(array_column($completion->result['prefill_notices'], 'code'))->toBe(['values_visible', ...$codes]);
})->with([
    'a draft' => [['visibility' => 'draft'], [['id' => 'id-number', 'type' => 'text', 'name' => 'מספר לקוח']], ['form_not_published', 'sensitive_values']],
    'a closed form' => [['visibility' => 'closed'], [['id' => 'id-number', 'type' => 'text', 'name' => 'מספר לקוח']], ['form_closed', 'sensitive_values']],
    'a password' => [['password' => 'secret-pass'], [['id' => 'id-number', 'type' => 'text', 'name' => 'מספר לקוח']], ['form_password', 'sensitive_values']],
    'a hidden field' => [[], [['id' => 'id-number', 'type' => 'text', 'name' => 'מספר לקוח', 'hidden' => true]], ['hidden_fields', 'sensitive_values']],
]);

it('lets the owner clear a default on a field a link fills', function () {
    // Taking one client's value back out of everyone's form is the fix for the
    // very leak the guard exists for, so it must never be refused.
    $fields = intakeFields();
    $fields[2]['prefill'] = '13000';

    $completion = runPrefillTurn(linkAnswer([danaLink()], [
        'operations' => [[
            'action' => 'update', 'ref' => 'b3', 'changed_keys' => ['prefill'],
            'block' => ['type' => 'number', 'core' => ['name' => 'מחיר', 'prefill' => null]],
        ]],
    ]), $fields);
    $price = collect($completion->result['properties'])->firstWhere('id', 'price');

    expect($price['prefill'] ?? null)->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->not->toContain(FormChatPrefillLinks::RECIPIENT_VALUE_NOT_DEFAULT)
        ->and($completion->result['prefill_links'])->toHaveCount(1);
});

it('catches a default set to what a loose value was read as', function () {
    // "2" was read as "חבילה 2". A default of "חבילה 2" on another field is
    // still this client's value.
    $fields = intakeFields();
    $fields[] = ['id' => 'notes', 'type' => 'text', 'name' => 'הערות'];

    $completion = runPrefillTurn(linkAnswer([[
        'recipient' => 'דנה כהן',
        'fields' => [['ref' => 'b2', 'values' => ['2'], 'lock' => false]],
    ]], [
        'operations' => [[
            'action' => 'update', 'ref' => 'b5', 'changed_keys' => ['prefill'],
            'block' => ['type' => 'text', 'core' => ['name' => 'הערות', 'prefill' => 'חבילה 2']],
        ]],
    ]), $fields);

    expect(collect($completion->result['properties'] ?? $fields)->firstWhere('id', 'notes')['prefill'] ?? null)->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->toContain(FormChatPrefillLinks::RECIPIENT_VALUE_NOT_DEFAULT);
});

it('builds a link filed as an answer without letting the answer edit anything else', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink(true)], [
        'intent' => 'answer', 'summary' => 'הנה הקישור של דנה.',
        'operations' => [['action' => 'delete', 'ref' => 'b1']],
    ]), intakeFields());
    $result = $completion->result;
    $ids = collect($result['properties'])->pluck('id')->all();

    expect($result['prefill_links'])->toHaveCount(1)
        ->and($ids)->toContain('client-name')
        ->and(collect($result['properties'])->firstWhere('id', 'price')['disabled'])->toBeTrue()
        ->and($result['execution']['reason_codes'])->toContain('intent_conflict')
        ->and($result['answer'])->toBe('הנה הקישור של דנה.');
});

it('treats a link the model filed as an answer as an instruction, keeping its explanation', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()], [
        'intent' => 'answer', 'summary' => 'כל לקוח מקבל קישור משלו.',
    ]), intakeFields());

    expect($completion->result['prefill_links'])->toHaveCount(1)
        ->and($completion->result['answer'])->toBe('כל לקוח מקבל קישור משלו.')
        ->and($completion->result['execution']['status'])->toBe('link_ready');
});

it('builds nothing on a turn the owner asked only to plan', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()], ['intent' => 'plan']), intakeFields());

    expect($completion->result['prefill_links'])->toBe([])
        ->and($completion->result['execution']['reason_codes'])->toBe(['intent_conflict']);
});

it('prepares at most five links in one message and says so for the rest', function () {
    $links = array_map(
        static fn (int $index): array => ['recipient' => "לקוח $index", 'fields' => [['ref' => 'b3', 'values' => [(string) (1000 * $index)], 'lock' => false]]],
        range(1, 6),
    );

    $result = (new FormChatTurnExecutor())->execute(
        ['title' => 'טופס', 'properties' => intakeFields()],
        linkAnswer($links),
        [],
        static fn (): array => [],
        null,
        ['share_url' => 'https://formy.co.il/forms/intake', 'visibility' => 'public', 'closed' => false, 'password' => false, 'signing_flow' => false, 'properties' => intakeFields()],
    );

    expect($result['prefill_links'])->toHaveCount(FormChatOperationSchemas::MAX_PREFILL_LINKS)
        ->and($result['execution']['reason_codes'])->toBe([FormChatPrefillLinks::TOO_MANY])
        ->and($result['execution']['status'])->toBe('partial');
});

it('holds the leak check over the finished form, whatever stage wrote it', function () {
    $before = intakeFields();
    $after = $before;
    $after[2]['prefill'] = '13000';

    expect(FormChatPrefillLinks::leakedDefaults($before, $after, ['13000' => true]))->toBeTrue()
        ->and(FormChatPrefillLinks::leakedDefaults($after, $after, ['13000' => true]))->toBeFalse()
        ->and(FormChatPrefillLinks::leakedDefaults($before, $after, []))->toBeFalse();
});

it('registers every reason code the capability can report', function () {
    expect(array_diff(FormChatPrefillLinks::REASON_CODES, FormChatResult::REASON_CODES))->toBe([])
        ->and(FormChatResult::STATUSES)->toContain('link_ready');
});

it('records only bounded execution metadata for a link turn', function () {
    $completion = runPrefillTurn(linkAnswer([danaLink()]), intakeFields());
    $audit = FormChatResult::auditMetadata($completion->result['execution']);

    expect($audit['status'])->toBe('link_ready')
        ->and(json_encode($audit))->not->toContain('13000')
        ->and(json_encode($audit))->not->toContain('http');
});

it('keeps the lock caveat true: a locked field takes any valid value the submission carries', function () {
    // The lock stops the value being changed in the form. Nothing ties what is
    // submitted to the link the owner sent, so an edited address arrives as a
    // valid answer — which is why every locked link says so, and why terms
    // that must not change go through the signing request instead. If this
    // ever starts failing, the lock has become tamper-proof and the caveat
    // (`lock_not_tamper_proof`) is the thing to change.
    $owner = $this->actingAsTierUser('lite');
    $form = $this->createForm($owner, $this->createUserWorkspace($owner), [
        'visibility' => 'public',
        'properties' => [
            array_replace(intakeFields()[1], ['disabled' => true]),
            array_replace(intakeFields()[2], ['disabled' => true]),
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'package' => 'חבילה 1',
        'price' => '1',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->first()->data)->toMatchArray(['package' => 'חבילה 1', 'price' => '1']);
});
