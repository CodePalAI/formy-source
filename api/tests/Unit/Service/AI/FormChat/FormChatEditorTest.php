<?php

use App\Service\AI\FormChat\FormChatEditor;
use Illuminate\Support\Str;

/**
 * The applier is where "the AI changed my form" either stays a safe, reversible
 * edit or turns into data loss. Its contract is that a block nobody named comes
 * out untouched — same id, same settings, same position — so most of what is
 * asserted here is what *did not* happen.
 */

function chatBlock(string $type, array $core = [], array $extra = []): array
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

function textBlock(array $core = []): array
{
    return chatBlock('text', $core, [
        'multi_lines' => false,
        'generates_uuid' => false,
        'max_char_limit' => 500,
        'hide_field_name' => false,
        'show_char_limit' => false,
        'secret_input' => false,
        'generates_auto_increment_id' => false,
    ]);
}

function existingForm(): array
{
    return [
        ['id' => '11111111-1111-4111-8111-111111111111', 'type' => 'text', 'name' => 'שם מלא', 'required' => true],
        ['id' => '22222222-2222-4222-8222-222222222222', 'type' => 'email', 'name' => 'אימייל', 'placeholder' => 'you@example.com'],
        ['id' => '33333333-3333-4333-8333-333333333333', 'type' => 'date', 'name' => 'תאריך'],
    ];
}

function applyOperations(array $operations, ?array $properties = null): array
{
    return (new FormChatEditor())->apply($properties ?? existingForm(), $operations);
}

it('adds a block after the one it names and leaves the rest alone', function () {
    $before = existingForm();

    $result = applyOperations([
        [
            'action' => 'add',
            'after_ref' => 'b1',
            'block' => chatBlock('phone_number', ['name' => 'טלפון'], ['use_simple_text_input' => false]),
        ],
    ]);

    $properties = $result['properties'];

    expect($properties)->toHaveCount(4)
        ->and($properties[1]['type'])->toBe('phone_number')
        ->and($properties[1]['name'])->toBe('טלפון')
        ->and(Str::isUuid($properties[1]['id']))->toBeTrue()
        // The untouched blocks come out identical, not merely equivalent.
        ->and($properties[0])->toBe($before[0])
        ->and($properties[2])->toBe($before[1])
        ->and($properties[3])->toBe($before[2])
        ->and($result['changes'])->toHaveCount(1)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_ADDED);
});

it('rejects an unknown insertion anchor rather than claiming the requested placement', function () {
    $result = applyOperations([
        ['action' => 'add', 'after_ref' => 'b99', 'block' => chatBlock('url', ['name' => 'אתר'], ['max_char_limit' => 500])],
    ]);

    expect($result['properties'])->toBe(existingForm())
        ->and($result['changes'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('invalid_anchor');
});

it('keeps a block id when it is updated, so its answers stay attached', function () {
    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b2',
            'block' => chatBlock('email', ['name' => 'כתובת אימייל', 'required' => true], ['max_char_limit' => 500]),
        ],
    ]);

    $block = $result['properties'][1];

    expect($block['id'])->toBe('22222222-2222-4222-8222-222222222222')
        ->and($block['name'])->toBe('כתובת אימייל')
        ->and($block['required'])->toBeTrue()
        ->and($result['properties'])->toHaveCount(3)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_UPDATED);
});

it('keeps item answers and calculations attached when an update echoes an unchanged group definition', function () {
    $amountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    $reportId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    $group = [
        'id' => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        'type' => 'repeater', 'name' => 'סעיפים', 'total_field' => $amountId,
        'repeater' => ['fields' => [
            ['id' => $amountId, 'name' => 'סכום', 'type' => 'number'],
            ['id' => $reportId, 'name' => 'סכום לדוח', 'type' => 'computed', 'formula' => '-{' . $amountId . '}'],
        ]],
    ];

    $result = applyOperations([[
        'action' => 'update', 'ref' => 'b1', 'changed_keys' => ['name', 'repeater'],
        'block' => chatBlock('repeater', ['name' => 'סעיפים תקציביים'], ['repeater' => $group['repeater']]),
    ]], [$group]);

    expect($result['properties'][0]['name'])->toBe('סעיפים תקציביים')
        ->and(array_column($result['properties'][0]['repeater']['fields'], 'id'))->toBe([$amountId, $reportId])
        ->and($result['properties'][0]['repeater']['fields'][1]['formula'])->toBe('-{' . $amountId . '}');
});

