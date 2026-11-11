<?php

use App\Rules\PropertyValidators\CorePropertyValidator;
use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Rules\PropertyValidators\SelectOptionsPropertyValidator;
use App\Rules\PropertyValidators\TypePropertyValidator;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\AI\HebrewUserCopyGuard;
use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use Illuminate\Container\Container;
use Illuminate\Support\Facades\Facade;
use Illuminate\Translation\ArrayLoader;
use Illuminate\Translation\Translator;

/**
 * The sanitizer's whole promise is that whatever the model returns, the result
 * is savable. These tests hold it to that against the real production
 * validators - the same objects FormPropertiesRule runs on every save - rather
 * than against a restatement of their rules.
 */
beforeEach(function () {
    // These validators are production code that expects a booted app, but this
    // suite does not boot one. Give them the two things they actually reach
    // for: a translator (for error messages) and the condition mapping.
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

/**
 * Run the blocks through the same validators, in the same order, that
 * FormPropertiesRule uses when a form is saved.
 */
function validationErrors(array $blocks): array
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

/**
 * A deliberately hostile generation: every field configured, plus the mistakes
 * a model plausibly makes - nulls for "not set", an operator that belongs to a
 * different field type, an action illegal for a layout block, a condition
 * pointing at a block that does not exist, and an oversized file limit.
 */
function hostileBlock(string $type, array $core = [], array $extra = []): array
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

function hostileBlueprint(): array
{
    return [
        'title' => 'טופס הרשמה לכנס',
        'properties' => [
            hostileBlock('text', [
                'ref' => 'full_name',
                'name' => 'שם מלא',
                'required' => true,
                'placeholder' => 'ישראל ישראלי',
                'width' => 'full',
                'help_position' => 'below_input',
            ]),
            hostileBlock('email', [
                'ref' => 'email',
                'name' => 'דואר אלקטרוני',
                'required' => true,
            ]),
            hostileBlock('select', [
                'ref' => 'ticket',
                'name' => 'סוג כרטיס',
                'required' => true,
            ], [
                'select' => ['options' => [['name' => 'רגיל'], ['name' => 'פרימיום']]],
                'without_dropdown' => true,
            ]),
            hostileBlock('files', [
                'ref' => 'cv',
                'name' => 'קורות חיים',
            ], [
                'multiple' => false,
                // Dots, mixed case and stray spaces are what the model actually
                // emits; the stored format is a bare comma-separated list.
                'allowed_file_types' => '.PDF, docx',
                // Far above the ceiling the product allows.
                'max_file_size' => 999999,
            ]),
            hostileBlock('nf-text', [
                'ref' => 'notice',
                'name' => 'הודעה',
            ], [
                'content' => '<p>נשמח לראותכם.</p>',
            ]),
        ],
    ];
}

function hostileLogicRules(): array
{
    return [
        // Legal: show a layout block when a select equals an option.
        [
            'ref' => 'notice',
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'ticket',
                    'value' => [
                        'property_meta' => ['id' => 'ticket', 'type' => 'select'],
                        'operator' => 'equals',
                        'value' => 'פרימיום',
                    ],
                ]],
            ],
            'actions' => ['show-block'],
        ],
        // Illegal action: a layout block cannot be made required.
        [
            'ref' => 'notice',
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'ticket',
                    'value' => [
                        'property_meta' => ['id' => 'ticket', 'type' => 'select'],
                        'operator' => 'equals',
                        'value' => 'רגיל',
                    ],
                ]],
            ],
            'actions' => ['require-answer'],
        ],
        // Illegal operator: `contains` belongs to multi_select, not select.
        [
            'ref' => 'cv',
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'ticket',
                    'value' => [
                        'property_meta' => ['id' => 'ticket', 'type' => 'select'],
                        'operator' => 'contains',
                        'value' => 'פרימיום',
                    ],
                ]],
            ],
            'actions' => ['show-block'],
        ],
        // Dangling reference: no such block survived sanitising.
        [
            'ref' => 'nonexistent_block',
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'ticket',
                    'value' => [
                        'property_meta' => ['id' => 'ticket', 'type' => 'select'],
                        'operator' => 'equals',
                        'value' => 'רגיל',
                    ],
                ]],
            ],
            'actions' => ['show-block'],
        ],
    ];
}

