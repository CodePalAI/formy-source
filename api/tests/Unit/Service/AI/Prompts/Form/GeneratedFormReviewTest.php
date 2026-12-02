<?php

use App\Rules\PropertyValidators\CorePropertyValidator;
use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Rules\PropertyValidators\SelectOptionsPropertyValidator;
use App\Rules\PropertyValidators\TypePropertyValidator;
use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Container\Container;
use Illuminate\Support\Facades\Facade;
use Illuminate\Translation\ArrayLoader;
use Illuminate\Translation\Translator;

/**
 * What a generated form has to survive between the model and the editor:
 * fields the renderer can draw, rules the runtime can actually evaluate, and
 * copy that still reads as one form once the untranslated half is gone. Every
 * case here is a shape the model was seen to produce.
 */
beforeEach(function () {
    $container = new Container();
    $container->singleton('translator', fn () => new Translator(new ArrayLoader(), 'en'));
    Container::setInstance($container);
    Facade::setFacadeApplication($container);

    $cache = new ReflectionProperty(LogicPropertyValidator::class, 'conditionMappingData');
    $cache->setAccessible(true);
    $cache->setValue(null, FormBlueprintSanitizer::conditionMapping());
});

afterEach(function () {
    $cache = new ReflectionProperty(LogicPropertyValidator::class, 'conditionMappingData');
    $cache->setAccessible(true);
    $cache->setValue(null, null);

    Facade::clearResolvedInstances();
    Facade::setFacadeApplication(null);
    Container::setInstance(null);
});

function reviewBlock(string $type, array $core = [], array $extra = []): array
{
    return array_merge([
        'type' => $type,
        'core' => array_merge([
            'ref' => null,
            'name' => 'שאלה',
            'help' => null,
            'hidden' => null,
            'required' => null,
            'placeholder' => null,
            'width' => null,
            'disabled' => null,
            'prefill' => null,
            'help_position' => null,
        ], $core),
    ], $extra);
}

function reviewErrors(array $blocks): array
{
    $validators = [
        new CorePropertyValidator(),
        new TypePropertyValidator(),
        new LogicPropertyValidator(),
        new SelectOptionsPropertyValidator(),
    ];

    $context = ['properties' => $blocks, 'workspace' => null];
    $errors = [];
    foreach ($blocks as $index => $block) {
        foreach ($validators as $validator) {
            foreach ($validator->validate($block, $index, $context) as $field => $message) {
                $errors["properties.{$index}.{$field}"] = $message;
            }
        }
    }

    return $errors;
}

function reviewField(array $blueprint, string $name): ?array
{
    return collect($blueprint['properties'])->firstWhere('name', $name);
}

function reviewCondition(string $ref, string $type, string $operator, mixed $value): array
{
    return [
        'identifier' => $ref,
        'value' => [
            'property_meta' => ['id' => $ref, 'type' => $type],
            'operator' => $operator,
            'value' => $value,
        ],
    ];
}

function reviewRule(string $target, array $children, array $actions = ['show-block'], string $operator = 'and'): array
{
    return [
        'ref' => $target,
        'conditions' => ['operatorIdentifier' => $operator, 'children' => $children],
        'actions' => $actions,
    ];
}

/**
 * A plan select, a start date, then the two follow-ups the rules aim at.
 */
function reviewLogicForm(FormBlueprintSanitizer $sanitizer, array $followup = []): array
{
    return $sanitizer->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('select', ['ref' => 'plan', 'name' => 'מסלול'], [
                'select' => ['options' => [['name' => 'סטודנט'], ['name' => 'פנסיונר'], ['name' => 'רגיל']]],
            ]),
            reviewBlock('date', ['ref' => 'start', 'name' => 'תאריך התחלה']),
            reviewBlock('text', array_merge(['ref' => 'proof', 'name' => 'אישור זכאות'], $followup)),
            reviewBlock('text', ['ref' => 'late', 'name' => 'שאלה מאוחרת']),
        ],
    ]);
}

// ---------------------------------------------------------------- logic

