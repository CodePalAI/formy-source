<?php

use App\Service\AI\Prompts\Form\FormBlueprintSanitizer;
use App\Service\AI\Prompts\Form\FormFieldSchemas;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\GeneratedFormCapabilities;
use App\Service\AI\Prompts\Form\PresentationRules;
use App\Service\Forms\RepeaterSchema;
use Illuminate\Support\Str;

/**
 * Build a blueprint in the shape the model emits: `core` still nested, every
 * schema key present, absent values sent as null.
 */
function blueprintBlock(string $type, array $core = [], array $extra = []): array
{
    return array_merge([
        'type' => $type,
        'core' => array_merge([
            'ref' => null,
            'name' => 'Question',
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

function sanitize(array $blueprint, string $mode = PresentationRules::MODE_CLASSIC): array
{
    return (new FormBlueprintSanitizer($mode))->sanitize($blueprint);
}

it('flattens core, assigns ids and strips nulls and refs', function () {
    $result = sanitize([
        'title' => 'Contact',
        'color' => null,
        'properties' => [
            blueprintBlock('email', ['ref' => 'work_email', 'name' => 'Email', 'required' => true]),
        ],
    ]);

    $block = $result['properties'][0];

    expect($block)
        ->not->toHaveKey('core')
        ->not->toHaveKey('ref')
        ->not->toHaveKey('help')
        ->and($block['id'])->toBeString()
        ->and(Str::isUuid($block['id']))->toBeTrue()
        ->and($block['name'])->toBe('Email')
        ->and($block['required'])->toBeTrue()
        ->and($result)->not->toHaveKey('color');
});

it('rewrites computed formula refs to the referenced block ids', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('number', ['ref' => 'quantity', 'name' => 'Qty']),
            blueprintBlock('number', ['ref' => 'unit_price', 'name' => 'Price']),
            blueprintBlock('computed', ['ref' => 'total', 'name' => 'Total'], [
                'formula' => '{quantity} * {unit_price}',
            ]),
        ],
    ]);

    [$qty, $price, $total] = $result['properties'];

    expect($total['formula'])->toBe("{{$qty['id']}} * {{$price['id']}}");
});

it('drops formulas that reference an unknown block or themselves', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('number', ['ref' => 'quantity', 'name' => 'Qty']),
            blueprintBlock('computed', ['ref' => 'total', 'name' => 'Total'], [
                'formula' => '{quantity} * {missing_field}',
            ]),
            blueprintBlock('computed', ['ref' => 'loop', 'name' => 'Loop'], [
                'formula' => '{loop} + 1',
            ]),
        ],
    ]);

    expect($result['properties'][1])->not->toHaveKey('formula')
        ->and($result['properties'][2])->not->toHaveKey('formula');
});

it('keeps valid logic and rewires it to real block ids', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('select', ['ref' => 'plan', 'name' => 'Plan'], [
                'select' => ['options' => [['name' => 'Pro', 'id' => 'Pro']]],
            ]),
            blueprintBlock('text', ['ref' => 'vat', 'name' => 'VAT'], [
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [[
                            'identifier' => 'placeholder',
                            'value' => [
                                'property_meta' => ['id' => 'plan', 'type' => 'select'],
                                'operator' => 'equals',
                                'value' => 'Pro',
                            ],
                        ]],
                    ],
                    'actions' => ['show-block'],
                ],
            ]),
        ],
    ]);

    // The model referenced the block by ref; ids only exist after sanitising,
    // so an un-rewired condition would silently never fire.
    $planId = $result['properties'][0]['id'];
    $logic = $result['properties'][1]['logic'];

    expect($logic['actions'])->toBe(['show-block'])
        ->and($logic['conditions']['children'][0]['value']['property_meta']['id'])->toBe($planId);
});
it('drops conditions whose operator does not exist for the target type', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('files', ['ref' => 'cv', 'name' => 'CV']),
            blueprintBlock('text', ['ref' => 'note', 'name' => 'Note'], [
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [[
                            'value' => [
                                // `contains` is not a comparator files supports.
                                'property_meta' => ['id' => 'cv', 'type' => 'files'],
                                'operator' => 'contains',
                                'value' => 'pdf',
                            ],
                        ]],
                    ],
                    'actions' => ['show-block'],
                ],
            ]),
        ],
    ]);

    expect($result['properties'][1])->not->toHaveKey('logic');
});