it('produces blocks the real form validators accept', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize(hostileBlueprint());

    expect(validationErrors($form['properties']))->toBe([]);
});

it('produces logic the real logic validator accepts, from partly invalid rules', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize(hostileBlueprint());
    $form = $sanitizer->applyLogic($form, hostileLogicRules());

    expect(validationErrors($form['properties']))->toBe([]);
});

it('keeps the valid rule while dropping the invalid ones', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize(hostileBlueprint());
    $form = $sanitizer->applyLogic($form, hostileLogicRules());

    $byRef = [];
    foreach ($sanitizer->refMap() as $ref => $id) {
        $byRef[$id] = $ref;
    }

    $logicByRef = [];
    foreach ($form['properties'] as $block) {
        if (!empty($block['logic'])) {
            $logicByRef[$byRef[$block['id']]] = $block['logic'];
        }
    }

    // The show-block rule survives; require-answer on the same layout block is
    // illegal, and the `contains` operator does not belong to a select.
    expect(array_keys($logicByRef))->toBe(['notice'])
        ->and($logicByRef['notice']['actions'])->toBe(['show-block']);
});

it('clamps an over-limit file size and normalises extensions', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize(hostileBlueprint());

    $cv = collect($form['properties'])->firstWhere('type', 'files');

    expect($cv['max_file_size'])->toBeLessThanOrEqual(25)
        ->and($cv['allowed_file_types'])->toBe('pdf,docx');
});

it('strips nulls so form defaults apply instead of overwriting them', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize(hostileBlueprint());

    foreach ($form['properties'] as $block) {
        expect(array_filter($block, fn ($v) => $v === null))->toBe([]);
    }
});

it('gives every option an id, mirroring how the editor derives one', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize([
        'properties' => [
            hostileBlock('select', ['ref' => 'colour', 'name' => 'צבע'], [
                'select' => ['options' => [
                    // The model omits the id, sends a blank one, pads a name,
                    // repeats an option, and slips in an unsupported key.
                    ['name' => 'אדום'],
                    ['name' => 'כחול', 'id' => ''],
                    ['name' => '  ירוק  '],
                    ['name' => 'אדום'],
                    ['name' => 'סגול', 'id' => 'purple', 'colour' => '#f0f'],
                ]],
            ]),
        ],
    ]);

    $options = $form['properties'][0]['select']['options'];

    expect($options)->toBe([
        ['name' => 'אדום', 'id' => 'אדום'],
        ['name' => 'כחול', 'id' => 'כחול'],
        ['name' => 'ירוק', 'id' => 'ירוק'],
        ['name' => 'סגול', 'id' => 'purple'],
    ])->and(validationErrors($form['properties']))->toBe([]);
});

it('falls back to a later rule when an earlier one for the same block is invalid', function () {
    $sanitizer = FormBlueprintSanitizer::make();
    $form = $sanitizer->sanitize(hostileBlueprint());

    $invalid = hostileLogicRules()[1];
    $valid = hostileLogicRules()[0];

    // Ordered worst-first: a naive last-write-wins map would keep only the
    // invalid rule and leave the block with no logic at all.
    $form = $sanitizer->applyLogic($form, [$invalid, $valid]);

    $notice = collect($form['properties'])->firstWhere('type', 'nf-text');

    expect($notice['logic']['actions'])->toBe(['show-block']);
});

/**
 * The validator ORs every applicable action constraint, so a block that trips
 * two of them must satisfy both at once. Anything the sanitizer keeps that
 * only satisfies one is a 422 on save.
 */
function blockWithLogic(array $flags, array $actions, string $type = 'text'): array
{
    $sanitizer = FormBlueprintSanitizer::make();

    $blueprint = $sanitizer->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('text', ['ref' => 'gate', 'name' => 'שאלה מקדימה']),
            hostileBlock($type, array_merge(['ref' => 'target', 'name' => 'שדה'], $flags)),
        ],
    ]);

    $blueprint = $sanitizer->applyLogic($blueprint, [[
        'ref' => 'target',
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'gate', 'type' => 'text'],
                    'operator' => 'equals',
                    'value' => 'כן',
                ],
            ]],
        ],
        'actions' => $actions,
    ]]);

    return $blueprint;
}

