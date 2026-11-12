<?php

use App\Jobs\Form\GenerateAiFormChat;
use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\FormChat\FormChatFieldSettings;
use App\Service\AI\FormChat\FormChatOutputValidator;
use App\Service\AI\Prompts\Form\FormChatEditPrompt;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\Plans\PlanPolicy;

/*
 * The field settings only the chat writes: remembering a value on the
 * respondent's device, an input mask, a 12-hour clock, and which countries a
 * phone number may come from.
 *
 * Each is what the field editor's own control stores, and each has a rule the
 * save validator enforces. These run whole turns through the job — the same
 * executor, the same final validation — and assert the field that comes out,
 * because a schema-valid answer proves nothing about what the owner gets.
 */

function fieldSettingsTurn(array $operations, array $properties, string $prompt = 'עדכנו את השדה'): AiFormCompletion
{
    $user = test()->actingAsTierUser('lite');
    PlanPolicy::assertCanGenerateAi($user);
    $completion = AiFormCompletion::create([
        'user_id' => $user->id,
        'type' => AiFormCompletion::TYPE_FORM_CHAT,
        'form_prompt' => $prompt,
        'ip' => '127.0.0.1',
        'status' => AiFormCompletion::STATUS_PENDING,
        'context' => ['form' => ['title' => 'טופס', 'properties' => $properties]],
    ]);
    $answer = [
        'intent' => 'edit', 'summary' => 'עודכן.', 'answer' => null, 'limitations' => [],
        'operations' => $operations, 'form_operations' => [], 'form_title' => null,
        'needs_conditional_logic' => false, 'follow_ups' => [],
    ];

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

/** An update naming `$keys`, carrying `$settings` on a `$type` block. */
function fieldSettingsUpdate(string $ref, string $type, array $keys, array $settings): array
{
    return [
        'action' => 'update',
        'ref' => $ref,
        'changed_keys' => $keys,
        'block' => array_merge(['type' => $type, 'core' => ['name' => 'שדה']], $settings),
    ];
}

/** A `set_field_settings` operation: every setting null except `$settings`. */
function fieldSettingsOp(string $ref, array $settings): array
{
    return ['action' => 'set_field_settings', 'ref' => $ref]
        + $settings
        + array_fill_keys(array_keys(FormFieldSchemas::FIELD_SETTINGS), null);
}

function fieldSettingsResult(AiFormCompletion $completion, string $id): ?array
{
    foreach ($completion->result['properties'] ?? [] as $block) {
        if (($block['id'] ?? null) === $id) {
            return $block;
        }
    }

    return null;
}

const FIELD_SETTINGS_NAME = ['id' => 'reporter', 'type' => 'text', 'name' => 'שם המדווח'];

beforeEach(function () {
    // Production runs masks (`FORMY_V2_INPUT_MASKS`); the switch-off case
    // below sets it back on purpose.
    config(['formy.upstream_v2.input_masks' => true]);
});

it('lets a field remember its value on the respondent\'s device', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['remember_on_device' => true])],
        [FIELD_SETTINGS_NAME],
    );

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->result['execution']['validation'])->toBe('passed')
        ->and(fieldSettingsResult($completion, 'reporter'))->toBe(FIELD_SETTINGS_NAME + ['remember_on_device' => true]);
});

it('reports a field that already remembers its value as no change', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['remember_on_device' => true])],
        [FIELD_SETTINGS_NAME + ['remember_on_device' => true]],
    );

    expect($completion->result['execution']['status'])->toBe('no_change')
        ->and($completion->result['properties'])->toBeNull();
});

it('refuses to make a hidden or disabled field remember its value, and says why', function (array $field) {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['remember_on_device' => true])],
        [$field],
    );

    expect($completion->result['execution']['status'])->toBe('blocked')
        ->and($completion->result['execution']['reason_codes'])->toBe([FormChatFieldSettings::REMEMBER_NOT_ELIGIBLE])
        ->and($completion->result['properties'])->toBeNull();
})->with([
    'hidden' => [['id' => 'reporter', 'type' => 'text', 'name' => 'שם', 'hidden' => true]],
    'disabled' => [['id' => 'reporter', 'type' => 'email', 'name' => 'מייל', 'disabled' => true]],
    'multi-line' => [['id' => 'reporter', 'type' => 'text', 'name' => 'הערות', 'multi_lines' => true]],
]);

