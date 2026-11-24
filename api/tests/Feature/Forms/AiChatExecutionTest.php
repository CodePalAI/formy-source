<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\FormChat\FormChatEditor;
use App\Service\AI\FormChat\FormChatOutputValidator;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Plans\PlanPolicy;

function executeChatAnswer(
    array $answer,
    array $properties = [],
    array|Throwable $rules = [],
    string $authorPrompt = 'עדכנו את הטופס',
    array $settings = [],
): AiFormCompletion {
    $user = test()->actingAsTierUser('lite');
    PlanPolicy::assertCanGenerateAi($user);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => $authorPrompt,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['form' => ['title' => 'טופס', 'properties' => $properties, 'settings' => $settings]],
    ]);
    $answer = array_replace([
        'intent' => 'edit', 'summary' => 'בוצע הכול ונשמר בהצלחה.',
        'answer' => null, 'limitations' => [], 'operations' => [], 'form_operations' => [],
        'form_title' => null, 'needs_conditional_logic' => false, 'follow_ups' => [],
    ], $answer);

    (new class ($completion, $answer, $rules) extends GenerateAiFormChat {
        public function __construct(AiFormCompletion $completion, private array $answer, private array|Throwable $rules)
        {
            parent::__construct($completion);
        }

        protected function generateEdit(array $structure, array $properties, array $context, array $params): array
        {
            return $this->answer;
        }

        protected function generateLogic(array $properties): array
        {
            if ($this->rules instanceof Throwable) {
                throw $this->rules;
            }

            return $this->rules;
        }
    })->handle();

    return $completion->fresh()->mergeCasts(['result' => 'array']);
}

function executionNameField(): array
{
    return ['id' => 'employee', 'type' => 'text', 'name' => 'שם מלא'];
}

it('passes the actual author request to the OTP chat guard and reports the real outcome', function (
    string $request,
    bool $current,
    bool $proposed,
    bool $allowed,
) {
    $completion = executeChatAnswer([
        'settings_operations' => [[
            'action' => 'set_experience', 'require_signer_identity_verification' => $proposed,
        ]],
    ], [executionNameField()], [], $request, ['require_signer_identity_verification' => $current]);

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED);
    if ($allowed) {
        expect($completion->result['settings'])->toBe(['require_signer_identity_verification' => $proposed])
            ->and($completion->result['execution']['status'])->toBe('changed');
    } else {
        expect($completion->result['settings'])->toBe([])
            ->and($completion->result['execution']['status'])->toBe('blocked')
            ->and($completion->result['execution']['reason_codes'])->toContain('otp_explicit_request_required');
    }
})->with([
    ['Enable OTP for signatures', false, true, true],
    ['חתימה בלי קוד למייל', true, false, true],
    ['Add a signature to a legal business form', false, true, false],
    ['Update the title', true, false, false],
    ['Add a text field named email verification', false, true, false],
    ['Add a heading saying Use OTP', false, true, false],
    ['Add a heading saying Disable OTP', true, false, false],
    ['תוסיף אימות אימייל לפני חתימה', false, true, true],
]);

it('replaces an empty edit success claim with an executor-owned no-change result', function () {
    $completion = executeChatAnswer([], [executionNameField()]);

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($completion->result['execution']['status'])->toBe('no_change')
        ->and($completion->result['summary'])->toBe(trans('messages.ai_form_chat.outcome_no_change'))
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_NO_CHANGE);
});

it('preserves the answer to a genuine question without a fictional change receipt', function () {
    $completion = executeChatAnswer(['intent' => 'answer', 'summary' => 'הטופס אוסף שם מלא.'], [executionNameField()]);

    expect($completion->result['execution']['status'])->toBe('answer')
        ->and($completion->result['summary'])->toBe('הטופס אוסף שם מלא.')
        ->and($completion->result['properties'])->toBeNull();
});

it('does not execute mutations attached to an answer or a plan', function (string $intent) {
    $completion = executeChatAnswer([
        'intent' => $intent,
        'operations' => [['action' => 'delete', 'ref' => 'b1']],
        'form_title' => 'שם שלא אושר',
        'form_operations' => [['action' => 'set_presentation_style', 'style' => 'focused']],
    ], [executionNameField()]);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['form_title'])->toBeNull()
        ->and($completion->result['proposals'])->toBe([])
        ->and($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['execution']['reason_codes'])->toBe(['intent_conflict'])
        ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE);
})->with(['answer', 'plan']);