it('requires a revealed field the model marked required instead of dropping its rule', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(
        reviewLogicForm($sanitizer, ['required' => true]),
        [reviewRule('proof', [reviewCondition('plan', 'select', 'equals', 'סטודנט')])],
    );

    $proof = reviewField($blueprint, 'אישור זכאות');

    expect($proof['hidden'])->toBeTrue()
        ->and($proof['required'])->toBeFalse()
        ->and($proof['logic']['actions'])->toEqualCanonicalizing(['show-block', 'require-answer'])
        ->and(reviewErrors($blueprint['properties']))->toBe([]);
});

it('merges two reasons to show the same field into one either-of rule', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(reviewLogicForm($sanitizer), [
        reviewRule('proof', [reviewCondition('plan', 'select', 'equals', 'סטודנט')]),
        reviewRule('proof', [reviewCondition('plan', 'select', 'equals', 'פנסיונר')]),
    ]);

    $conditions = reviewField($blueprint, 'אישור זכאות')['logic']['conditions'];

    expect($conditions['operatorIdentifier'])->toBe('or')
        ->and(array_map(fn ($child) => $child['value']['value'], $conditions['children']))
        ->toBe(['סטודנט', 'פנסיונר'])
        ->and(reviewErrors($blueprint['properties']))->toBe([]);
});

it('keeps the first rule when a later one for the same field does something else', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(reviewLogicForm($sanitizer), [
        reviewRule('proof', [reviewCondition('plan', 'select', 'equals', 'סטודנט')]),
        reviewRule('proof', [reviewCondition('plan', 'select', 'equals', 'רגיל')], ['hide-block']),
    ]);

    $logic = reviewField($blueprint, 'אישור זכאות')['logic'];

    expect($logic['actions'])->toBe(['show-block'])
        ->and($logic['conditions']['children'])->toHaveCount(1);
});

it('never lets a field depend on one the respondent reaches after it', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(reviewLogicForm($sanitizer), [
        reviewRule('proof', [reviewCondition('late', 'text', 'is_not_empty', null)]),
    ]);

    expect(reviewField($blueprint, 'אישור זכאות'))->not->toHaveKey('logic');
});

it('maps an option id to the name the runtime compares, and drops an option that does not exist', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = reviewLogicForm($sanitizer);
    $optionId = $form['properties'][0]['select']['options'][1]['id'];

    $blueprint = $sanitizer->applyLogic($form, [
        reviewRule('proof', [reviewCondition('plan', 'select', 'equals', $optionId)]),
        reviewRule('late', [reviewCondition('plan', 'select', 'equals', 'חייל')]),
    ]);

    $condition = reviewField($blueprint, 'אישור זכאות')['logic']['conditions']['children'][0];

    expect($condition['value']['value'])->toBe('פנסיונר')
        ->and($condition['identifier'])->toBe($form['properties'][0]['id'])
        ->and(reviewField($blueprint, 'שאלה מאוחרת'))->not->toHaveKey('logic');
});

it('turns calendar-day comparisons into ones a stored date-time can satisfy', function (string $operator, string $value, ?string $operatorOut, ?string $valueOut) {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(reviewLogicForm($sanitizer), [
        reviewRule('proof', [reviewCondition('start', 'date', $operator, $value)]),
    ]);

    $proof = reviewField($blueprint, 'אישור זכאות');

    if ($operatorOut === null) {
        expect($proof)->not->toHaveKey('logic');

        return;
    }

    expect($proof['logic']['conditions']['children'][0]['value']['operator'])->toBe($operatorOut)
        ->and($proof['logic']['conditions']['children'][0]['value']['value'])->toBe($valueOut)
        ->and(reviewErrors($blueprint['properties']))->toBe([]);
})->with([
    // The answer is stored as "2026-03-01T00:00:00+02:00", never the bare day.
    'equals cannot hold' => ['equals', '2026-03-01', null, null],
    'on or before includes the day' => ['on_or_before', '2026-03-01', 'before', '2026-03-02'],
    'after excludes the day' => ['after', '2026-02-28', 'on_or_after', '2026-03-01'],
    'before stays' => ['before', '2026-03-01', 'before', '2026-03-01'],
    'not a date' => ['before', '2026-02-30', null, null],
]);