it('clears a modelled setting the update did not repeat', function () {
    // An update states the block as it should *be*, so a placeholder left out
    // of the answer is a placeholder the owner asked to remove.
    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b2',
            'block' => chatBlock('email', ['name' => 'אימייל'], ['max_char_limit' => 500]),
        ],
    ]);

    expect($result['properties'][1])->not->toHaveKey('placeholder');
});

it('preserves conditional logic the response schema cannot express', function () {
    // Renaming a field must not silently delete the rule that decides whether
    // it is shown at all.
    $properties = existingForm();
    $properties[2]['logic'] = [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => []],
        'actions' => ['show-block'],
    ];

    $result = applyOperations([
        ['action' => 'update', 'ref' => 'b3', 'block' => chatBlock('date', ['name' => 'תאריך הגעה'], [
            'with_time' => false,
            'time_only' => false,
            'date_range' => false,
            'prefill_today' => false,
            'disable_past_dates' => false,
            'disable_future_dates' => false,
        ])],
    ], $properties);

    expect($result['properties'][2]['logic'])->toBe($properties[2]['logic'])
        ->and($result['properties'][2]['name'])->toBe('תאריך הגעה');
});

it('drops the old type settings when a block changes type', function () {
    $properties = existingForm();
    $properties[0]['max_char_limit'] = 120;

    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => chatBlock('select', ['name' => 'שם מלא'], [
                'select' => ['options' => [['name' => 'כן', 'id' => 'yes'], ['name' => 'לא', 'id' => 'no']]],
                'without_dropdown' => true,
                'allow_creation' => false,
                'shuffle_options' => false,
            ]),
        ],
    ], $properties);

    expect($result['properties'][0]['type'])->toBe('select')
        ->and($result['properties'][0]['id'])->toBe('11111111-1111-4111-8111-111111111111')
        ->and($result['properties'][0])->not->toHaveKey('max_char_limit');
});

it('removes only the block a delete names', function () {
    $before = existingForm();

    $result = applyOperations([
        ['action' => 'delete', 'ref' => 'b2'],
    ]);

    expect($result['properties'])->toHaveCount(2)
        ->and($result['properties'][0])->toBe($before[0])
        ->and($result['properties'][1])->toBe($before[2])
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_REMOVED)
        ->and($result['changes'][0]['name'])->toBe('אימייל');
});

it('ignores an operation naming a block that is not in the form', function () {
    $before = existingForm();

    $result = applyOperations([
        ['action' => 'delete', 'ref' => 'b9'],
        ['action' => 'update', 'ref' => 'b9', 'block' => textBlock(['name' => 'רפאים'])],
    ]);

    expect($result['properties'])->toBe($before)
        ->and($result['changes'])->toBe([]);
});

it('moves a block to the top when no anchor is given', function () {
    $result = applyOperations([
        ['action' => 'move', 'ref' => 'b3', 'after_ref' => null],
    ]);

    expect(array_column($result['properties'], 'name'))->toBe(['תאריך', 'שם מלא', 'אימייל'])
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_MOVED);
});

it('leaves a block where it is when the move names a missing anchor', function () {
    $before = existingForm();

    $result = applyOperations([
        ['action' => 'move', 'ref' => 'b1', 'after_ref' => 'b42'],
    ]);

    expect($result['properties'])->toBe($before)
        ->and($result['changes'])->toBe([]);
});

