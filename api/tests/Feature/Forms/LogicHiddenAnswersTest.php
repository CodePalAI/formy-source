<?php

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Forms\FormLogicPropertyResolver;
use App\Service\Forms\FormSubmissionFormatter;
use App\Service\Forms\FormSubmissionProcessor;
use App\Service\Forms\LogicHiddenAnswers;
use Illuminate\Support\Str;

/**
 * A respondent who answers a question, then changes the choice that showed
 * it, no longer sees the question, but the browser still holds the answer
 * and sends it. It must not be stored, and neither the email nor the PDF may
 * print it: the email always left it out, and the stored response and the
 * PDF now agree with the email. The same goes for an answer on a page the
 * respondent's route skipped, and neither kind counts in a total: the total
 * the respondent sees is the one stored, and it adds up the answers stored.
 *
 * The fixture is shared with the client, whose pruning helper, totals and
 * PDF block builder assert the same cases, so the screen, the email and the
 * PDF cannot drift.
 *
 * @see client/test/fixtures/logic-hidden-parity.json
 * @see client/test/unit/logic-hidden-parity.test.ts
 */
function logicHiddenParity(): array
{
    static $fixture = null;

    return $fixture ??= json_decode(
        file_get_contents(__DIR__ . '/../../../../client/test/fixtures/logic-hidden-parity.json'),
        true,
        512,
        JSON_THROW_ON_ERROR,
    );
}