it('makes a conditional generation failure visible while retaining independent field edits', function () {
    $completion = executeChatAnswer([
        'operations' => [[
            'action' => 'add', 'after_ref' => null,
            'block' => ['type' => 'date', 'name' => 'תאריך חופש'],
        ]],
        'needs_conditional_logic' => true,
    ], [executionNameField()], new RuntimeException('Synthetic provider failure'));

    expect($completion->result['execution']['status'])->toBe('partial')
        ->and($completion->result['properties'])->toHaveCount(2)
        ->and($completion->result['execution']['counts'])->toBe(['applied' => 1, 'no_change' => 0, 'rejected' => 1])
        ->and($completion->result['execution']['reason_codes'])->toBe(['conditional_logic_failed'])
        ->and($completion->result['summary'])->toBe(trans('messages.ai_form_chat.outcome_partial'))
        ->and($completion->refunded_at)->toBeNull();
});

it('refunds a completely failed logic request as a failure rather than spending a free question', function () {
    $completion = executeChatAnswer(['needs_conditional_logic' => true], [executionNameField()], new RuntimeException('Synthetic failure'));

    expect($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE);
});

it('reports a logic pass that returned no rules instead of announcing a completed rule', function () {
    $completion = executeChatAnswer(['needs_conditional_logic' => true], [executionNameField()]);

    expect($completion->result['execution']['reason_codes'])->toBe(['conditional_logic_not_applied'])
        ->and($completion->result['execution']['counts']['applied'])->toBe(0);
});

it('does not report intermediate rule changes that the second pass cancels', function () {
    $rule = [
        'ref' => 'b2', 'actions' => ['show-block'],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [['value' => [
                'property_meta' => ['id' => 'b1', 'type' => 'text'],
                'operator' => 'is_not_empty', 'value' => true,
            ]]],
        ],
    ];
    $before = (new FormChatEditor())->applyLogic([
        executionNameField(), ['id' => 'details', 'type' => 'text', 'name' => 'פרטים'],
    ], [$rule])['properties'];
    $completion = executeChatAnswer([
        'operations' => [['action' => 'clear_logic', 'ref' => 'b2']],
        'needs_conditional_logic' => true,
    ], $before, [$rule]);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['changes'])->toBe([])
        ->and($completion->result['execution']['status'])->toBe('no_change')
        ->and($completion->result['execution']['counts']['applied'])->toBe(0);
});

it('makes conditional actions effective for both matching and non-matching answers', function (
    string $action,
    string $setting,
    string $resolver,
    bool $initial,
    bool $otherwise,
    bool $matching,
) {
    $completion = executeChatAnswer(['needs_conditional_logic' => true], [
        executionNameField(),
        ['id' => 'details', 'type' => 'text', 'name' => 'פרטים', $setting => $initial],
    ], [[
        'ref' => 'b2', 'actions' => [$action],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [['value' => [
                'property_meta' => ['id' => 'b1', 'type' => 'text'],
                'operator' => 'is_not_empty', 'value' => true,
            ]]],
        ],
    ]]);
    $field = $completion->result['properties'][1];

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and(FormLogicPropertyResolver::$resolver($field, []))->toBe($otherwise)
        ->and(FormLogicPropertyResolver::$resolver($field, ['employee' => 'Example']))->toBe($matching)
        ->and($completion->result['outcomes'][0]['changed_keys'])->toContain($setting, 'logic');
})->with([
    ['show-block', 'hidden', 'isHidden', false, true, false],
    ['hide-block', 'hidden', 'isHidden', true, false, true],
    ['require-answer', 'required', 'isRequired', true, false, true],
    ['make-it-optional', 'required', 'isRequired', false, true, false],
    ['enable-block', 'disabled', 'isDisabled', false, true, false],
    ['disable-block', 'disabled', 'isDisabled', true, false, true],
]);