it('places a block added this turn relative to another added this turn', function () {
    $result = applyOperations([
        ['action' => 'add', 'after_ref' => null, 'block' => textBlock(['ref' => 'city', 'name' => 'עיר'])],
        ['action' => 'add', 'after_ref' => 'city', 'block' => textBlock(['ref' => 'street', 'name' => 'רחוב'])],
    ]);

    $names = array_column($result['properties'], 'name');

    expect(array_slice($names, -2))->toBe(['עיר', 'רחוב'])
        ->and($result['properties'])->toHaveCount(5);
});

it('points a computed formula at the real ids of the blocks it names', function () {
    // The model writes `{b1}` because that is the ref it was shown; the formula
    // engine only understands uuids.
    $result = applyOperations([
        ['action' => 'add', 'after_ref' => null, 'block' => chatBlock('computed', ['name' => 'סה"כ'], [
            'formula' => '{b1}',
        ])],
    ]);

    $computed = $result['properties'][3];

    expect($computed['type'])->toBe('computed')
        ->and($computed['formula'])->toBe('{11111111-1111-4111-8111-111111111111}');
});

it('strips a block that promises a card charge the form cannot make', function () {
    // The form has no payment field, so copy claiming one is a promise to the
    // respondent that nothing in the product will keep.
    $result = applyOperations([
        ['action' => 'add', 'after_ref' => null, 'block' => chatBlock('nf-text', ['name' => 'תשלום'], [
            'content' => '<p>כרטיס אשראי שלכם יחויב בסיום.</p>',
            'align' => 'right',
        ])],
    ]);

    expect($result['properties'])->toHaveCount(3)
        ->and($result['changes'])->toBe([]);
});

it('leaves payment wording alone on a form that really does charge', function () {
    // Judged against the whole form, not this turn's batch: a form with a real
    // payment field is entitled to say so, and a batch that happens not to
    // include that field must not strip legitimate copy off it.
    $properties = existingForm();
    $properties[] = [
        'id' => '44444444-4444-4444-8444-444444444444',
        'type' => 'payment',
        'name' => 'תשלום',
    ];

    $result = applyOperations([
        ['action' => 'add', 'after_ref' => null, 'block' => chatBlock('nf-text', ['name' => 'הסבר'], [
            'content' => '<p>כרטיס האשראי יחויב בסיום התהליך.</p>',
            'align' => 'right',
        ])],
    ], $properties);

    expect($result['properties'])->toHaveCount(5)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_ADDED);
});

it('configures a block it adds for the mode the form is presented in', function () {
    // Focused mode renders a small choice set through its own selector, which
    // means turning *off* the radio-button rendering. Without this pass a field
    // added by conversation renders as the classic control beside fields that
    // do not — visibly inconsistent the moment the author opens the preview.
    $operations = [
        ['action' => 'add', 'after_ref' => null, 'block' => chatBlock('select', ['name' => 'עיר'], [
            'select' => ['options' => [['name' => 'תל אביב', 'id' => 'tlv'], ['name' => 'חיפה', 'id' => 'hfa']]],
            'without_dropdown' => true,
            'allow_creation' => true,
            'shuffle_options' => false,
        ])],
    ];

    $focused = (new FormChatEditor())->apply(existingForm(), $operations, ['presentation_style' => 'focused']);
    $classic = (new FormChatEditor())->apply(existingForm(), $operations, ['presentation_style' => 'classic']);

    expect($focused['properties'][3]['without_dropdown'])->toBeFalse()
        ->and($focused['properties'][3]['allow_creation'])->toBeFalse()
        // Classic mode is left exactly as the model configured it.
        ->and($classic['properties'][3]['without_dropdown'])->toBeTrue()
        ->and($classic['properties'][3]['allow_creation'])->toBeTrue();
});