function logicHiddenParityCases(bool $submittedOnly = false): array
{
    return collect(logicHiddenParity()['cases'])
        ->filter(fn (array $case) => ! $submittedOnly || $case['submit'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

function logicHiddenParityForm(): Form
{
    $form = new Form();
    $form->properties = logicHiddenParity()['properties'];

    return $form;
}

/**
 * The ids of the answered fields the notification email lists.
 */
function emailedFieldIds(Form $form, array $data, bool $withHiddenFields = false): array
{
    $formatter = (new FormSubmissionFormatter($form, $data))->outputStringsOnly();
    if ($withHiddenFields) {
        $formatter->showHiddenFields();
    }

    return collect($formatter->getFieldsWithValue())->pluck('id')->values()->all();
}

function logicHiddenFormFields(array $data): array
{
    return array_intersect_key($data, array_flip(collect(logicHiddenParity()['properties'])->pluck('id')->all()));
}

function countedParityCases(bool $submittedOnly = false): array
{
    return collect(logicHiddenParity()['counted']['cases'])
        ->filter(fn (array $case) => ! $submittedOnly || $case['submit'])
        ->mapWithKeys(fn (array $case) => [$case['name'] => [$case]])
        ->all();
}

function countedParityCase(int $index): array
{
    return logicHiddenParity()['counted']['cases'][$index];
}

/**
 * The stored answers to the counted fixture's questions, without its total.
 */
function countedFormFields(array $data): array
{
    $ids = collect(logicHiddenParity()['counted']['properties'])
        ->reject(fn (array $property) => $property['type'] === 'computed')
        ->pluck('id');

    return array_intersect_key($data, array_flip($ids->all()));
}

function logicHiddenCondition(string $fieldId, string $type, mixed $value, string $operator = 'equals'): array
{
    return [
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => $fieldId,
            'value' => ['operator' => $operator, 'property_meta' => ['id' => $fieldId, 'type' => $type], 'value' => $value],
        ]],
    ];
}

it('finds the same hidden answers as the browser', function (array $case) {
    $hidden = array_keys(LogicHiddenAnswers::fieldIds(logicHiddenParity()['properties'], $case['answers']));
    $expected = $case['hidden_by_rules'];
    sort($hidden);
    sort($expected);

    expect($hidden)->toBe($expected);
})->with(logicHiddenParityCases());

it('stores only the answers the respondent left visible', function (array $case) {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['properties'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $case['answers'] + [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $stored = $form->submissions()->sole()->data;
    expect(logicHiddenFormFields($stored))->toEqual($case['stored'])
        ->and(emailedFieldIds($form, $stored))->toBe($case['shown'])
        ->and(emailedFieldIds($form, $stored, true))->toBe($case['shown_with_hidden']);
})->with(logicHiddenParityCases(submittedOnly: true));

it('lists the same fields in the email as the PDF prints', function (array $case) {
    $form = logicHiddenParityForm();

    expect(emailedFieldIds($form, $case['stored']))->toBe($case['shown'])
        ->and(emailedFieldIds($form, $case['stored'], true))->toBe($case['shown_with_hidden']);
})->with(logicHiddenParityCases());

it('reads a field with no hidden flag as visible until its rule hides it', function () {
    $color = collect(logicHiddenParity()['properties'])->firstWhere('id', 'color');

    expect($color)->not->toHaveKey('hidden')
        ->and(FormLogicPropertyResolver::isHidden($color, ['car' => 'לא']))->toBeTrue()
        ->and(FormLogicPropertyResolver::isHidden($color, ['car' => 'כן']))->toBeFalse()
        ->and(FormLogicPropertyResolver::isHidden($color, []))->toBeFalse();
});

it('drops a hidden answer from a saved draft too', function () {
    $user = $this->createUserOnTier('basic');
    $this->actingAsUser($user);
    // A draft is saved only once a field with a real (uuid) id has a value.
    $name = (string) Str::uuid();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => [
            ...logicHiddenParity()['properties'],
            ['id' => $name, 'name' => 'שם', 'type' => 'text', 'hidden' => false],
        ],
        'enable_partial_submissions' => true,
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        $name => 'דנה', 'car' => 'לא', 'plate' => '12-345-67', 'notes' => 'טיוטה',
        'is_partial' => true, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $draft = $form->submissions()->sole();
    expect($draft->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($draft->data[$name])->toBe('דנה')
        ->and(logicHiddenFormFields($draft->data))->toEqual(['car' => 'לא', 'notes' => 'טיוטה']);
});

it('drops an answer the respondent hid when they edit their response', function () {
    $user = $this->actingAsBusinessUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['properties'],
        'editable_submissions' => true,
    ]);
    $first = $this->postJson(route('forms.answer', $form->slug), [
        'car' => 'כן', 'plate' => '12-345-67', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    expect($form->submissions()->sole()->data['plate'])->toBe('12-345-67');

    $this->postJson(route('forms.answer', $form->slug), [
        'car' => 'לא', 'plate' => '12-345-67',
        'submission_id' => $first->json('submission_id'),
        'expected_submission_revision' => $first->json('submission_revision'),
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->count())->toBe(1)
        ->and(logicHiddenFormFields($form->submissions()->sole()->data))->toEqual(['car' => 'לא']);
});

it('keeps what the owner enters into a field the rules hide', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['properties'],
    ]);
    $this->postJson(route('forms.answer', $form->slug), [
        'car' => 'לא', 'notes' => 'שלום', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();

    $this->putJson(route('open.forms.submissions.update', [$form->id, $submission->id]), [
        'car' => 'לא', 'plate' => '12-345-67', 'notes' => 'שלום',
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertSuccessful();

    expect($submission->refresh()->data['plate'])->toBe('12-345-67');
});

it('drops a hidden answer and counts it in no total, nor in what the total reveals', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['properties' => [
        ['id' => 'gate', 'name' => 'יש תוספת?', 'type' => 'select', 'hidden' => false,
            'select' => ['options' => [['id' => 'gate-yes', 'name' => 'כן'], ['id' => 'gate-no', 'name' => 'לא']]]],
        ['id' => 'a', 'name' => 'בסיס', 'type' => 'number', 'hidden' => false],
        ['id' => 'b', 'name' => 'תוספת', 'type' => 'number', 'hidden' => false,
            'logic' => ['conditions' => logicHiddenCondition('gate', 'select', 'לא'), 'actions' => ['hide-block']]],
        ['id' => 'total', 'name' => 'סך הכל', 'type' => 'computed', 'formula' => '{a} + {b}'],
        ['id' => 'reward', 'name' => 'פרס', 'type' => 'text', 'hidden' => true,
            'logic' => ['conditions' => logicHiddenCondition('total', 'computed', 5, 'greater_than'), 'actions' => ['show-block']]],
    ]]);

    $this->postJson(route('forms.answer', $form->slug), [
        'gate' => 'לא', 'a' => 2, 'b' => 5, 'reward' => 'שובר', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $this->postJson(route('forms.answer', $form->slug), [
        'gate' => 'כן', 'a' => 1, 'b' => 1, 'reward' => 'שובר', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    // Without `b` the total has nothing to add up, so the respondent saw it
    // empty, and the reward it would have revealed stayed hidden.
    [$hiddenExtra, $smallTotal] = $form->submissions()->orderBy('id')->get()->pluck('data')->all();
    expect($hiddenExtra)->not->toHaveKey('b')
        ->and($hiddenExtra['total'] ?? null)->toBeNull()
        ->and($hiddenExtra)->not->toHaveKey('reward')
        ->and($smallTotal['b'])->toEqual(1)
        ->and($smallTotal['total'])->toEqual(2)
        ->and($smallTotal)->not->toHaveKey('reward');
});

it('excludes and counts the same answers as the browser', function (array $case) {
    $form = new Form();
    $form->properties = logicHiddenParity()['counted']['properties'];

    ['excluded' => $excluded, 'computed' => $computed] = LogicHiddenAnswers::resolve($form, $case['answers']);
    $excluded = array_keys($excluded);
    $expected = $case['excluded'];
    sort($excluded);
    sort($expected);

    expect($excluded)->toBe($expected)
        ->and($computed)->toEqual($case['computed']);
})->with(countedParityCases());

it('stores the answers the route kept, and the total of exactly those', function (array $case) {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['counted']['properties'],
    ]);

    $this->postJson(route('forms.answer', $form->slug), $case['answers'] + [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $stored = $form->submissions()->sole()->data;
    expect(countedFormFields($stored))->toEqual($case['stored'])
        // The total the respondent saw is the one stored...
        ->and($stored['total'])->toEqual($case['computed']['total'])
        // ...and it is the total of the answers stored.
        ->and(app(ComputedFieldResolver::class)->resolveForForm($form, $stored)['total'])->toEqual($stored['total']);
})->with(countedParityCases(submittedOnly: true));

it('asks for nothing that only a dropped answer\'s total reveals', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['properties' => [
        ...logicHiddenParity()['counted']['properties'],
        ['id' => 'vip', 'name' => 'שם לחשבונית', 'type' => 'text', 'hidden' => true, 'required' => true, 'logic' => [
            'conditions' => logicHiddenCondition('total', 'computed', 70, 'greater_than'),
            'actions' => ['show-block'],
        ]],
    ]]);
    // The quantity the respondent hid would have made the total 80; the
    // total they saw was 50, which never showed the required question.
    $case = countedParityCase(2);

    $this->postJson(route('forms.answer', $form->slug), $case['answers'] + [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $stored = $form->submissions()->sole()->data;
    expect($stored['total'])->toEqual(50)
        ->and($stored)->not->toHaveKey('qty');
});

it('drops the answers on a page the respondent\'s edit skips', function () {
    $user = $this->actingAsBusinessUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['counted']['properties'],
        'editable_submissions' => true,
    ]);
    [$business, $private] = [countedParityCase(0), countedParityCase(1)];
    $first = $this->postJson(route('forms.answer', $form->slug), $business['answers'] + [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    expect($form->submissions()->sole()->data['company'])->toBe('אקמה');

    $this->postJson(route('forms.answer', $form->slug), $private['answers'] + [
        'submission_id' => $first->json('submission_id'),
        'expected_submission_revision' => $first->json('submission_revision'),
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $stored = $form->submissions()->sole()->data;
    expect($form->submissions()->count())->toBe(1)
        ->and(countedFormFields($stored))->toEqual($private['stored'])
        ->and($stored['total'])->toEqual(80);
});

it('keeps and counts every answer the owner enters', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['counted']['properties'],
    ]);
    $case = countedParityCase(2);
    $this->postJson(route('forms.answer', $form->slug), $case['answers'] + [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
    $submission = $form->submissions()->sole();
    expect(countedFormFields($submission->data))->toEqual($case['stored']);

    $this->putJson(route('open.forms.submissions.update', [$form->id, $submission->id]), $case['answers'] + [
        'expected_form_revision' => $form->definition_revision,
        'expected_submission_revision' => $submission->submission_revision,
    ])->assertSuccessful();

    $data = $submission->refresh()->data;
    expect(countedFormFields($data))->toEqual($case['answers'])
        ->and($data['total'])->toEqual(80);
});

it('skips no page of a focused form, so keeps its answers', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['counted']['properties'],
        'presentation_style' => 'focused',
    ]);
    $case = countedParityCase(1);

    $this->postJson(route('forms.answer', $form->slug), $case['answers'] + [
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect(countedFormFields($form->submissions()->sole()->data))->toEqual($case['answers']);
});

it('keeps the value a rule sets on a field it also hides', function () {
    $user = $this->actingAsUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), ['properties' => [
        ...logicHiddenParity()['properties'],
        ['id' => 'track', 'name' => 'מסלול', 'type' => 'text', 'hidden' => false, 'logic' => [
            'conditions' => logicHiddenCondition('car', 'select', 'לא'),
            'actions' => ['hide-block', 'set-value'],
            'setValue' => ['source' => 'literal', 'value' => 'הסעה'],
        ]],
    ]]);

    $this->postJson(route('forms.answer', $form->slug), [
        'car' => 'לא', 'track' => 'עצמאי', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->sole()->data['track'])->toBe('הסעה');
});

it('reads the redirect and the conditional ending without the hidden answers', function () {
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user), [
        'properties' => logicHiddenParity()['properties'],
        'redirect_url' => 'https://example.com/?plate=<span mention mention-field-id="plate"></span>',
    ]);
    $processor = new FormSubmissionProcessor();

    expect($processor->getRedirectData($form, ['car' => 'לא', 'plate' => '12-345-67']))
        ->toBe(['redirect' => true, 'redirect_url' => 'https://example.com/?plate='])
        ->and($processor->getRedirectData($form, ['car' => 'כן', 'plate' => '12-345-67']))
        ->toBe(['redirect' => true, 'redirect_url' => 'https://example.com/?plate=12-345-67']);

    $form->ending_rules = [[
        'action' => 'message',
        'conditions' => logicHiddenCondition('plate', 'text', true, 'is_not_empty'),
        'submitted_text' => '<p>נתראה בחניון.</p>',
    ]];

    expect($processor->getRedirectData($form, ['car' => 'לא', 'plate' => '12-345-67']))
        ->not->toHaveKey('submitted_text')
        ->and($processor->getRedirectData($form, ['car' => 'כן', 'plate' => '12-345-67']))
        ->toBe(['redirect' => false, 'submitted_text' => '<p>נתראה בחניון.</p>']);
});

it('never prunes a field whose rule cannot hide it', function (array $field) {
    expect(LogicHiddenAnswers::canBeHidden($field))->toBeFalse();
})->with([
    'a text block' => [['id' => 'x', 'type' => 'nf-text', 'hidden' => false,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['hide-block']]]],
    'a computed total' => [['id' => 'x', 'type' => 'computed', 'hidden' => false,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['hide-block']]]],
    'a PDF-only field' => [['id' => 'x', 'type' => 'text', 'hidden' => false, 'pdf_display_mode' => 'pdf_only',
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['hide-block']]]],
    'a rule that only requires it' => [['id' => 'x', 'type' => 'text', 'hidden' => false,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['require-answer']]]],
    'a hidden field a rule hides again' => [['id' => 'x', 'type' => 'text', 'hidden' => true,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['hide-block']]]],
    'a rule with no conditions' => [['id' => 'x', 'type' => 'text', 'hidden' => false,
        'logic' => ['conditions' => null, 'actions' => ['hide-block']]]],
    'a rule that also sets its value' => [['id' => 'x', 'type' => 'text', 'hidden' => false,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['hide-block', 'set-value']]]],
    'a generated reference number' => [['id' => 'x', 'type' => 'text', 'hidden' => false, 'generates_auto_increment_id' => true,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'לא'), 'actions' => ['hide-block']]]],
    'a generated id' => [['id' => 'x', 'type' => 'text', 'hidden' => true, 'generates_uuid' => true,
        'logic' => ['conditions' => logicHiddenCondition('car', 'select', 'כן'), 'actions' => ['show-block']]]],
]);

it('keeps an answer whose rule cannot be read', function () {
    $properties = [
        ['id' => 'car', 'name' => 'רכב', 'type' => 'text', 'hidden' => false],
        ['id' => 'plate', 'name' => 'מספר', 'type' => 'text', 'hidden' => false, 'logic' => [
            'conditions' => ['operatorIdentifier' => 'xor', 'children' => [['identifier' => 'car', 'value' => ['operator' => 'no_such_operator', 'property_meta' => ['id' => 'car', 'type' => 'text'], 'value' => 'x']]]],
            'actions' => ['hide-block'],
        ]],
    ];

    expect(LogicHiddenAnswers::fieldIds($properties, ['car' => 'x', 'plate' => '12-345-67']))->toBe([]);
});