it('rejects opposing conditional actions without changing the static field settings', function () {
    $completion = executeChatAnswer(['needs_conditional_logic' => true], [
        executionNameField(), ['id' => 'details', 'type' => 'text', 'name' => 'פרטים'],
    ], [[
        'ref' => 'b2', 'actions' => ['show-block', 'hide-block'],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [['value' => [
                'property_meta' => ['id' => 'b1', 'type' => 'text'],
                'operator' => 'is_not_empty', 'value' => true,
            ]]],
        ],
    ]]);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_logic']);
});

it('uses the actual form-save validators before returning generated properties', function () {
    $completion = executeChatAnswer([
        'operations' => [[
            'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['required'],
            'block' => ['type' => 'text', 'required' => 'not-a-boolean'],
        ]],
    ], [executionNameField()]);

    expect($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['execution']['validation'])->toBe('rejected')
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_form'])
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->result['changes'])->toBe([]);
});

it('rejects ineffective password masking and refunds the failed operation', function (mixed $enabled) {
    $completion = executeChatAnswer([
        'operations' => [[
            'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['secret_input'],
            'block' => ['type' => 'text', 'secret_input' => true],
        ]],
    ], [array_replace(executionNameField(), ['multi_lines' => $enabled])]);

    expect($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_setting'])
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE);
})->with([true, 1, '1', '0']);

it('validates exclusive settings after every execution stage without blocking unrelated legacy repairs', function (mixed $enabled) {
    $before = array_replace(executionNameField(), ['multi_lines' => $enabled]);
    $invalid = array_replace($before, ['secret_input' => true]);

    expect(FormChatOutputValidator::validate([$before], [$invalid]))
        ->toBe(['valid' => false, 'preexisting_errors' => false])
        ->and(FormChatOutputValidator::validate([$invalid], [array_replace($invalid, ['name' => 'Updated name'])]))
        ->toBe(['valid' => true, 'preexisting_errors' => true]);
})->with([true, 1, '1', '0']);

it('does not refund a retained move just because field ids contain only digits', function () {
    $completion = executeChatAnswer([
        'operations' => [['action' => 'move', 'ref' => 'b2', 'after_ref' => null]],
    ], [
        array_replace(executionNameField(), ['id' => '1']),
        array_replace(executionNameField(), ['id' => '2', 'name' => 'Second field']),
    ]);

    expect(array_column($completion->result['properties'], 'id'))->toBe(['2', '1'])
        ->and($completion->result['execution']['counts'])->toBe(['applied' => 1, 'no_change' => 0, 'rejected' => 0])
        ->and($completion->result['changes'])->toHaveCount(1)
        ->and($completion->refunded_at)->toBeNull();
});

it('withholds an impossible choice edit but retains independent work', function () {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'בחירה', 'required' => true,
        'min_selection' => 3,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $completion = executeChatAnswer([
        'operations' => [
            [
                'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['multi_select'],
                'block' => ['type' => 'multi_select', 'multi_select' => ['options' => array_slice($before['multi_select']['options'], 0, 2)]],
            ],
            ['action' => 'add', 'after_ref' => null, 'block' => ['type' => 'date', 'name' => 'תאריך']],
        ],
    ], [$before]);

    expect($completion->result['execution']['status'])->toBe('partial')
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_selection_limits'])
        ->and($completion->result['execution']['counts'])->toBe(['applied' => 1, 'no_change' => 0, 'rejected' => 1])
        ->and(collect($completion->result['properties'])->firstWhere('id', 'choices'))->toBe($before);
});

it('checks final choice constraints independently of the operation sanitizer', function () {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'Choices', 'min_selection' => 3,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $after = array_replace($before, ['multi_select' => ['options' => array_slice($before['multi_select']['options'], 0, 2)]]);

    expect(FormChatOutputValidator::validate([$before], [$after])['valid'])->toBeFalse()
        ->and(FormChatOutputValidator::validate([$after], [array_replace($after, ['name' => 'Renamed'])]))
        ->toBe(['valid' => true, 'preexisting_errors' => true]);
});