it('attaches a conditional rule to the block it names', function () {
    // Conditional logic is the platform's headline branching feature, and the
    // assistant covering everything *except* it would be a gap the author feels
    // the first time they ask for "show this only if".
    $properties = existingForm();

    $result = (new FormChatEditor())->applyLogic($properties, [[
        'ref' => 'b3',
        'actions' => ['show-block'],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'b2', 'type' => 'email'],
                    'operator' => 'is_not_empty',
                    'value' => true,
                ],
            ]],
        ],
    ]]);

    $rule = $result['properties'][2]['logic'] ?? null;

    expect($rule)->not->toBeNull()
        ->and($rule['actions'])->toBe(['show-block'])
        // The rule is stored against the real block id, not the ref it was
        // written with.
        ->and($rule['conditions']['children'][0]['value']['property_meta']['id'])
        ->toBe('22222222-2222-4222-8222-222222222222')
        ->and($result['changes'])->toHaveCount(1)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_LOGIC);
});

it('reports no change for a rule the validator rejects', function () {
    // The sanitizer drops a rule whose operator is illegal for its target. A
    // transcript claiming a rule that never landed is worse than one that says
    // nothing.
    $properties = existingForm();

    $result = (new FormChatEditor())->applyLogic($properties, [[
        'ref' => 'b3',
        'actions' => ['show-block'],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'b2', 'type' => 'email'],
                    'operator' => 'not_a_real_operator',
                    'value' => 'x',
                ],
            ]],
        ],
    ]]);

    expect($result['properties'])->toBe($properties)
        ->and($result['changes'])->toBe([]);
});

it('refuses a rule that points at a block this turn removed', function () {
    // The logic stage runs against the finished form, so a condition can only
    // name a block that survived — one testing a deleted block could never
    // evaluate.
    $properties = array_slice(existingForm(), 0, 2);

    $result = (new FormChatEditor())->applyLogic($properties, [[
        'ref' => 'b2',
        'actions' => ['show-block'],
        'conditions' => [
            'operatorIdentifier' => 'and',
            'children' => [[
                'value' => [
                    'property_meta' => ['id' => 'b3', 'type' => 'date'],
                    'operator' => 'is_not_empty',
                    'value' => true,
                ],
            ]],
        ],
    ]]);

    expect($result['changes'])->toBe([]);
});

it('names the surviving blocks for the logic stage in the same ref vocabulary', function () {
    $blocks = FormChatEditor::blocksForLogic(existingForm());

    expect(array_column($blocks, 'ref'))->toBe(['b1', 'b2', 'b3'])
        ->and($blocks[1]['type'])->toBe('email')
        ->and($blocks[1]['name'])->toBe('אימייל');
});

it('returns the form untouched when the answer carries no operations', function () {
    $before = existingForm();

    $result = applyOperations([]);

    expect($result['properties'])->toBe($before)
        ->and($result['changes'])->toBe([]);
});

it('never gives an added block the id of a block that is already in the form', function () {
    // The sanitizer drops payloads routinely — an optionless choice field, a
    // media block with no URL — so the results it returns do not line up with
    // the payloads it was given. Matching them back by anything other than id
    // let an `add` inherit an `update`'s block, uuid included, and two blocks
    // sharing an id means two questions sharing one stored answer.
    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b2',
            'block' => chatBlock('email', ['name' => 'אימייל'], ['max_char_limit' => 500]),
        ],
        [
            // Same name, and rejected outright by the sanitizer for having no
            // options — which is what makes the results and payloads diverge.
            'action' => 'add',
            'after_ref' => null,
            'block' => chatBlock('select', ['name' => 'אימייל'], [
                'select' => ['options' => []],
                'without_dropdown' => false,
                'allow_creation' => false,
                'shuffle_options' => false,
            ]),
        ],
    ]);

    $ids = array_column($result['properties'], 'id');

    expect($ids)->toBe(array_unique($ids))
        ->and($result['properties'])->toHaveCount(3)
        ->and($result['changes'])->toHaveCount(1)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_UPDATED);
});