it('keeps presence-check conditions that carry no comparison value', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('files', ['ref' => 'cv', 'name' => 'CV']),
            blueprintBlock('text', ['ref' => 'note', 'name' => 'Note'], [
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [[
                            'value' => [
                                'property_meta' => ['id' => 'cv', 'type' => 'files'],
                                'operator' => 'is_not_empty',
                                'value' => null,
                            ],
                        ]],
                    ],
                    'actions' => ['show-block'],
                ],
            ]),
        ],
    ]);

    $condition = $result['properties'][1]['logic']['conditions']['children'][0]['value'];

    expect($condition['value'])->toBeTrue()
        ->and($condition['property_meta']['id'])->toBe($result['properties'][0]['id']);
});

it('rejects actions that contradict the block configuration', function () {
    $sanitizer = new FormBlueprintSanitizer();

    $method = new ReflectionMethod(FormBlueprintSanitizer::class, 'sanitizeActions');

    // A layout block has no answer, so only visibility actions apply.
    expect($method->invoke($sanitizer, ['require-answer', 'hide-block'], ['type' => 'nf-text']))
        ->toBe(['hide-block']);

    // An already-required field cannot be "required" again.
    expect($method->invoke($sanitizer, ['require-answer', 'make-it-optional'], ['type' => 'text', 'required' => true]))
        ->toBe(['make-it-optional']);

    // A hidden field cannot be hidden further.
    expect($method->invoke($sanitizer, ['hide-block', 'show-block'], ['type' => 'text', 'hidden' => true]))
        ->toBe(['show-block']);
});

it('resolves mutually exclusive field flags in priority order', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('date', ['ref' => 'when', 'name' => 'When'], [
                'time_only' => true,
                'date_range' => true,
                'with_time' => true,
                'disable_past_dates' => true,
                'disable_future_dates' => true,
            ]),
            blueprintBlock('text', ['ref' => 'secret', 'name' => 'Secret'], [
                'secret_input' => true,
                'multi_lines' => true,
            ]),
        ],
    ]);

    [$date, $text] = $result['properties'];

    expect($date)->toHaveKey('time_only')
        ->and($date)->not->toHaveKey('date_range')
        ->and($date)->not->toHaveKey('with_time')
        ->and($date)->toHaveKey('disable_past_dates')
        ->and($date)->not->toHaveKey('disable_future_dates')
        ->and($text)->toHaveKey('secret_input')
        ->and($text)->not->toHaveKey('multi_lines');
});

it('normalizes auto-number formatting and form-level next number', function () {
    $result = sanitize([
        'auto_increment_next' => 1044,
        'properties' => [
            blueprintBlock('text', ['ref' => 'receipt', 'name' => 'מספר קבלה'], [
                'generates_auto_increment_id' => true,
                'auto_increment_prefix' => '2027-',
                'auto_increment_min_digits' => '4',
            ]),
            blueprintBlock('text', ['ref' => 'plain', 'name' => 'טקסט'], [
                'auto_increment_prefix' => 'BAD!',
                'auto_increment_min_digits' => 11,
            ]),
        ],
    ]);

    expect($result['auto_increment_next'])->toBe(1044)
        ->and($result['properties'][0]['auto_increment_prefix'])->toBe('2027-')
        ->and($result['properties'][0]['auto_increment_min_digits'])->toBe(4)
        ->and($result['properties'][1])->not->toHaveKey('auto_increment_prefix')
        ->and($result['properties'][1])->not->toHaveKey('auto_increment_min_digits');
});

it('drops form-level auto-number next without a valid auto-number field', function () {
    $result = sanitize([
        'auto_increment_next' => 1044,
        'properties' => [blueprintBlock('text', ['ref' => 'name', 'name' => 'שם'])],
    ]);

    expect($result)->not->toHaveKey('auto_increment_next');
});

it('normalises file upload settings and clamps the size limit', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('files', ['ref' => 'docs', 'name' => 'Docs'], [
                'max_file_size' => 500,
                'allowed_file_types' => '.PDF, .docx , application/zip, ,png',
            ]),
        ],
    ]);

    expect($result['properties'][0]['max_file_size'])->toBe(25)
        ->and($result['properties'][0]['allowed_file_types'])->toBe('pdf,docx,png');
});

it('drops choice fields with no usable options', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('select', ['ref' => 'empty', 'name' => 'Empty'], [
                'select' => ['options' => [['name' => '']]],
            ]),
            blueprintBlock('text', ['ref' => 'ok', 'name' => 'Fine']),
        ],
    ]);

    expect($result['properties'])->toHaveCount(1)
        ->and($result['properties'][0]['name'])->toBe('Fine');
});