it('never generates a skip or a computed value', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(reviewLogicForm($sanitizer), [
        reviewRule('proof', [reviewCondition('plan', 'select', 'equals', 'סטודנט')], ['show-block', 'skip-to-page']),
        reviewRule('late', [reviewCondition('plan', 'select', 'equals', 'רגיל')], ['set-value']),
    ]);

    // The skip goes and the rule keeps what it can do; a rule that was only a
    // computed value has nothing left.
    expect(reviewField($blueprint, 'אישור זכאות')['logic']['actions'])->toBe(['show-block'])
        ->and(reviewField($blueprint, 'שאלה מאוחרת'))->not->toHaveKey('logic')
        ->and(reviewErrors($blueprint['properties']))->toBe([]);
});

it('keeps a nested group and drops only the broken branch of an either-of group', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $blueprint = $sanitizer->applyLogic(reviewLogicForm($sanitizer), [
        reviewRule('proof', [
            reviewCondition('plan', 'select', 'equals', 'סטודנט'),
            [
                'operatorIdentifier' => 'and',
                'children' => [
                    reviewCondition('plan', 'select', 'equals', 'פנסיונר'),
                    reviewCondition('start', 'date', 'before', '2026-01-01'),
                ],
            ],
            reviewCondition('plan', 'select', 'equals', 'לא קיים'),
        ], ['show-block'], 'or'),
    ]);

    $children = reviewField($blueprint, 'אישור זכאות')['logic']['conditions']['children'];

    expect($children)->toHaveCount(2)
        ->and($children[1]['operatorIdentifier'])->toBe('and')
        ->and($children[1]['children'])->toHaveCount(2)
        ->and(reviewErrors($blueprint['properties']))->toBe([]);
});

// ---------------------------------------------------------------- fields

it('stores a choice prefill as the option name the field submits', function () {
    $blueprint = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('select', ['name' => 'מסלול', 'prefill' => 'רגיל'], [
                'select' => ['options' => [['name' => 'רגיל'], ['name' => 'מורחב']]],
            ]),
            reviewBlock('multi_select', ['name' => 'תחומים', 'prefill' => 'ספורט, מוזיקה, שחמט'], [
                'multi_select' => ['options' => [['name' => 'ספורט'], ['name' => 'מוזיקה']]],
            ]),
            reviewBlock('select', ['name' => 'עיר', 'prefill' => 'אילת'], [
                'select' => ['options' => [['name' => 'חיפה']]],
            ]),
        ],
    ]);

    expect(reviewField($blueprint, 'מסלול')['prefill'])->toBe('רגיל')
        ->and(reviewField($blueprint, 'תחומים')['prefill'])->toBe(['ספורט', 'מוזיקה'])
        ->and(reviewField($blueprint, 'עיר'))->not->toHaveKey('prefill');
});

it('settles date modes the picker cannot combine', function () {
    $blueprint = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('date', ['name' => 'טווח עם שעות'], ['date_range' => true, 'with_time' => true]),
            reviewBlock('date', ['name' => 'טווח מהיום'], ['date_range' => true, 'prefill_today' => true]),
            reviewBlock('date', ['name' => 'שעה', 'prefill' => '2026-01-01'], ['time_only' => true]),
        ],
    ]);

    $range = reviewField($blueprint, 'טווח עם שעות');
    $today = reviewField($blueprint, 'טווח מהיום');

    // The range picker has times; only hours-only mode excludes them.
    expect($range['date_range'])->toBeTrue()
        ->and($range['with_time'])->toBeTrue()
        ->and($today['date_range'])->toBeTrue()
        ->and($today)->not->toHaveKey('prefill_today')
        ->and(reviewField($blueprint, 'שעה'))->not->toHaveKey('prefill')
        ->and(reviewErrors($blueprint['properties']))->toBe([]);
});

it('keeps one option per label', function () {
    $blueprint = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('select', ['name' => 'מידה'], [
                'select' => ['options' => [['name' => 'S'], ['name' => 'M'], ['name' => ' M '], ['name' => 'L']]],
            ]),
        ],
    ]);

    $options = reviewField($blueprint, 'מידה')['select']['options'];

    expect(array_column($options, 'name'))->toBe(['S', 'M', 'L'])
        ->and(array_unique(array_column($options, 'id')))->toHaveCount(3);
});