it('keeps a dropped payload from stealing another operation result', function () {
    // The mirror image: the *update* is the one the sanitizer rejects, so the
    // added block must still be added, under its own new id.
    $before = existingForm();

    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => chatBlock('select', ['name' => 'שם מלא'], [
                'select' => ['options' => []],
                'without_dropdown' => false,
                'allow_creation' => false,
                'shuffle_options' => false,
            ]),
        ],
        ['action' => 'add', 'after_ref' => null, 'block' => textBlock(['name' => 'שם מלא'])],
    ]);

    $ids = array_column($result['properties'], 'id');

    expect($result['properties'])->toHaveCount(4)
        ->and($ids)->toBe(array_unique($ids))
        // The rejected update left its block exactly as it was.
        ->and($result['properties'][0])->toBe($before[0])
        ->and($result['changes'])->toHaveCount(1)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_ADDED);
});

it('refuses to rewrite a block type the answer format cannot express', function () {
    // A payment block has an amount, a currency and a connected Stripe account,
    // none of which the response schema models. Structured output can only come
    // back as some other type, and applying that as a type change would strip
    // the field down to a plain number.
    $properties = existingForm();
    $properties[] = [
        'id' => '44444444-4444-4444-8444-444444444444',
        'type' => 'payment',
        'name' => 'תשלום',
        'amount' => 120,
        'currency' => 'ILS',
    ];

    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b4',
            'block' => chatBlock('number', ['name' => 'סכום לתשלום'], ['is_rating' => false]),
        ],
    ], $properties);

    expect($result['properties'][3])->toBe($properties[3])
        ->and($result['changes'])->toBe([]);
});

it('still lets a block it cannot rewrite be removed or reordered', function () {
    // Refusing an update is about not destroying settings. "Remove the payment
    // field" is a perfectly ordinary request and loses nothing that undo cannot
    // put back.
    $properties = existingForm();
    $properties[] = [
        'id' => '44444444-4444-4444-8444-444444444444',
        'type' => 'payment',
        'name' => 'תשלום',
    ];

    $result = applyOperations([['action' => 'delete', 'ref' => 'b4']], $properties);

    expect($result['properties'])->toHaveCount(3)
        ->and($result['changes'][0]['type'])->toBe(FormChatEditor::CHANGE_REMOVED);
});

it('carries conditional logic across a change of block type', function () {
    // The rule names blocks, not settings, so it survives the question changing
    // shape — and silently dropping it would break a branch elsewhere.
    $properties = existingForm();
    $properties[0]['logic'] = [
        'conditions' => ['operatorIdentifier' => 'and', 'children' => []],
        'actions' => ['show-block'],
    ];

    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => chatBlock('select', ['name' => 'שם מלא'], [
                'select' => ['options' => [['name' => 'כן', 'id' => 'yes'], ['name' => 'לא', 'id' => 'no']]],
                'without_dropdown' => true,
                'allow_creation' => false,
                'shuffle_options' => false,
            ]),
        ],
    ], $properties);

    expect($result['properties'][0]['type'])->toBe('select')
        ->and($result['properties'][0]['logic'])->toBe($properties[0]['logic']);
});

it('keeps per-option settings the model was never shown', function () {
    // The schema models an option as a name and an id, and the sanitizer
    // rebuilds it as exactly that. Everything else an author configured on the
    // option is invisible to the model, so a request as small as "rename the
    // second option" came back with all of it silently gone.
    $before = [
        [
            'id' => '44444444-4444-4444-8444-444444444444',
            'type' => 'select',
            'name' => 'יישוב',
            'select' => [
                'options' => [
                    ['id' => 'a', 'name' => 'חיפה', 'score' => 5, 'image' => 'https://example.test/a.png', 'conditions' => ['operatorIdentifier' => 'and', 'children' => []]],
                    ['id' => 'b', 'name' => 'תל אביב'],
                ],
            ],
        ],
    ];

    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => chatBlock('select', ['name' => 'יישוב'], [
                'select' => ['options' => [
                    ['id' => 'a', 'name' => 'חיפה'],
                    ['id' => 'b', 'name' => 'תל אביב רבתי'],
                ]],
            ]),
        ],
    ], $before);

    $options = $result['properties'][0]['select']['options'];

    expect($options[0]['score'])->toBe(5)
        ->and($options[0]['image'])->toBe('https://example.test/a.png')
        ->and($options[0]['conditions'])->toBe(['operatorIdentifier' => 'and', 'children' => []])
        // The model's own keys still win, so a rename it was asked for lands.
        ->and($options[1]['name'])->toBe('תל אביב רבתי');
});