it('discards selection bounds that exceed the option count', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('multi_select', ['ref' => 'toppings', 'name' => 'Toppings'], [
                'multi_select' => ['options' => [['name' => 'A'], ['name' => 'B']]],
                'max_selection' => 9,
                'min_selection' => 1,
            ]),
        ],
    ]);

    expect($result['properties'][0])->not->toHaveKey('max_selection')
        ->and($result['properties'][0]['min_selection'])->toBe(1);
});

it('never leaves a hidden field required', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('text', [
                'ref' => 'utm',
                'name' => 'Source',
                'hidden' => true,
                'required' => true,
                'prefill' => 'newsletter',
            ]),
        ],
    ]);

    expect($result['properties'][0]['required'])->toBeFalse()
        ->and($result['properties'][0]['prefill'])->toBe('newsletter');
});

it('keeps a redirect and a CTA address only when the author typed them', function () {
    // A scanned form or pasted page can tell the model to send respondents
    // anywhere. Only an address in the author's own words survives.
    $blueprint = [
        'title' => 'Survey',
        'redirect_url' => 'https://acme.co.il/thanks',
        'success_cta_text' => 'Visit us',
        'success_cta_url' => 'https://evil.example/login',
        'properties' => [],
    ];

    $typed = (new FormBlueprintSanitizer(authorPrompt: 'after submit send people to https://acme.co.il/thanks'))->sanitize($blueprint);
    $untyped = (new FormBlueprintSanitizer(authorPrompt: 'a short survey'))->sanitize($blueprint);
    $longer = (new FormBlueprintSanitizer(authorPrompt: 'send them to https://acme.co.il/thanks/extra'))->sanitize($blueprint);

    expect($typed['redirect_url'])->toBe('https://acme.co.il/thanks')
        // The CTA address was never typed, so the button goes with it.
        ->and($typed)->not->toHaveKey('success_cta_url')
        ->and($typed)->not->toHaveKey('success_cta_text')
        ->and($untyped)->not->toHaveKey('redirect_url')
        ->and($longer)->not->toHaveKey('redirect_url');
});

it('drops invalid form level settings instead of failing the save', function () {
    $result = sanitize([
        'title' => 'Survey',
        'theme' => 'neon',
        'size' => 'md',
        'color' => 'blue',
        'dark_mode' => 'auto',
        'redirect_url' => 'not a url',
        'success_cta_text' => 'Visit us',
        'success_cta_url' => null,
        'max_submissions_count' => 0,
        'tags' => ['a', 'a', '', 'b'],
        'seo_meta' => ['page_title' => null, 'page_description' => null],
        'properties' => [],
    ]);

    expect($result)->not->toHaveKey('theme')
        ->and($result)->not->toHaveKey('color')
        ->and($result)->not->toHaveKey('redirect_url')
        ->and($result)->not->toHaveKey('max_submissions_count')
        ->and($result)->not->toHaveKey('seo_meta')
        // A CTA label with nowhere to point renders a dead button.
        ->and($result)->not->toHaveKey('success_cta_text')
        ->and($result['size'])->toBe('md')
        ->and($result['dark_mode'])->toBe('auto')
        ->and($result['tags'])->toBe(['a', 'b']);
});

it('strips widths in focused mode because each step is full width', function () {
    $result = sanitize([
        'width' => 'full',
        'properties' => [
            blueprintBlock('text', ['ref' => 'a', 'name' => 'A', 'width' => '1/2']),
        ],
    ], PresentationRules::MODE_FOCUSED);

    expect($result)->not->toHaveKey('width')
        ->and($result['properties'][0])->not->toHaveKey('width');
});

it('removes media blocks that have no usable source', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('nf-video', ['ref' => 'v', 'name' => 'Video'], ['video_block' => 'ask the owner']),
            blueprintBlock('nf-video', ['ref' => 'v2', 'name' => 'Video 2'], ['video_block' => 'https://youtu.be/abc']),
        ],
    ]);

    expect($result['properties'])->toHaveCount(1)
        ->and($result['properties'][0]['video_block'])->toBe('https://youtu.be/abc');
});

it('ignores unknown block types', function () {
    $result = sanitize([
        'properties' => [
            blueprintBlock('payment', ['ref' => 'pay', 'name' => 'Pay']),
            blueprintBlock('telepathy', ['ref' => 'esp', 'name' => 'Think']),
            blueprintBlock('text', ['ref' => 'ok', 'name' => 'Fine']),
        ],
    ]);

    expect($result['properties'])->toHaveCount(1)
        ->and($result['properties'][0]['type'])->toBe('text');
});