it('keeps a scale and a rating within what the renderer draws', function () {
    $blueprint = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('scale', ['name' => 'אחוזים'], ['scale_min_value' => 0, 'scale_max_value' => 100, 'scale_step_value' => 1]),
            reviewBlock('scale', ['name' => 'צעד שבור'], ['scale_min_value' => 1, 'scale_max_value' => 5, 'scale_step_value' => 0]),
            reviewBlock('rating', ['name' => 'כוכבים'], ['rating_max_value' => 50]),
        ],
    ]);

    $percent = reviewField($blueprint, 'אחוזים');
    $buttons = floor(($percent['scale_max_value'] - $percent['scale_min_value']) / $percent['scale_step_value']) + 1;

    expect($buttons)->toBeLessThanOrEqual(20)
        ->and(reviewField($blueprint, 'צעד שבור')['scale_step_value'])->toBe(1)
        ->and(reviewField($blueprint, 'כוכבים')['rating_max_value'])->toBe(10);
});

it('hides a field whose answer the server generates', function () {
    $blueprint = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('text', ['name' => 'מספר פנייה', 'required' => true], ['generates_uuid' => true]),
        ],
    ]);

    $field = reviewField($blueprint, 'מספר פנייה');

    expect($field['hidden'])->toBeTrue()
        ->and($field['required'])->toBeFalse();
});

it('cleans a matrix and drops one with nothing to answer', function () {
    $blueprint = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            reviewBlock('matrix', ['name' => 'שביעות רצון'], ['rows' => ['שירות', ' שירות ', '', 'מחיר'], 'columns' => ['טוב', 'רע']]),
            reviewBlock('matrix', ['name' => 'ריקה'], ['rows' => ['שירות'], 'columns' => []]),
        ],
    ]);

    $matrix = reviewField($blueprint, 'שביעות רצון');

    expect($matrix)->not->toBeNull()
        ->and($matrix['rows'])->toBe(['שירות', 'מחיר'])
        ->and($matrix['columns'])->toBe(['טוב', 'רע'])
        ->and(reviewField($blueprint, 'ריקה'))->toBeNull();
});

// ---------------------------------------------------------------- copy

function reviewProcess(array $output): array
{
    // The constructor reaches for an OpenAI client; only the output pipeline
    // is under test.
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'טופס הרשמה לחוג';
    $prompt->params = ['presentation_style' => 'classic'];

    return $prompt->processOutput($output);
}

it('only strips quotes that wrap the whole title', function (string $title, string $expected) {
    $form = reviewProcess([
        'title' => $title,
        'properties' => [reviewBlock('text', ['name' => 'שם מלא'])],
    ]);

    expect($form['title'])->toBe($expected);
})->with([
    'wrapped' => ['"הרשמה לחוג"', 'הרשמה לחוג'],
    'quoted at both ends only' => ['"יום כיף" – הרשמה לשכבה ז\'', '"יום כיף" – הרשמה לשכבה ז\''],
]);

it('drops English tags and a link whose button label was dropped', function () {
    $form = reviewProcess([
        'title' => 'הרשמה לחוג',
        'properties' => [reviewBlock('text', ['name' => 'שם מלא'])],
        'tags' => ['הרשמה', 'registration', 'חוגים'],
        'success_cta_text' => 'Visit our website',
        'success_cta_url' => 'https://example.com',
    ]);

    expect($form['tags'])->toBe(['הרשמה', 'חוגים'])
        ->and($form)->not->toHaveKey('success_cta_text')
        ->and($form)->not->toHaveKey('success_cta_url');
});

it('completes a notification whose English half was dropped', function () {
    $container = Container::getInstance();
    $container->singleton('translator', function () {
        $loader = new ArrayLoader();
        $loader->addMessages('he', 'messages', [
            'ai_form_chat' => [
                'owner_notification_subject' => 'הגשה חדשה: :formName',
                'owner_notification_content' => '<p>התקבלה הגשה חדשה ל:formName.</p>',
            ],
        ]);

        return new Translator($loader, 'he');
    });

    $form = reviewProcess([
        'title' => 'הרשמה לחוג',
        'properties' => [reviewBlock('text', ['name' => 'שם מלא'])],
        'notifications' => [
            'owner_notification' => [
                'subject' => 'New registration',
                'email_content' => '<p>נרשם משתתף חדש.</p>',
            ],
        ],
    ]);

    expect($form['notifications']['owner_notification'])->toEqual([
        'subject' => 'הגשה חדשה: הרשמה לחוג',
        'email_content' => '<p>נרשם משתתף חדש.</p>',
    ]);
});