it('keeps only actions legal for every constraint a block trips at once', function () {
    // `disabled` plus `required` is a shape the schema actively encourages:
    // a prefilled value the respondent may see but not change, that must
    // still be answered. The validator allows only `make-it-optional`.
    $blueprint = blockWithLogic(
        ['disabled' => true, 'required' => true, 'prefill' => 'X'],
        ['hide-block', 'enable-block', 'make-it-optional'],
    );

    $target = collect($blueprint['properties'])->firstWhere('name', 'שדה');

    expect($target['logic']['actions'])->toBe(['make-it-optional']);
    expect(validationErrors($blueprint['properties']))->toBe([]);
});

it('configures a visible default so a conditional hide action can actually take effect', function () {
    $blueprint = blockWithLogic(
        ['hidden' => true],
        ['hide-block'],
        'nf-text',
    );

    $target = collect($blueprint['properties'])->firstWhere('type', 'nf-text');

    expect($target['hidden'])->toBeFalse()
        ->and($target['logic']['actions'])->toBe(['hide-block']);
    expect(validationErrors($blueprint['properties']))->toBe([]);
});

/**
 * Build one condition against a date block, the type whose comparators diverge
 * most from what a strict JSON schema can express.
 */
function dateCondition(string $operator, mixed $value): array
{
    $sanitizer = FormBlueprintSanitizer::make();

    $blueprint = $sanitizer->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('date', ['ref' => 'appointment', 'name' => 'תאריך הפגישה']),
            hostileBlock('text', ['ref' => 'followup', 'name' => 'שאלת המשך']),
        ],
    ]);

    return $sanitizer->applyLogic($blueprint, [[
        'ref' => 'followup',
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'appointment', 'type' => 'date'],
                    'operator' => $operator,
                    'value' => $value,
                ],
            ]],
        ],
        'actions' => ['show-block'],
    ]]);
}

it('drops a condition whose value cannot be the type the validator demands', function () {
    // `past_week` is `expected_type: object`; the logic schema's value union is
    // string|number|boolean|null, so no value the model can emit satisfies it.
    $blueprint = dateCondition('past_week', true);

    $followup = collect($blueprint['properties'])->firstWhere('name', 'שאלת המשך');

    expect($followup)->not->toHaveKey('logic');
    expect(validationErrors($blueprint['properties']))->toBe([]);
});

it('keeps a day-count condition the prompt describes as a number', function () {
    // `at_least_x_days_ago` reads `format.type: number` but the validator
    // checks `expected_type: string`, so the obvious value fails the save.
    $blueprint = dateCondition('at_least_x_days_ago', 7);

    $followup = collect($blueprint['properties'])->firstWhere('name', 'שאלת המשך');

    expect($followup['logic']['conditions']['children'][0]['value']['value'])->toBe('7');
    expect(validationErrors($blueprint['properties']))->toBe([]);
});

it('drops a text condition given a value of the wrong type', function () {
    $sanitizer = FormBlueprintSanitizer::make();

    $blueprint = $sanitizer->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('number', ['ref' => 'age', 'name' => 'גיל']),
            hostileBlock('text', ['ref' => 'note', 'name' => 'הערה']),
        ],
    ]);

    $blueprint = $sanitizer->applyLogic($blueprint, [[
        'ref' => 'note',
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'age', 'type' => 'number'],
                    'operator' => 'greater_than',
                    'value' => 'הרבה',
                ],
            ]],
        ],
        'actions' => ['show-block'],
    ]]);

    $note = collect($blueprint['properties'])->firstWhere('name', 'הערה');

    expect($note)->not->toHaveKey('logic');
    expect(validationErrors($blueprint['properties']))->toBe([]);
});