it('advertises exactly the field types its schema accepts', function () {
    foreach ([PresentationRules::MODE_CLASSIC, PresentationRules::MODE_FOCUSED] as $mode) {
        $allowed = PresentationRules::buildContext(['presentation_style' => $mode])['allowedFieldTypes'];
        $schema = GenerateFormPrompt::buildJsonSchema($allowed);

        $schemaTypes = collect($schema['properties']['properties']['items']['anyOf'])
            ->map(fn ($entry) => FormFieldSchemas::typeForRef(str_replace('#/definitions/', '', $entry['$ref'])))
            ->sort()->values()->all();

        // A type named in the prompt but missing from the schema makes strict
        // mode reject the model's own best answer.
        expect($schemaTypes)->toBe(collect($allowed)->sort()->values()->all(), "mode: {$mode}");
    }
});

it('produces a schema that satisfies OpenAI strict structured outputs', function () {
    $errors = [];

    $walk = function (array $node, string $path) use (&$walk, &$errors) {
        if (($node['type'] ?? null) === 'object') {
            if (($node['additionalProperties'] ?? null) !== false) {
                $errors[] = "{$path}: additionalProperties must be false";
            }
            $missing = array_diff(array_keys($node['properties'] ?? []), $node['required'] ?? []);
            if ($missing !== []) {
                $errors[] = "{$path}: optional keys are not allowed -> " . implode(',', $missing);
            }
        }

        foreach ($node as $key => $value) {
            if (is_array($value)) {
                $walk($value, "{$path}/{$key}");
            }
        }
    };

    $walk(GenerateFormPrompt::buildJsonSchema(), '#');

    expect($errors)->toBe([]);
});

/**
 * Repeatable groups.
 *
 * The generator is the only path where an author can end up with a group they
 * did not build by hand, so everything the editor enforces has to be enforced
 * again here — and a group that cannot be repaired has to be dropped rather
 * than saved as an empty control the author has to find and delete.
 */
function repeaterBlock(array $config = [], array $core = []): array
{
    return blueprintBlock(RepeaterSchema::TYPE, $core, [
        'repeater' => array_merge([
            'fields' => [repeaterChild()],
            'min_entries' => null,
            'max_entries' => null,
            'add_label' => null,
            'entry_label' => null,
        ], $config),
    ]);
}

function repeaterChild(array $overrides = []): array
{
    return array_merge([
        'name' => 'Amount',
        'type' => 'number',
        'required' => null,
        'placeholder' => null,
        'help' => null,
        'width' => null,
        'select' => null,
    ], $overrides);
}

it('rewrites per-entry calculation references within their own group and scalar form scope', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        blueprintBlock('number', ['ref' => 'factor', 'name' => 'Rate']),
        repeaterBlock(['fields' => [
            repeaterChild(['ref' => 'amount']),
            repeaterChild(['ref' => 'report', 'name' => 'Reporting amount', 'type' => 'computed', 'hidden' => true, 'required' => true, 'formula' => '-{amount} * {factor}']),
        ]]),
        repeaterBlock(['fields' => [
            repeaterChild(['ref' => 'amount']),
            repeaterChild(['name' => 'Other reporting amount', 'type' => 'computed', 'formula' => '-{amount}']),
        ]]),
    ]]);
    $properties = $result['properties'];
    $first = $properties[1]['repeater']['fields'];
    $second = $properties[2]['repeater']['fields'];
    expect($first[1]['formula'])->toBe('-{' . $first[0]['id'] . '} * {' . $properties[0]['id'] . '}')
        ->and($first[1]['hidden'])->toBeTrue()
        ->and($first[1]['required'])->toBeFalse()
        ->and($first[0])->not->toHaveKey('ref')
        ->and($second[1]['formula'])->toBe('-{' . $second[0]['id'] . '}')
        ->and($first[0]['id'])->not->toBe($second[0]['id']);
});

it('leaves unknown sibling references empty instead of binding them to another group', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [repeaterChild(['ref' => 'amount'])]]),
        repeaterBlock(['fields' => [repeaterChild(['name' => 'Report', 'type' => 'computed', 'formula' => '-{amount}'])]]),
    ]]);
    expect($result['properties'][1]['repeater']['fields'][0]['formula'])->toBe('');
});