it('offers no remembering on a multiple-choice field at all', function () {
    // Not in the multi-select schema, so naming it is an invalid update
    // rather than an ineligible field.
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['remember_on_device' => true])],
        [['id' => 'reporter', 'type' => 'multi_select', 'name' => 'בחירה', 'multi_select' => ['options' => [['id' => 'a', 'name' => 'א']]]]],
    );

    expect($completion->result['execution']['reason_codes'])->toBe(['invalid_setting'])
        ->and($completion->result['properties'])->toBeNull();
});

it('does not hide a remembered field while it still remembers', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsUpdate('b1', 'text', ['hidden'], ['core' => ['name' => 'שדה', 'hidden' => true]])],
        [FIELD_SETTINGS_NAME + ['remember_on_device' => true]],
    );

    expect($completion->result['execution']['reason_codes'])->toBe([FormChatFieldSettings::REMEMBER_NOT_ELIGIBLE])
        ->and($completion->result['properties'])->toBeNull();
});

it('hides a remembered field when the same update stops remembering', function () {
    $completion = fieldSettingsTurn(
        [
            fieldSettingsUpdate('b1', 'text', ['hidden'], ['core' => ['name' => 'שדה', 'hidden' => true]]),
            fieldSettingsOp('b1', ['remember_on_device' => false]),
        ],
        [FIELD_SETTINGS_NAME + ['remember_on_device' => true]],
    );

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and(fieldSettingsResult($completion, 'reporter'))->toMatchArray(['hidden' => true, 'remember_on_device' => false]);
});

it('adds an Israeli mobile mask to a single-line field', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['input_mask' => '999-999-9999'])],
        [FIELD_SETTINGS_NAME],
    );

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and($completion->result['execution']['validation'])->toBe('passed')
        ->and(fieldSettingsResult($completion, 'reporter')['input_mask'])->toBe('999-999-9999');
});

it('refuses a mask that is not a pattern', function (string $mask) {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['input_mask' => $mask])],
        [FIELD_SETTINGS_NAME],
    );

    expect($completion->result['execution']['reason_codes'])->toBe([FormChatFieldSettings::INVALID_INPUT_MASK])
        ->and($completion->result['properties'])->toBeNull();
})->with(['050-###-####', '---', 'ddd-ddd-dddd']);

it('refuses a mask on a hidden-input field', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['input_mask' => '999999999'])],
        [FIELD_SETTINGS_NAME + ['secret_input' => true]],
    );

    expect($completion->result['execution']['reason_codes'])->toBe(['invalid_setting'])
        ->and($completion->result['properties'])->toBeNull();
});

it('masks a hidden-input field when the same update turns hidden input off', function () {
    $completion = fieldSettingsTurn(
        [
            fieldSettingsOp('b1', ['input_mask' => '999999999']),
            fieldSettingsUpdate('b1', 'text', ['secret_input'], ['secret_input' => false]),
        ],
        [FIELD_SETTINGS_NAME + ['secret_input' => true]],
    );

    expect(fieldSettingsResult($completion, 'reporter'))->toMatchArray(['input_mask' => '999999999', 'secret_input' => false]);
});

it('removes a mask when asked', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['input_mask' => ''])],
        [FIELD_SETTINGS_NAME + ['input_mask' => '999-999-9999']],
    );

    expect(fieldSettingsResult($completion, 'reporter'))->toBe(FIELD_SETTINGS_NAME);
});

it('refuses a mask where the installation has masks switched off', function () {
    config(['formy.upstream_v2.input_masks' => false]);

    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['input_mask' => '999-999-9999'])],
        [FIELD_SETTINGS_NAME],
    );

    expect($completion->result['execution']['reason_codes'])->toBe(['capability_unavailable'])
        ->and($completion->result['properties'])->toBeNull();
});

it('limits a phone field to Israeli numbers by storing every other country as unavailable', function () {
    $phone = ['id' => 'phone', 'type' => 'phone_number', 'name' => 'טלפון'];

    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['allowed_countries' => ['il'], 'unavailable_countries' => null])],
        [$phone],
    );

    $stored = fieldSettingsResult($completion, 'phone')['unavailable_countries'];
    expect($completion->result['execution']['status'])->toBe('changed')
        ->and($stored)->not->toContain('IL')
        ->and($stored)->toHaveCount(count(FormChatFieldSettings::countryCodes()) - 1)
        ->and($completion->result['outcomes'][0]['changed_keys'])->toBe(['unavailable_countries']);

    // And the listing reads it back the short way.
    expect(FormChatEditPrompt::readableSettings(fieldSettingsResult($completion, 'phone')))
        ->toMatchArray(['allowed_countries' => ['IL']])
        ->not->toHaveKey('unavailable_countries');
});