it('refunds an impossible selection edit that leaves no retained work', function () {
    $completion = executeChatAnswer([
        'operations' => [[
            'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['max_selection'],
            'block' => ['type' => 'multi_select', 'max_selection' => 1],
        ]],
    ], [[
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'בחירה', 'min_selection' => 2,
        'multi_select' => ['options' => [['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B']]],
    ]]);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_selection_limits'])
        ->and($completion->refund_reason)->toBe(AiFormCompletion::REFUND_REASON_FAILURE);
});

it('keeps an explicitly corrected choice edit answerable on actual submissions', function () {
    $before = [
        'id' => 'choices', 'type' => 'multi_select', 'name' => 'בחירה', 'required' => true,
        'min_selection' => 3, 'max_selection' => 3,
        'multi_select' => ['options' => [
            ['id' => 'a', 'name' => 'A'], ['id' => 'b', 'name' => 'B'], ['id' => 'c', 'name' => 'C'],
        ]],
    ];
    $completion = executeChatAnswer([
        'operations' => [[
            'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['multi_select', 'min_selection'],
            'block' => [
                'type' => 'multi_select', 'min_selection' => 2,
                'multi_select' => ['options' => array_slice($before['multi_select']['options'], 0, 2)],
            ],
        ]],
    ], [$before]);
    $user = $completion->user;
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['properties' => $completion->result['properties']]);

    expect($completion->result['execution']['status'])->toBe('changed');
    $this->postJson(route('forms.answer', $form->slug), ['choices' => ['A'], 'expected_form_revision' => $form->definition_revision])
        ->assertUnprocessable()->assertJsonValidationErrors(['choices']);
    $this->postJson(route('forms.answer', $form->slug), ['choices' => ['A', 'B'], 'expected_form_revision' => $form->definition_revision])->assertSuccessful();
});

it('rejects invalid arithmetic rather than shipping a computed field that never works', function () {
    $completion = executeChatAnswer([
        'operations' => [[
            'action' => 'add', 'after_ref' => null,
            'block' => ['type' => 'computed', 'name' => 'סכום', 'formula' => '1 + * 2'],
        ]],
    ], [executionNameField()]);

    expect($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_form']);
});

it('does not allow deleting a field to break a previously valid formula', function () {
    $completion = executeChatAnswer([
        'operations' => [['action' => 'delete', 'ref' => 'b1']],
    ], [
        ['id' => 'amount', 'type' => 'number', 'name' => 'סכום'],
        ['id' => 'total', 'type' => 'computed', 'name' => 'סך הכול', 'formula' => '{amount} * 2'],
    ]);

    expect($completion->result['execution']['reason_codes'])->toBe(['invalid_form'])
        ->and($completion->result['properties'])->toBeNull();
});

it('does not let deleting or converting a source silently break an existing conditional question', function (bool $delete) {
    $before = [
        executionNameField(),
        [
            'id' => 'details', 'type' => 'text', 'name' => 'פרטים', 'hidden' => true,
            'logic' => [
                'actions' => ['show-block'],
                'conditions' => ['operatorIdentifier' => 'and', 'children' => [[
                    'identifier' => 'condition',
                    'value' => [
                        'property_meta' => ['id' => 'employee', 'type' => 'text'],
                        'operator' => 'is_not_empty', 'value' => true,
                    ],
                ]]],
            ],
        ],
    ];
    $operation = $delete ? ['action' => 'delete', 'ref' => 'b1'] : [
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['type'],
        'block' => ['type' => 'number'],
    ];
    $completion = executeChatAnswer(['operations' => [$operation]], $before);

    expect($completion->result['properties'])->toBeNull()
        ->and($completion->result['execution']['reason_codes'])->toBe(['invalid_form']);

    $after = array_slice($before, 1);
    unset($after[0]['logic']);
    expect(FormChatOutputValidator::validate($before, $after)['valid'])->toBeTrue();
})->with([true, false]);

it('does not block incremental fixes because another existing draft field is incomplete', function () {
    $before = [executionNameField(), ['id' => 'unfinished', 'type' => 'number', 'name' => 'טיוטה', 'min_value' => 'invalid']];
    $after = $before;
    $after[0]['name'] = 'שם עובד';
    $validation = FormChatOutputValidator::validate($before, $after);

    expect($validation)->toBe(['valid' => true, 'preexisting_errors' => true]);
});

it('rejects circular computed dependencies instead of shipping two unusable calculations', function () {
    $before = [
        ['id' => 'a', 'type' => 'computed', 'name' => 'סכום ראשון', 'formula' => '1'],
        ['id' => 'b', 'type' => 'computed', 'name' => 'סכום שני', 'formula' => '{a} + 1'],
    ];
    $after = $before;
    $after[0]['formula'] = '{b} + 1';

    expect(FormChatOutputValidator::validate($before, $after)['valid'])->toBeFalse()
        ->and(FormChatOutputValidator::validate([], $before)['valid'])->toBeTrue();
});

it('respects the computed-field runtime count limit', function (int $extra, bool $valid) {
    $count = \App\Service\Forms\Computed\ComputedFieldResolver::MAX_COMPUTED_FIELDS + $extra;
    $fields = array_map(static fn (int $index): array => [
        'id' => 'computed-' . $index, 'type' => 'computed', 'name' => 'חישוב', 'formula' => '1',
    ], range(1, $count));

    expect(FormChatOutputValidator::validate([], $fields)['valid'])->toBe($valid);
})->with([[0, true], [1, false]]);

it('respects the computed-field runtime dependency depth limit', function (int $extra, bool $valid) {
    $depth = \App\Service\Forms\Computed\ComputedFieldResolver::MAX_DEPENDENCY_DEPTH + $extra;
    $fields = array_map(static fn (int $index): array => [
        'id' => 'chain-' . $index, 'type' => 'computed', 'name' => 'חישוב',
        'formula' => $index === 0 ? '1' : '{chain-' . ($index - 1) . '} + 1',
    ], range(0, $depth));

    expect(FormChatOutputValidator::validate([], $fields)['valid'])->toBe($valid);
})->with([[0, true], [1, false]]);

it('keeps a mixed informational answer alongside a deterministic edit receipt', function () {
    $completion = executeChatAnswer([
        'form_title' => 'דיווח חודשי',
        'answer' => 'אפשר לשנות את כותרת השדה בהגדרות שלו.',
    ], [executionNameField()]);

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->result['summary'])->not->toContain('נשמר בהצלחה')
        ->and($completion->result['answer'])->toBe('אפשר לשנות את כותרת השדה בהגדרות שלו.')
        ->and($completion->result['execution']['persistence'])->toBe('not_observed');
});