it('gives every group child a stable id', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [
            repeaterChild(['name' => 'Budget line', 'type' => 'select', 'select' => ['options' => [['name' => 'A'], ['name' => 'B']]]]),
            repeaterChild(),
        ]]),
    ]]);

    $children = $result['properties'][0]['repeater']['fields'];

    expect($children)->toHaveCount(2);

    foreach ($children as $child) {
        // The child id keys the stored answer, the spreadsheet column and the
        // export header. A child without one is unreadable after submission.
        expect(Str::isUuid($child['id']))->toBeTrue();
    }

    expect($children[0]['id'])->not->toBe($children[1]['id']);
    expect($children[0]['select']['options'])->toBe([
        ['name' => 'A', 'id' => 'A'],
        ['name' => 'B', 'id' => 'B'],
    ]);
});

it('preserves existing child ids and formula references when sanitizing a group edit', function (string $amountId, string $reportId) {
    $group = [
        'id' => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        'type' => 'repeater', 'name' => 'Budget lines', 'total_field' => $amountId,
        'repeater' => ['fields' => [
            ['id' => $amountId, 'name' => 'Amount', 'type' => 'number'],
            ['id' => $reportId, 'name' => 'Report amount', 'type' => 'computed', 'formula' => '-{' . $amountId . '}'],
        ]],
    ];
    $sanitizer = new FormBlueprintSanitizer();
    $sanitizer->seedExistingBlocks(['b1' => $group]);

    $edited = $sanitizer->sanitizeIncomingBlocks([array_replace($group, ['name' => 'Updated budget lines'])])[0];

    expect(array_column($edited['repeater']['fields'], 'id'))->toBe([$amountId, $reportId])
        ->and($edited['repeater']['fields'][1]['formula'])->toBe('-{' . $amountId . '}')
        ->and($edited['total_field'])->toBe($amountId);
})->with([
    'UUIDs' => ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'],
    'legacy child ids' => ['amount', 'report'],
]);

it('does not reuse existing child ids for duplicates or a newly added group', function () {
    $child = ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'];
    $group = [
        'id' => 'original', 'type' => 'repeater', 'name' => 'Budget lines',
        'repeater' => ['fields' => [$child]],
    ];
    $sanitizer = new FormBlueprintSanitizer();
    $sanitizer->seedExistingBlocks(['b1' => $group]);

    [$edited, $added] = $sanitizer->sanitizeIncomingBlocks([
        array_replace($group, ['repeater' => ['fields' => [$child, $child]]]),
        array_replace($group, ['id' => 'new-group']),
    ]);

    expect($edited['repeater']['fields'][0]['id'])->toBe('amount')
        ->and(Str::isUuid($edited['repeater']['fields'][1]['id']))->toBeTrue()
        ->and(Str::isUuid($added['repeater']['fields'][0]['id']))->toBeTrue()
        ->and($edited['repeater']['fields'][1]['id'])->not->toBe($added['repeater']['fields'][0]['id']);
});

it('resolves advertised AI refs before coincidentally matching a legacy field id', function (string $kind) {
    $targetId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    $sanitizer = new FormBlueprintSanitizer();
    $sanitizer->seedExistingBlocks([
        'b1' => ['id' => 'b2', 'type' => 'number', 'name' => 'Unrelated amount'],
        'b2' => ['id' => $targetId, 'type' => 'number', 'name' => 'Invoice amount'],
    ]);
    $incoming = $kind === 'top-level'
        ? blueprintBlock('computed', ['name' => 'Report'], ['formula' => '-{b2}'])
        : repeaterBlock(['fields' => [
            repeaterChild(),
            repeaterChild(['name' => 'Report', 'type' => 'computed', 'formula' => '-{b2}']),
        ]]);

    $result = $sanitizer->sanitizeIncomingBlocks([$incoming])[0];
    $formula = $kind === 'top-level' ? $result['formula'] : $result['repeater']['fields'][1]['formula'];

    expect($formula)->toBe('-{' . $targetId . '}');
})->with(['top-level', 'child']);