it('matches a renamed option by its id when carrying settings over', function () {
    $before = [
        [
            'id' => '55555555-5555-4555-8555-555555555555',
            'type' => 'select',
            'name' => 'יישוב',
            'select' => ['options' => [['id' => 'a', 'name' => 'חיפה', 'score' => 3]]],
        ],
    ];

    $result = applyOperations([
        [
            'action' => 'update',
            'ref' => 'b1',
            'block' => chatBlock('select', ['name' => 'יישוב'], [
                'select' => ['options' => [['id' => 'a', 'name' => 'חיפה והקריות']]],
            ]),
        ],
    ], $before);

    $option = $result['properties'][0]['select']['options'][0];

    expect($option['name'])->toBe('חיפה והקריות')
        ->and($option['score'])->toBe(3);
});

/**
 * Form-level actions are proposed, never applied.
 *
 * The server cannot price them: the form travels in the request body because
 * the editor holds unsaved edits, so nothing here knows how many answers a
 * pruned block is carrying. What this filter owes the client is that every
 * proposal reaching it is one worth putting a question on screen for.
 */
it('passes a real mode switch through as a proposal', function () {
    $proposals = FormChatEditor::proposals(
        [['action' => 'set_presentation_style', 'style' => 'focused']],
        ['presentation_style' => 'classic'],
    );

    expect($proposals)->toBe([['action' => 'set_presentation_style', 'style' => 'focused']]);
});

it('drops a switch to the mode the form is already in', function () {
    // Otherwise the owner is asked to authorise nothing, which is how people
    // learn to confirm without reading.
    $proposals = FormChatEditor::proposals(
        [['action' => 'set_presentation_style', 'style' => 'classic']],
        ['presentation_style' => 'classic'],
    );

    expect($proposals)->toBe([]);
});

it('treats a missing current style as classic, matching the form default', function () {
    expect(FormChatEditor::proposals([['action' => 'set_presentation_style', 'style' => 'classic']]))
        ->toBe([])
        ->and(FormChatEditor::proposals([['action' => 'set_presentation_style', 'style' => 'focused']]))
        ->toBe([['action' => 'set_presentation_style', 'style' => 'focused']]);
});

it('refuses a style the form cannot be in', function () {
    $proposals = FormChatEditor::proposals(
        [['action' => 'set_presentation_style', 'style' => 'typeform']],
        ['presentation_style' => 'classic'],
    );

    expect($proposals)->toBe([]);
});

it('refuses an action the schema never defined', function () {
    // An allow-list: a model naming something plausible must not reach the
    // owner as a question about their live form.
    $proposals = FormChatEditor::proposals(
        [['action' => 'delete_form'], ['action' => 'publish']],
        ['presentation_style' => 'classic'],
    );

    expect($proposals)->toBe([]);
});

it('asks once even when the turn asks twice', function () {
    $proposals = FormChatEditor::proposals([
        ['action' => 'set_presentation_style', 'style' => 'focused'],
        ['action' => 'set_presentation_style', 'style' => 'focused'],
    ], ['presentation_style' => 'classic']);

    expect($proposals)->toHaveCount(1);
});

it('survives an answer that is not shaped like operations at all', function () {
    expect(FormChatEditor::proposals(null))->toBe([])
        ->and(FormChatEditor::proposals('set_presentation_style'))->toBe([])
        ->and(FormChatEditor::proposals(['not-an-array']))->toBe([])
        ->and(FormChatEditor::proposals([['style' => 'focused']]))->toBe([]);
});