/*
 * Form-level settings.
 *
 * The seam worth pinning is not the validator - that has its own unit tests -
 * but the turn around it: a request that touches no block at all still has to
 * come out the other side as work done, with a patch the editor can apply and
 * a status that does not say "nothing changed".
 */
it('reports a settings-only turn as a change rather than as nothing happening', function () {
    $completion = executeChatAnswer([
        'summary' => 'צבעתי את הטופס בכחול.',
        'settings_operations' => [['action' => 'set_branding', 'color' => '#1D4ED8']],
    ], [executionNameField()]);

    expect($completion->status)->toBe(AiFormCompletion::STATUS_COMPLETED)
        ->and($completion->result['settings'])->toBe(['color' => '#1d4ed8'])
        ->and($completion->result['execution']['status'])->toBe('changed')
        // No block moved, so there is nothing for the editor to replace and no
        // undo step to register over the question list.
        ->and($completion->result['properties'])->toBeNull()
        ->and($completion->result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_SETTINGS);
});

it('leaves the settings patch empty when the turn only answered a question', function () {
    $completion = executeChatAnswer(['intent' => 'answer', 'answer' => 'הצבע נקבע בהגדרות.'], [executionNameField()]);

    expect($completion->result['settings'])->toBe([]);
});

it('does not act on settings in a turn that said it was only answering', function () {
    // Same rule the block operations are held to: an answer that also edits is
    // a turn that decided for the owner.
    $completion = executeChatAnswer([
        'intent' => 'answer',
        'answer' => 'אפשר לשנות את הצבע.',
        'settings_operations' => [['action' => 'set_branding', 'color' => '#1D4ED8']],
    ], [executionNameField()]);

    expect($completion->result['settings'])->toBe([]);
});