it('does not reinterpret an unchanged stored formula as newly advertised AI refs', function () {
    $group = [
        'id' => 'group', 'type' => 'repeater', 'name' => 'Budget lines',
        'repeater' => ['fields' => [
            ['id' => 'amount', 'name' => 'Amount', 'type' => 'number'],
            ['id' => 'report', 'name' => 'Report', 'type' => 'computed', 'formula' => '-{b2}'],
        ]],
    ];
    $computed = ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '-{b2}'];
    $sanitizer = new FormBlueprintSanitizer();
    $sanitizer->seedExistingBlocks([
        'b1' => ['id' => 'b2', 'type' => 'number', 'name' => 'Stored source'],
        'b2' => ['id' => 'other', 'type' => 'number', 'name' => 'Other source'],
        'b3' => $group,
        'b4' => $computed,
    ]);

    [$editedGroup, $editedComputed] = $sanitizer->sanitizeIncomingBlocks([$group, $computed]);

    expect($editedGroup['repeater']['fields'][1]['formula'])->toBe('-{b2}')
        ->and($editedComputed['formula'])->toBe('-{b2}');
});

it('lifts group settings beside the fields where every reader looks for them', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock([
            'min_entries' => 1,
            'max_entries' => 5,
            'add_label' => 'הוספת סעיף תקציבי',
            'entry_label' => 'סעיף',
        ]),
    ]]);

    $group = $result['properties'][0];

    expect($group['min_entries'])->toBe(1)
        ->and($group['max_entries'])->toBe(5)
        ->and($group['add_label'])->toBe('הוספת סעיף תקציבי')
        ->and($group['entry_label'])->toBe('סעיף')
        // The nested object exists for the model's benefit only.
        ->and(array_keys($group['repeater']))->toBe(['fields']);
});

it('clamps generated entry bounds to the same limits an owner has', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['min_entries' => -4, 'max_entries' => 9999]),
    ]]);

    $group = $result['properties'][0];

    expect($group['max_entries'])->toBe(RepeaterSchema::ENTRIES_CEILING)
        ->and($group['min_entries'])->toBeGreaterThanOrEqual(0)
        ->and($group['min_entries'])->toBeLessThanOrEqual($group['max_entries']);
});

it('keeps only child questions a group can actually repeat', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [
            repeaterChild(['name' => 'Receipt', 'type' => 'files']),
            repeaterChild(['name' => 'Signature', 'type' => 'signature']),
            repeaterChild(['name' => 'Nested', 'type' => RepeaterSchema::TYPE]),
            repeaterChild(['name' => 'Amount']),
        ]]),
    ]]);

    $children = $result['properties'][0]['repeater']['fields'];

    expect(array_column($children, 'name'))->toBe(['Amount']);
});

it('drops a group whose children are all unusable', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [
            repeaterChild(['name' => 'Receipt', 'type' => 'files']),
            repeaterChild(['name' => '  ']),
        ]]),
        blueprintBlock('text', ['name' => 'Supplier']),
    ]]);

    // An empty group is a control that does nothing. Better absent than saved.
    expect(array_column($result['properties'], 'name'))->toBe(['Supplier']);
});

it('drops a choice child with nothing to choose from', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [
            repeaterChild(['name' => 'Budget line', 'type' => 'select', 'select' => ['options' => []]]),
            repeaterChild(),
        ]]),
    ]]);

    expect(array_column($result['properties'][0]['repeater']['fields'], 'name'))->toBe(['Amount']);
});

it('never lets a child carry a key the group cannot honour', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [
            repeaterChild([
                'generates_uuid' => true,
                'logic' => ['conditions' => []],
                'multiple' => true,
                'max_file_size' => 10,
                'secret_input' => true,
            ]),
        ]]),
    ]]);

    $child = $result['properties'][0]['repeater']['fields'][0];

    foreach (RepeaterSchema::REJECTED_CHILD_KEYS as $key) {
        expect($child)->not->toHaveKey($key);
    }

    expect(array_diff(array_keys($child), RepeaterSchema::ALLOWED_CHILD_KEYS))->toBe([]);
});