it('never offers the logic stage a block the payment scrub removed', function () {
    // The constructor reaches for an OpenAI client this suite has no app to
    // build; only the output pipeline is under test here.
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'טופס הרשמה';
    $prompt->params = ['presentation_style' => 'classic'];

    $form = $prompt->processOutput([
        'title' => 'טופס הרשמה',
        'properties' => [
            hostileBlock('text', ['ref' => 'name', 'name' => 'שם מלא']),
            hostileBlock('text', ['ref' => 'card', 'name' => 'פרטי הכרטיס']),
            hostileBlock('text', ['ref' => 'note', 'name' => 'הערות']),
        ],
    ]);

    $survivingIds = array_column($form['properties'], 'id');
    $offeredIds = array_column($prompt->sanitizer()->blocksForLogic(), 'id');

    expect(collect($form['properties'])->pluck('name'))->not->toContain('פרטי הכרטיס')
        ->and(array_diff($offeredIds, $survivingIds))->toBe([]);
});

it('drops media blocks with no usable source and keeps the ones that have one', function () {
    $form = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('nf-image', ['ref' => 'logo', 'name' => 'לוגו']),
            hostileBlock('nf-audio', ['ref' => 'jingle', 'name' => 'צליל'], ['audio_block' => 'not a url']),
            hostileBlock('nf-video', ['ref' => 'clip', 'name' => 'סרטון'], ['video_block' => 'https://youtu.be/abc']),
            hostileBlock('nf-image', ['ref' => 'hero', 'name' => 'תמונה'], ['image_block' => 'https://example.com/a.png']),
            hostileBlock('text', ['ref' => 'name', 'name' => 'שם']),
        ],
    ]);

    expect(collect($form['properties'])->pluck('type')->all())
        ->toBe(['nf-video', 'nf-image', 'text'])
        ->and(validationErrors($form['properties']))->toBe([]);
});

it('lets the model supply an image or audio source at all', function () {
    // A schema with `additionalProperties: false` and no source key makes the
    // block impossible to fill in, so every one the model emits gets dropped.
    foreach (['nfImageProperty' => 'image_block', 'nfAudioProperty' => 'audio_block'] as $ref => $key) {
        $definition = FormFieldSchemas::FIELD_TYPE_DEFINITIONS[$ref];

        expect($definition['properties'])->toHaveKey($key)
            ->and($definition['required'])->toContain($key);
    }
});

it('drops an all-of rule whose conditions are not all usable', function () {
    $sanitizer = FormBlueprintSanitizer::make();

    $blueprint = $sanitizer->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('number', ['ref' => 'age', 'name' => 'גיל']),
            hostileBlock('date', ['ref' => 'when', 'name' => 'מתי']),
            hostileBlock('text', ['ref' => 'note', 'name' => 'הערה']),
        ],
    ]);

    $child = fn (string $ref, string $type, string $operator, mixed $value): array => [
        'value' => [
            'property_meta' => ['id' => $ref, 'type' => $type],
            'operator' => $operator,
            'value' => $value,
        ],
    ];

    $blueprint = $sanitizer->applyLogic($blueprint, [[
        'ref' => 'note',
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [
                $child('age', 'number', 'greater_than', 18),
                $child('when', 'date', 'past_week', 'שבוע שעבר'),
            ],
        ],
        'actions' => ['show-block'],
    ]]);

    $note = collect($blueprint['properties'])->firstWhere('name', 'הערה');

    // "Adult AND last week" with the date half unreadable is not "adult":
    // keeping the sound half would show the field to people the rule was
    // never written for. Without the rule the field is simply always there.
    expect($note)->not->toHaveKey('logic')
        ->and($note['hidden'] ?? false)->toBeFalse()
        ->and(validationErrors($blueprint['properties']))->toBe([]);
});

it('keeps a select option literally named zero, which the validator reads as blank', function () {
    // "כמה ילדים?" with a 0 option is an ordinary question, and PHP's `empty()`
    // - which SelectOptionsPropertyValidator uses - calls the string "0" blank.
    $form = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('select', ['ref' => 'kids', 'name' => 'כמה ילדים?'], ['select' => [
                'options' => [
                    ['name' => '0', 'id' => '0'],
                    ['name' => '1', 'id' => '1'],
                    ['name' => '2+', 'id' => '2plus'],
                ],
            ]]),
        ],
    ]);

    expect(collect($form['properties'][0]['select']['options'])->pluck('name')->all())
        ->toBe(['0', '1', '2+'])
        ->and(validationErrors($form['properties']))->toBe([]);
});