it('refuses a country the selector does not list', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['allowed_countries' => ['IL', 'XX'], 'unavailable_countries' => null])],
        [['id' => 'phone', 'type' => 'phone_number', 'name' => 'טלפון']],
    );

    expect($completion->result['execution']['reason_codes'])->toBe(['invalid_setting'])
        ->and($completion->result['properties'])->toBeNull();
});

it('opens a phone field to every country again', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['allowed_countries' => null, 'unavailable_countries' => []])],
        [['id' => 'phone', 'type' => 'phone_number', 'name' => 'טלפון', 'unavailable_countries' => ['IR', 'SY']]],
    );

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and(fieldSettingsResult($completion, 'phone'))->toBeArray()
        ->and(fieldSettingsResult($completion, 'phone'))->not->toHaveKey('unavailable_countries');
});

it('lands two settings for one field in the same turn', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['remember_on_device' => true]), fieldSettingsOp('b1', ['input_mask' => '999-999-9999'])],
        [FIELD_SETTINGS_NAME],
    );

    expect($completion->result['execution']['status'])->toBe('changed')
        ->and(fieldSettingsResult($completion, 'reporter'))->toMatchArray(['remember_on_device' => true, 'input_mask' => '999-999-9999']);
});

it('refuses a country list on a phone field that has no country selector', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['allowed_countries' => ['IL']])],
        [['id' => 'phone', 'type' => 'phone_number', 'name' => 'טלפון', 'use_simple_text_input' => true]],
    );

    expect($completion->result['execution']['reason_codes'])->toBe([FormChatFieldSettings::NOT_APPLICABLE])
        ->and($completion->result['properties'])->toBeNull();
});

it('refuses a time format on a date field that collects no time', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['time_format' => '12'])],
        [['id' => 'visit', 'type' => 'date', 'name' => 'תאריך']],
    );

    expect($completion->result['execution']['reason_codes'])->toBe([FormChatFieldSettings::NOT_APPLICABLE])
        ->and($completion->result['properties'])->toBeNull();
});

it('shows a time on a 12-hour clock, and stamps the zone the editor would when time is switched on', function () {
    $completion = fieldSettingsTurn(
        [
            fieldSettingsUpdate('b1', 'date', ['with_time'], ['with_time' => true]),
            fieldSettingsOp('b1', ['time_format' => '12']),
        ],
        [['id' => 'visit', 'type' => 'date', 'name' => 'מועד ביקור']],
    );

    expect(fieldSettingsResult($completion, 'visit'))->toMatchArray([
        'with_time' => true,
        'time_format' => '12',
        'timezone' => FormChatFieldSettings::DEFAULT_TIMEZONE,
    ]);
});

it('leaves a locked field alone', function () {
    $completion = fieldSettingsTurn(
        [fieldSettingsOp('b1', ['remember_on_device' => true])],
        [FIELD_SETTINGS_NAME + ['ai_locked' => true]],
    );

    expect($completion->result['execution']['reason_codes'])->toBe(['locked'])
        ->and($completion->result['properties'])->toBeNull();
});

it('adds a new field and sets its settings in the same turn, and the form still saves', function () {
    $completion = fieldSettingsTurn([[
        'action' => 'add',
        'after_ref' => null,
        'block' => [
            'type' => 'phone_number',
            'core' => ['ref' => 'mobile', 'name' => 'נייד', 'help' => '', 'hidden' => false, 'required' => true, 'placeholder' => '', 'width' => 'full', 'disabled' => false, 'prefill' => null, 'help_position' => null],
            'use_simple_text_input' => false,
        ],
    ], fieldSettingsOp('mobile', ['remember_on_device' => true, 'allowed_countries' => ['IL']])], [FIELD_SETTINGS_NAME]);

    $added = collect($completion->result['properties'])->firstWhere('name', 'נייד');
    expect($completion->result['execution']['status'])->toBe('changed')
        ->and($added['remember_on_device'])->toBeTrue()
        ->and($added['unavailable_countries'])->not->toContain('IL')
        ->and($added)->not->toHaveKey('allowed_countries')
        ->and(FormChatOutputValidator::validate([FIELD_SETTINGS_NAME], $completion->result['properties'])['valid'])->toBeTrue();
});