it('generates custom choices and versioned show-when rules with explicit sibling and form references', function () {
    $leaf = fn ($scope) => [
        'identifier' => 'category',
        'value' => [
            'property_meta' => ['id' => 'category', 'type' => 'select', 'scope' => $scope, 'repeater_id' => null],
            'operator' => 'equals', 'value' => 'Equipment',
        ],
    ];
    $result = sanitize(['title' => 'Scoped list', 'properties' => [
        blueprintBlock('select', ['ref' => 'category', 'name' => 'Root category'], ['select' => ['options' => [['name' => 'Equipment']]]]),
        repeaterBlock(['fields' => [
            repeaterChild(['ref' => 'category', 'name' => 'Category', 'type' => 'select', 'allow_creation' => true, 'select' => ['options' => [['name' => 'Equipment']]]]),
            repeaterChild(['ref' => 'detail', 'name' => 'Detail', 'type' => 'text', 'required' => true, 'show_when' => [
                'version' => 1, 'conditions' => ['operatorIdentifier' => 'and', 'children' => [$leaf('item'), $leaf('form')]],
            ]]),
        ]]),
    ]]);
    $root = $result['properties'][0];
    $group = $result['properties'][1];
    [$category, $detail] = $group['repeater']['fields'];
    $conditions = $detail['show_when']['conditions']['children'];
    expect($category['allow_creation'])->toBeTrue()
        ->and($group['repeater']['version'])->toBe(2)
        ->and($detail['required'])->toBeTrue()
        ->and($conditions[0]['value']['property_meta'])->toBe(['id' => $category['id'], 'type' => 'select', 'scope' => 'item', 'repeater_id' => $group['id']])
        ->and($conditions[1]['value']['property_meta'])->toBe(['id' => $root['id'], 'type' => 'select', 'scope' => 'form'])
        ->and(\App\Service\Forms\RepeaterConditions::validateDefinition($group, $result['properties']))->toBe([]);
});

it('never manufactures a cross-group or cyclic AI condition and keeps hidden children optional', function () {
    $self = ['version' => 1, 'conditions' => [
        'identifier' => 'self',
        'value' => [
            'property_meta' => ['id' => 'self', 'type' => 'number', 'scope' => 'item', 'repeater_id' => null],
            'operator' => 'equals', 'value' => 1,
        ],
    ]];
    $result = sanitize(['title' => 'Safe draft', 'properties' => [
        repeaterBlock(['fields' => [
            repeaterChild(['ref' => 'self', 'required' => true, 'show_when' => $self]),
            repeaterChild(['name' => 'Hidden value', 'hidden' => true, 'required' => true]),
            repeaterChild(['name' => 'Wrong owner', 'show_when' => [
                'version' => 1, 'conditions' => [
                    'identifier' => 'self', 'value' => [
                        'property_meta' => ['id' => 'self', 'type' => 'number', 'scope' => 'item', 'repeater_id' => 'another-group'],
                        'operator' => 'equals', 'value' => 1,
                    ],
                ],
            ]]),
        ]]),
    ]]);
    $fields = $result['properties'][0]['repeater']['fields'];
    expect($fields[0])->not->toHaveKey('show_when')
        ->and($fields[0]['required'])->toBeFalse()
        ->and($fields[1]['required'])->toBeFalse()
        ->and($fields[2])->not->toHaveKey('show_when');
});

it('keeps the structured repeater capability schema aligned with the canonical keys and actual field types', function () {
    $definitions = GenerateFormPrompt::buildJsonSchema()['schema']['definitions'] ?? GenerateFormPrompt::buildJsonSchema()['definitions'];
    expect($definitions['repeaterChild']['required'])->toContain('allow_creation', 'show_when')
        ->and($definitions['repeaterChild']['properties']['type']['enum'])->toBe([
            'text', 'number', 'select', 'date', 'email', 'phone_number', 'checkbox', 'url', 'computed',
        ])
        ->and(RepeaterSchema::ALLOWED_CHILD_KEYS)->toContain('allow_creation', 'show_when')
        ->and(RepeaterSchema::REJECTED_CHILD_KEYS)->toContain('logic', 'allow_other', 'suggest_past_answers');
});

it('caps how many questions one group can hold', function () {
    $many = [];

    for ($i = 0; $i < RepeaterSchema::MAX_CHILD_FIELDS + 4; $i++) {
        $many[] = repeaterChild(['name' => "Field {$i}"]);
    }

    $result = sanitize(['title' => 'Invoice', 'properties' => [repeaterBlock(['fields' => $many])]]);

    expect($result['properties'][0]['repeater']['fields'])->toHaveCount(RepeaterSchema::MAX_CHILD_FIELDS);
});

it('drops a generated group when the plan does not carry repeatable groups', function () {
    $sanitizer = new FormBlueprintSanitizer(
        PresentationRules::MODE_CLASSIC,
        GeneratedFormCapabilities::fromParams([GeneratedFormCapabilities::PARAM_KEY => [RepeaterSchema::FEATURE => false]])
    );

    $result = $sanitizer->sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(),
        blueprintBlock('text', ['name' => 'Supplier']),
    ]]);

    // A blocked *type* has no reduced form to fall back to, unlike a blocked
    // flag which simply goes away.
    expect(array_column($result['properties'], 'name'))->toBe(['Supplier']);
});