it('does not inflate a formula past the length limit while rewriting it', function () {
    // Every {ref} becomes a 38-character uuid, so a formula the model wrote well
    // inside the 1024 cap can be pushed over it by the rewrite itself.
    $blocks = [];
    $refs = [];
    for ($i = 1; $i <= 30; $i++) {
        $blocks[] = hostileBlock('number', ['ref' => "score_$i", 'name' => "ניקוד $i"]);
        $refs[] = "{score_$i}";
    }
    $blocks[] = hostileBlock('computed', ['ref' => 'total', 'name' => 'סה"כ'], [
        'formula' => 'SUM(' . implode(', ', $refs) . ')',
        'display_style' => 'text',
    ]);

    $form = FormBlueprintSanitizer::make()->sanitize(['title' => 'שאלון', 'properties' => $blocks]);

    expect(validationErrors($form['properties']))->toBe([]);
});

it('drops a character limit the validator will not read as a whole number', function () {
    $form = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('text', ['ref' => 'a', 'name' => 'ללא הגבלה'], ['max_char_limit' => 'ללא הגבלה']),
            hostileBlock('text', ['ref' => 'b', 'name' => 'אפס'], ['max_char_limit' => 0]),
            hostileBlock('text', ['ref' => 'c', 'name' => 'שלילי'], ['max_char_limit' => -3]),
            hostileBlock('text', ['ref' => 'd', 'name' => 'ריק'], ['max_char_limit' => '']),
            hostileBlock('text', ['ref' => 'e', 'name' => 'מחרוזת תקינה'], ['max_char_limit' => '250']),
            hostileBlock('text', ['ref' => 'f', 'name' => 'מספר תקין'], ['max_char_limit' => 500]),
        ],
    ]);

    $limits = collect($form['properties'])->map(fn ($b) => $b['max_char_limit'] ?? null)->all();

    // A limit the validator rejects is dropped, not guessed at; the field keeps
    // working with the app's own default.
    expect($limits)->toBe([null, null, null, null, '250', 500])
        ->and(validationErrors($form['properties']))->toBe([]);
});

it('gives a block with a blank name something to be called', function () {
    // `name` is a required non-nullable string with no minLength, so "" is legal
    // to the schema and rejected by CorePropertyValidator for every block type.
    $form = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('text', ['ref' => 'full_name', 'name' => '']),
            hostileBlock('nf-divider', ['ref' => 'break_here', 'name' => '   ']),
        ],
    ]);

    expect(collect($form['properties'])->pluck('name')->all())->not->toContain('')
        ->and(validationErrors($form['properties']))->toBe([]);
});

it('names an unnamed block in Hebrew, so the copy guard does not flag the form', function () {
    // `name` is user-facing copy. A Latin stand-in - the block's ref, say -
    // would be reported as untranslated and would reach the respondent in the
    // wrong language, which is far worse than the blank name it was meant to fix.
    $form = FormBlueprintSanitizer::make()->sanitize([
        'title' => 'טופס',
        'properties' => [
            hostileBlock('text', ['ref' => 'full_name', 'name' => '']),
            hostileBlock('nf-divider', ['ref' => 'section_break', 'name' => '']),
        ],
    ]);

    expect(HebrewUserCopyGuard::untranslatedSubstantiveCopy($form))->toBe([]);

    expect(collect($form['properties'])->pluck('name')->all())->toBe(['שדה', 'קו מפריד'])
        ->and(validationErrors($form['properties']))->toBe([]);
});

it('judges a block for payment claims by the words it will actually show', function () {
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'טופס';
    $prompt->params = ['presentation_style' => 'classic'];

    $form = $prompt->processOutput([
        'title' => 'טופס',
        'properties' => [
            // A layout heading whose help text a layout block strips anyway.
            hostileBlock('nf-text', ['ref' => 'heading', 'name' => 'פרטים אישיים', 'help' => 'לאחר השליחה נחייב את הכרטיס']),
            // Copy that really does reach the respondent must still go.
            hostileBlock('text', ['ref' => 'card', 'name' => 'פרטי כרטיס אשראי']),
            hostileBlock('text', ['ref' => 'name', 'name' => 'שם מלא']),
        ],
    ]);

    expect(collect($form['properties'])->pluck('name')->all())
        ->toBe(['פרטים אישיים', 'שם מלא']);
});