it('offers repeatable groups to the model only when the plan carries them', function () {
    $entitled = PresentationRules::buildContext([GeneratedFormCapabilities::PARAM_KEY => [RepeaterSchema::FEATURE => true]]);
    $blocked = PresentationRules::buildContext([GeneratedFormCapabilities::PARAM_KEY => [RepeaterSchema::FEATURE => false]]);

    expect($entitled['allowedFieldTypes'])->toContain(RepeaterSchema::TYPE)
        ->and($blocked['allowedFieldTypes'])->not->toContain(RepeaterSchema::TYPE);

    // Both presentation modes read the same filtered list.
    foreach ([PresentationRules::MODE_FOCUSED, PresentationRules::MODE_CLASSIC] as $mode) {
        $context = PresentationRules::buildContext([
            GeneratedFormCapabilities::PARAM_KEY => [RepeaterSchema::FEATURE => false],
            'presentation_mode' => $mode,
        ]);

        expect($context['allowedFieldTypes'])->not->toContain(RepeaterSchema::TYPE);
    }
});

it('never puts a group in a schema the plan cannot use', function () {
    $schemaFor = fn (bool $entitled): array => GenerateFormPrompt::buildJsonSchema(
        PresentationRules::buildContext([
            GeneratedFormCapabilities::PARAM_KEY => [RepeaterSchema::FEATURE => $entitled],
        ])['allowedFieldTypes']
    );

    $blocked = $schemaFor(false);
    $entitled = $schemaFor(true);

    $types = function (array $schema): array {
        $found = [];
        $walk = function (array $node) use (&$walk, &$found) {
            foreach ($node as $key => $value) {
                if ($key === 'enum' && is_array($value)) {
                    $found = array_merge($found, array_filter($value, 'is_string'));
                } elseif (is_array($value)) {
                    $walk($value);
                }
            }
        };
        $walk($schema);

        return $found;
    };

    expect($types($blocked))->not->toContain(RepeaterSchema::TYPE)
        ->and($types($entitled))->toContain(RepeaterSchema::TYPE);
});

it('refuses a formula that points at a group or into one', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock(['fields' => [repeaterChild(['name' => 'Amount'])]], ['ref' => 'lines', 'name' => 'Budget lines']),
        blueprintBlock('computed', ['ref' => 'total', 'name' => 'Total'], ['formula' => '{lines} * 2']),
        blueprintBlock('computed', ['ref' => 'child_total', 'name' => 'Child total'], ['formula' => '{amount} + 1']),
    ]]);

    $computed = array_values(array_filter($result['properties'], fn ($b) => $b['type'] === 'computed'));

    // A group is a list of entries; a child lives in a scope no top-level
    // formula can see. Either one evaluates to a visible error, so neither
    // formula survives — the field stays for the author to fix.
    expect($computed)->toHaveCount(2);

    foreach ($computed as $block) {
        expect($block)->not->toHaveKey('formula');
    }
});

it('refuses a condition that tests a group', function () {
    $result = sanitize(['title' => 'Invoice', 'properties' => [
        repeaterBlock([], ['ref' => 'lines', 'name' => 'Budget lines']),
        blueprintBlock('text', ['ref' => 'note', 'name' => 'Note'], ['logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'lines',
                    'value' => [
                        'property_meta' => ['id' => 'lines', 'type' => RepeaterSchema::TYPE],
                        'operator' => 'equals',
                        'value' => '1',
                    ],
                ]],
            ],
            'actions' => ['show-block'],
        ]]),
    ]]);

    $note = array_values(array_filter($result['properties'], fn ($b) => ($b['name'] ?? null) === 'Note'))[0];

    expect($note)->not->toHaveKey('logic');
});

it('keeps a group out of a schema definition list that cannot use it', function () {
    $allowed = PresentationRules::buildContext([
        GeneratedFormCapabilities::PARAM_KEY => [RepeaterSchema::FEATURE => false],
    ])['allowedFieldTypes'];

    $definitions = GenerateFormPrompt::buildJsonSchema($allowed)['definitions'];

    // Withheld means absent, not merely unreferenced: a definition the model
    // can read is a capability the model will try to use.
    expect(array_keys($definitions))
        ->not->toContain('repeaterProperty')
        ->not->toContain('repeaterChild')
        ->and($definitions)->toHaveKey('baseProperty');
});
