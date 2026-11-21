<?php

use App\Http\Requests\Forms\CreatePaymentIntentRequest;
use App\Models\Forms\Form;
use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;
use App\Service\Forms\Computed\ComputedDisplay;
use App\Service\Forms\Computed\ComputedFieldResolver;

function makeResolverForm(array $properties): Form
{
    $form = new Form();
    $form->properties = $properties;
    return $form;
}

function makeResolver(): ComputedFieldResolver
{
    return new ComputedFieldResolver(new ArithmeticExpressionEvaluator());
}

it('ignores stale answers for deleted formula inputs', function () {
    $form = makeResolverForm([
        ['id' => 'price', 'type' => 'number'],
        ['id' => 'quantity', 'type' => 'number'],
        ['id' => 'total', 'type' => 'computed', 'formula' => '{price} * {quantity}'],
    ]);
    $answers = ['price' => 50, 'quantity' => 3, 'total' => 999];

    expect(makeResolver()->resolveForForm($form, $answers))->toBe(['total' => 150.0]);

    $form->properties = array_values(array_filter(
        $form->properties,
        fn ($field) => $field['id'] !== 'quantity',
    ));

    expect(makeResolver()->resolveForForm($form, $answers))->toBe(['total' => null]);
});

it('applies logic conditions that reference computed fields', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'base_value',
                'name' => 'Base Value',
                'type' => 'number',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'double_value',
                'name' => 'Double Value',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => '{base_value} * 2',
            ],
            [
                'id' => 'approval_note',
                'name' => 'Approval Note',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [
                            [
                                'identifier' => 'double_value',
                                'value' => [
                                    'operator' => 'greater_than_or_equal_to',
                                    'property_meta' => [
                                        'id' => 'double_value',
                                        'type' => 'computed',
                                    ],
                                    'value' => 10,
                                ],
                            ],
                        ],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'base_value' => 5, 'expected_form_revision' => $form->definition_revision,
    ])
        ->assertStatus(422)
        ->assertJson([
            'errors' => [
                'approval_note' => ['The Approval Note field is required.'],
            ],
        ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'base_value' => 4, 'expected_form_revision' => $form->definition_revision,
    ])
        ->assertSuccessful();
});

it('overwrites client-provided computed values with server-calculated values', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'subtotal',
                'name' => 'Subtotal',
                'type' => 'number',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'tax',
                'name' => 'Tax',
                'type' => 'number',
                'hidden' => false,
                'required' => true,
            ],
            [
                'id' => 'total',
                'name' => 'Total',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => '{subtotal} + {tax}',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'subtotal' => 17,
        'tax' => 3,
        'total' => 99999,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission)->not->toBeNull();
    expect((float) ($submission->data['total'] ?? 0))->toBe(20.0);
});

it('totals a scored questionnaire and stores the labels the respondent chose', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    // The customer's case: Hebrew sentences as answers, each worth 1-4 points,
    // with a final block that only appears above a threshold.
    $question = fn (string $id) => [
        'id' => $id,
        'name' => $id,
        'type' => 'select',
        'hidden' => false,
        'required' => true,
        'option_scores_enabled' => true,
        $id => null,
        'select' => [
            'options' => [
                ['id' => "{$id}-a", 'name' => "{$id} כמעט אף פעם", 'score' => 1],
                ['id' => "{$id}-b", 'name' => "{$id} לפעמים", 'score' => 2],
                ['id' => "{$id}-c", 'name' => "{$id} לעיתים קרובות", 'score' => 4],
            ],
        ],
    ];

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            collect($question('q1'))->except('q1')->all(),
            collect($question('q2'))->except('q2')->all(),
            [
                'id' => 'score',
                'name' => 'Score',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => '{q1} + {q2}',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'q1' => 'q1 לעיתים קרובות',
        'q2' => 'q2 לפעמים',
        'score' => 999,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission)->not->toBeNull();
    expect((float) $submission->data['score'])->toBe(6.0);
    // The answers themselves stay as labels, which is what the results table,
    // the notification email and the CSV export show.
    expect($submission->data['q1'])->toBe('q1 לעיתים קרובות');
});

it('leaves a scored question numeric only for the formula, not for a legacy unscored form', function () {
    $resolver = makeResolver();

    $scored = makeResolverForm([
        [
            'id' => 'q1',
            'type' => 'select',
            'option_scores_enabled' => true,
            'select' => ['options' => [['id' => 'a', 'name' => 'מסכים מאוד', 'score' => 4]]],
        ],
        ['id' => 'total', 'type' => 'computed', 'formula' => '{q1} * 10'],
    ]);

    expect($resolver->resolveForForm($scored, ['q1' => 'מסכים מאוד'])['total'])->toBe(40.0);

    // Without the opt-in, the label still falls through to the legacy
    // "first number in the string" coercion every existing form relies on.
    $legacy = makeResolverForm([
        [
            'id' => 'q1',
            'type' => 'select',
            'select' => ['options' => [['id' => 'a', 'name' => '3 stars', 'score' => 4]]],
        ],
        ['id' => 'total', 'type' => 'computed', 'formula' => '{q1} * 10'],
    ]);

    expect($resolver->resolveForForm($legacy, ['q1' => '3 stars'])['total'])->toBe(30.0);
});

it('blanks the total until every scored question is answered', function () {
    $form = makeResolverForm([
        [
            'id' => 'q1',
            'type' => 'select',
            'option_scores_enabled' => true,
            'select' => ['options' => [['id' => 'a', 'name' => 'כן', 'score' => 4]]],
        ],
        [
            'id' => 'q2',
            'type' => 'select',
            'option_scores_enabled' => true,
            'select' => ['options' => [['id' => 'a', 'name' => 'כן', 'score' => 4]]],
        ],
        ['id' => 'total', 'type' => 'computed', 'formula' => '{q1} + {q2}'],
    ]);

    // A partial total would read as a real, and misleadingly low, result.
    expect(makeResolver()->resolveForForm($form, ['q1' => 'כן'])['total'])->toBeNull();
    expect(makeResolver()->resolveForForm($form, ['q1' => 'כן', 'q2' => 'כן'])['total'])->toBe(8.0);
});

it('converts amounts to proper minor currency units', function () {
    /** @var CreatePaymentIntentRequest $request */
    $request = CreatePaymentIntentRequest::create('/fake', 'POST');

    expect($request->resolveMinorAmount(19.99, 'USD'))->toBe(1999)
        ->and($request->resolveMinorAmount(1500, 'JPY'))->toBe(1500)
        ->and($request->resolveMinorAmount(19.999, 'BHD'))->toBe(19999);
});

it('returns null for empty formulas', function () {
    $form = makeResolverForm([
        ['id' => 'total', 'type' => 'computed', 'formula' => ''],
    ]);
    expect(makeResolver()->resolveForForm($form, []))->toBe(['total' => null]);
});

it('returns null for self-referencing formulas', function () {
    $form = makeResolverForm([
        ['id' => 'total', 'type' => 'computed', 'formula' => '{total} + 1'],
    ]);
    expect(makeResolver()->resolveForForm($form, ['total' => 5]))->toBe(['total' => null]);
});

it('detects multi-node cycles', function () {
    $form = makeResolverForm([
        ['id' => 'a', 'type' => 'computed', 'formula' => '{b} + 1'],
        ['id' => 'b', 'type' => 'computed', 'formula' => '{c} + 1'],
        ['id' => 'c', 'type' => 'computed', 'formula' => '{a} + 1'],
    ]);
    $result = makeResolver()->resolveForForm($form, []);
    expect($result['a'])->toBeNull()
        ->and($result['b'])->toBeNull()
        ->and($result['c'])->toBeNull();
});

it('returns null on divide-by-zero', function () {
    $form = makeResolverForm([
        ['id' => 'q', 'type' => 'computed', 'formula' => '{a} / {b}'],
    ]);
    expect(makeResolver()->resolveForForm($form, ['a' => 10, 'b' => 0]))->toBe(['q' => null]);
});

it('returns null for invalid expressions', function () {
    $form = makeResolverForm([
        ['id' => 'q', 'type' => 'computed', 'formula' => '1 + + 2'],
    ]);
    expect(makeResolver()->resolveForForm($form, []))->toBe(['q' => null]);
});

it('returns null when a referenced field has no numeric value', function () {
    $form = makeResolverForm([
        ['id' => 'q', 'type' => 'computed', 'formula' => '{a} + 1'],
    ]);
    expect(makeResolver()->resolveForForm($form, ['a' => 'not-a-number']))->toBe(['q' => null]);
});

it('rejects formulas exceeding the length cap', function () {
    $longFormula = str_repeat('1+', ComputedFieldResolver::MAX_FORMULA_LENGTH) . '1';
    $form = makeResolverForm([
        ['id' => 'q', 'type' => 'computed', 'formula' => $longFormula],
    ]);
    expect(makeResolver()->resolveForForm($form, []))->toBe(['q' => null]);
});

it('rejects forms with too many computed fields', function () {
    $properties = [];
    for ($i = 0; $i <= ComputedFieldResolver::MAX_COMPUTED_FIELDS; $i++) {
        $properties[] = ['id' => "c{$i}", 'type' => 'computed', 'formula' => '1 + 1'];
    }
    $form = makeResolverForm($properties);
    expect(makeResolver()->resolveForForm($form, []))->toBe([]);
});

it('coerces messy mention values consistently with token references', function () {
    $form = makeResolverForm([
        ['id' => 'a', 'type' => 'number'],
        ['id' => 'mention_total', 'type' => 'computed', 'formula' => '<span mention mention-field-id="a">A</span> + 1'],
        ['id' => 'token_total', 'type' => 'computed', 'formula' => '{a} + 1'],
    ]);
    $result = makeResolver()->resolveForForm($form, ['a' => '5 dollars']);
    expect($result['mention_total'])->toBe(6.0)
        ->and($result['token_total'])->toBe(6.0);
});

/**
 * "שעה בלבד" (`time_only`) date fields store a bare `H:i` with no date, which
 * is exactly how an author writes an entrance/exit pair. They are read as
 * seconds since midnight rather than through `strtotime`, which would anchor
 * them to *today* and put two endpoints either side of midnight a day apart.
 *
 * Mirrors `client/lib/forms/computed/timeDifference.js`; the live read-out the
 * respondent watches and the value stored here must agree.
 */
describe('hours-only date references', function () {
    $clockForm = fn () => makeResolverForm([
        ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
        ['id' => 'leaving', 'type' => 'date', 'time_only' => true],
        ['id' => 'stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{leaving} - {entrance}'],
    ]);

    it('subtracts two clock times into seconds', function () use ($clockForm) {
        $result = makeResolver()->resolveForForm($clockForm(), [
            'entrance' => '09:00',
            'leaving' => '17:30',
        ]);

        expect($result['stay'])->toBe(30600.0);
    });

    it('reads a clock time as seconds since midnight, not as an instant today', function () {
        $form = makeResolverForm([
            ['id' => 'start', 'type' => 'date', 'time_only' => true],
            ['id' => 'hours', 'type' => 'computed', 'formula' => '{start} / 3600'],
        ]);

        expect(makeResolver()->resolveForForm($form, ['start' => '09:00']))->toBe(['hours' => 9.0]);
    });

    // Without a date there is nothing to carry the crossing, so the raw
    // subtraction is negative and stays that way unless the author opts in.
    it('stores a shift past midnight as a negative difference', function () use ($clockForm) {
        $result = makeResolver()->resolveForForm($clockForm(), [
            'entrance' => '22:00',
            'leaving' => '06:00',
        ]);

        expect($result['stay'])->toBe(-57600.0);
    });

    // `negative_behavior: overnight` is the author declaring the end is on the
    // next day, so the *stored* value is +8h — logic conditions, payments and
    // dependent formulas read the number, never the rendered sentence.
    it('stores the wrapped duration once the author opts into overnight', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date', 'time_only' => true],
            [
                'id' => 'stay',
                'type' => 'computed',
                'mode' => 'time_difference',
                'formula' => '{leaving} - {entrance}',
                'negative_behavior' => 'overnight',
            ],
        ]);

        expect(makeResolver()->resolveForForm($form, ['entrance' => '22:00', 'leaving' => '06:00']))
            ->toBe(['stay' => 28800.0]);
    });

    it('leaves a positive duration untouched, so the wrap cannot compound', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date', 'time_only' => true],
            [
                'id' => 'stay',
                'type' => 'computed',
                'mode' => 'time_difference',
                'formula' => '{leaving} - {entrance}',
                'negative_behavior' => 'overnight',
            ],
        ]);

        expect(makeResolver()->resolveForForm($form, ['entrance' => '09:00', 'leaving' => '17:30']))
            ->toBe(['stay' => 30600.0]);
    });

    // Switching a field back to "Number" hides the negative-behavior select
    // without clearing it, and the endpoint keys survive too. A numeric
    // formula must not quietly gain a day because of an option the author can
    // no longer see.
    it('ignores a leftover overnight behavior on a number-mode field', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date', 'time_only' => true],
            ['id' => 'price', 'type' => 'number'],
            ['id' => 'discount', 'type' => 'number'],
            [
                'id' => 'total',
                'type' => 'computed',
                'mode' => 'number',
                'formula' => '{price} - {discount}',
                'from_field' => 'entrance',
                'to_field' => 'leaving',
                'negative_behavior' => 'overnight',
            ],
        ]);

        expect(makeResolver()->resolveForForm($form, ['price' => 100, 'discount' => 3700]))
            ->toBe(['total' => -3600.0]);
    });

    // A computed field carrying no `mode` at all is a pre-existing number one.
    it('ignores a leftover overnight behavior on a field with no mode', function () {
        $form = makeResolverForm([
            ['id' => 'price', 'type' => 'number'],
            ['id' => 'discount', 'type' => 'number'],
            ['id' => 'total', 'type' => 'computed', 'formula' => '{price} - {discount}', 'negative_behavior' => 'overnight'],
        ]);

        expect(makeResolver()->resolveForForm($form, ['price' => 100, 'discount' => 3700]))
            ->toBe(['total' => -3600.0]);
    });

    // The wrap has to land before dependants read the value, or a price built
    // on the duration would come out negative for exactly the shifts the
    // option was added for.
    it('hands the wrapped duration to a formula that references it', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date', 'time_only' => true],
            [
                'id' => 'stay',
                'type' => 'computed',
                'mode' => 'time_difference',
                'formula' => '{leaving} - {entrance}',
                'negative_behavior' => 'overnight',
            ],
            ['id' => 'price', 'type' => 'computed', 'formula' => '{stay} / 3600 * 50'],
        ]);

        $result = makeResolver()->resolveForForm($form, ['entrance' => '22:00', 'leaving' => '06:00']);

        expect($result['stay'])->toBe(28800.0);
        expect($result['price'])->toBe(400.0);
    });

    // Flipping "hours only" on a field that is already an endpoint is a single
    // click, and epoch seconds minus seconds-since-midnight reads as roughly
    // fifty years. It has to fail closed rather than store that.
    it('refuses a formula that mixes an hours-only field with a dated one', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date'],
            ['id' => 'stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{leaving} - {entrance}'],
        ]);

        $result = makeResolver()->resolveForForm($form, [
            'entrance' => '09:00',
            'leaving' => '2026-07-30T17:30:00+03:00',
        ]);

        expect($result['stay'])->toBeNull();
    });

    // A form switched to hours-only keeps its older dated answers, which read
    // as empty on every other surface. The duration must agree.
    it('treats a legacy dated answer on an hours-only field as missing', function () use ($clockForm) {
        $result = makeResolver()->resolveForForm($clockForm(), [
            'entrance' => '2026-07-30T09:00:00+03:00',
            'leaving' => '17:30',
        ]);

        expect($result['stay'])->toBeNull();
    });

    it('rejects a clock string that is not a real time of day', function () use ($clockForm) {
        $result = makeResolver()->resolveForForm($clockForm(), [
            'entrance' => '24:00',
            'leaving' => '17:30',
        ]);

        expect($result['stay'])->toBeNull();
    });

    it('still subtracts two dated fields as absolute instants', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date'],
            ['id' => 'leaving', 'type' => 'date'],
            ['id' => 'stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{leaving} - {entrance}'],
        ]);

        $result = makeResolver()->resolveForForm($form, [
            'entrance' => '2026-07-30T09:00:00+03:00',
            'leaving' => '2026-07-30T12:30:00+03:00',
        ]);

        expect($result['stay'])->toBe(12600.0);
    });

    it('accepts the complete ISO grammar shared with the live preview', function (string $entrance, string $leaving) {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date'],
            ['id' => 'leaving', 'type' => 'date'],
            ['id' => 'stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{leaving} - {entrance}'],
        ]);

        expect(makeResolver()->resolveForForm($form, [
            'entrance' => $entrance,
            'leaving' => $leaving,
        ])['stay'])->toBe(3600.0);
    })->with([
        'date and minute precision' => ['2026-07-30 09:00', '2026-07-30 10:00'],
        'UTC suffix' => ['2026-07-30T09:00Z', '2026-07-30T10:00Z'],
        'colon offset' => ['2026-07-30T09:00:00+03:00', '2026-07-30T10:00:00+03:00'],
        'compact offset' => ['2026-07-30T09:00:00+0300', '2026-07-30T10:00:00+0300'],
        'fractional seconds' => ['2026-07-30T09:00:00.250Z', '2026-07-30T10:00:00.250Z'],
    ]);

    it('rejects relative date prose that the live JavaScript preview cannot parse', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date'],
            ['id' => 'leaving', 'type' => 'date'],
            ['id' => 'stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{leaving} - {entrance}'],
        ]);

        foreach (['tomorrow', 'next Monday', '2026-07-30 next Monday'] as $relative) {
            $result = makeResolver()->resolveForForm($form, [
                'entrance' => '2026-07-30T09:00:00+03:00',
                'leaving' => $relative,
            ]);

            expect($result['stay'])->toBeNull();
        }
    });

    it('rejects locale-dependent date strings that browsers parse inconsistently', function (string $value) {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date'],
            ['id' => 'leaving', 'type' => 'date'],
            ['id' => 'stay', 'type' => 'computed', 'mode' => 'time_difference', 'formula' => '{leaving} - {entrance}'],
        ]);

        expect(makeResolver()->resolveForForm($form, [
            'entrance' => '2026-07-30T09:00:00Z',
            'leaving' => $value,
        ])['stay'])->toBeNull();
    })->with([
        'US slash date' => '07/30/2026 10:00',
        'European dotted date' => '30.07.2026 10:00',
        'English prose date' => 'July 30, 2026 10:00',
        'RFC date' => 'Thu, 30 Jul 2026 10:00:00 GMT',
    ]);

    // Mentions are substituted for bare numbers before the `{ref}` scan, so the
    // guard has to read their scales off the source formula or a legacy
    // mention-authored field would be the one place a mixed pair still lands.
    it('refuses a mixed pair written as mention markup', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date'],
            [
                'id' => 'stay',
                'type' => 'computed',
                'formula' => '<span mention mention-field-id="leaving">L</span> - <span mention mention-field-id="entrance">E</span>',
            ],
        ]);

        $result = makeResolver()->resolveForForm($form, [
            'entrance' => '09:00',
            'leaving' => '2026-07-30T17:30:00+03:00',
        ]);

        expect($result['stay'])->toBeNull();
    });

    it('accepts a same-scale pair written as mention markup', function () {
        $form = makeResolverForm([
            ['id' => 'entrance', 'type' => 'date', 'time_only' => true],
            ['id' => 'leaving', 'type' => 'date', 'time_only' => true],
            [
                'id' => 'stay',
                'type' => 'computed',
                'formula' => '<span mention mention-field-id="leaving">L</span> - <span mention mention-field-id="entrance">E</span>',
            ],
        ]);

        $result = makeResolver()->resolveForForm($form, [
            'entrance' => '09:00',
            'leaving' => '17:30',
        ]);

        expect($result['stay'])->toBe(30600.0);
    });
});

it('strips client-supplied computed values before storing the submission', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'base', 'name' => 'Base', 'type' => 'number', 'hidden' => false, 'required' => true],
            [
                'id' => 'derived',
                'name' => 'Derived',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => '{base} * 3',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'base' => 4,
        'derived' => 99999,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect((float) ($submission->data['derived'] ?? 0))->toBe(12.0);
});

it('does not change hidden-prefill behavior for non-computed forms', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'name', 'name' => 'Name', 'type' => 'text', 'hidden' => false, 'required' => true],
            [
                'id' => 'campaign',
                'name' => 'Campaign',
                'type' => 'text',
                'hidden' => true,
                'required' => false,
                'prefill' => 'spring',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'Test', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission->data['campaign'] ?? null)->toBe('spring');
});

/**
 * The reported scenario end to end: an entrance/exit pair configured as
 * "שעה בלבד" (hours only), which the builder used to hide from the endpoint
 * dropdowns entirely. Covers validation, storage and read-back in one pass,
 * because each layer reads the bare `H:i` differently.
 */
it('stores and renders a shift between two hours-only fields', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'entrance', 'name' => 'כניסה', 'type' => 'date', 'time_only' => true, 'hidden' => false, 'required' => true],
            ['id' => 'leaving', 'name' => 'יציאה', 'type' => 'date', 'time_only' => true, 'hidden' => false, 'required' => true],
            [
                'id' => 'stay',
                'name' => 'משך השהייה',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'mode' => 'time_difference',
                'from_field' => 'entrance',
                'to_field' => 'leaving',
                'formula' => '{leaving} - {entrance}',
                'output_format' => 'hours_minutes',
                'duration_style' => 'long',
                'negative_behavior' => 'overnight',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'entrance' => '22:00',
        'leaving' => '06:00',
        'stay' => 12345,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();

    // The author declared the end is on the next day, so the crossing is
    // resolved once — on the way in. Everything downstream (the table, the
    // export, logic conditions, a price built on it) reads the same 8 hours.
    expect((float) $submission->data['stay'])->toBe(28800.0);

    $property = collect($form->properties)->firstWhere('id', 'stay');
    expect(app(ComputedDisplay::class)->text($property, $submission->data['stay'], 'he'))
        ->toBe('8 שעות');
});

/**
 * Logic reads the stored number, never the rendered sentence. Wrapping only at
 * display time would show "8 שעות" in the table while "longer than 6 hours"
 * compared against −16h and never fired — silently, and for exactly the
 * overnight shifts the option exists for.
 */
it('evaluates logic against the wrapped overnight duration', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            ['id' => 'entrance', 'name' => 'כניסה', 'type' => 'date', 'time_only' => true, 'hidden' => false, 'required' => true],
            ['id' => 'leaving', 'name' => 'יציאה', 'type' => 'date', 'time_only' => true, 'hidden' => false, 'required' => true],
            [
                'id' => 'stay',
                'name' => 'משך השהייה',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'mode' => 'time_difference',
                'from_field' => 'entrance',
                'to_field' => 'leaving',
                'formula' => '{leaving} - {entrance}',
                'negative_behavior' => 'overnight',
            ],
            [
                'id' => 'overtime_note',
                'name' => 'הערת שעות נוספות',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
                'logic' => [
                    'conditions' => [
                        'operatorIdentifier' => 'and',
                        'children' => [[
                            'identifier' => 'stay',
                            'value' => [
                                'operator' => 'greater_than_or_equal_to',
                                'property_meta' => ['id' => 'stay', 'type' => 'computed'],
                                'value' => 21600,
                            ],
                        ]],
                    ],
                    'actions' => ['require-answer'],
                ],
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'entrance' => '22:00',
        'leaving' => '06:00',
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422)->assertJsonValidationErrors(['overtime_note']);

    $this->postJson(route('forms.answer', $form->slug), [
        'entrance' => '09:00',
        'leaving' => '12:00',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();
});

/**
 * `overnight` is only offered while both endpoints are hours-only, but the
 * pair can change from a panel the computed field never sees: unchecking
 * "hours only" on a field that is already an endpoint does it. Left stale, a
 * reversed dated pair would render as "23 hours" rather than as an error, in
 * the submissions table, the export, the email and the PDF alike.
 */
describe('overnight behavior sanitization on save', function () {
    $properties = fn (bool $entranceHoursOnly, bool $leavingHoursOnly) => [
        ['id' => 'entrance', 'name' => 'כניסה', 'type' => 'date', 'time_only' => $entranceHoursOnly, 'hidden' => false, 'required' => true],
        ['id' => 'leaving', 'name' => 'יציאה', 'type' => 'date', 'time_only' => $leavingHoursOnly, 'hidden' => false, 'required' => true],
        [
            'id' => 'stay',
            'name' => 'משך השהייה',
            'type' => 'computed',
            'hidden' => false,
            'required' => false,
            'mode' => 'time_difference',
            'from_field' => 'entrance',
            'to_field' => 'leaving',
            'formula' => '{leaving} - {entrance}',
            'negative_behavior' => 'overnight',
        ],
    ];

    $saveAndReadBehavior = function (array $properties) {
        $user = $this->actingAsUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace);

        $this->putJson(route('open.forms.update', $form), array_merge(
            formDefinitionWriteData($form),
            ['properties' => $properties]
        ))->assertSuccessful();

        return collect($form->fresh()->properties)->firstWhere('id', 'stay')['negative_behavior'] ?? null;
    };

    it('keeps overnight while both endpoints are hours-only', function () use ($properties, $saveAndReadBehavior) {
        expect($saveAndReadBehavior->call($this, $properties(true, true)))->toBe('overnight');
    });

    it('drops overnight once an endpoint stops being hours-only', function () use ($properties, $saveAndReadBehavior) {
        expect($saveAndReadBehavior->call($this, $properties(true, false)))->toBe('text');
    });

    it('drops overnight when neither endpoint is hours-only', function () use ($properties, $saveAndReadBehavior) {
        expect($saveAndReadBehavior->call($this, $properties(false, false)))->toBe('text');
    });

    // Without a resolvable pair there is nothing to prove the option applies,
    // so it is dropped rather than trusted.
    it('drops overnight when the endpoints no longer name real fields', function () use ($properties, $saveAndReadBehavior) {
        $orphaned = collect($properties(true, true))->map(function ($property) {
            if ($property['id'] === 'stay') {
                $property['from_field'] = 'deleted-field';
            }

            return $property;
        })->all();

        expect($saveAndReadBehavior->call($this, $orphaned))->toBe('text');
    });

    it('leaves the other negative behaviors alone', function () use ($properties, $saveAndReadBehavior) {
        $shown = collect($properties(false, false))->map(function ($property) {
            if ($property['id'] === 'stay') {
                $property['negative_behavior'] = 'show';
            }

            return $property;
        })->all();

        expect($saveAndReadBehavior->call($this, $shown))->toBe('show');
    });

    // Switching back to "Number" hides the select without clearing it, and the
    // endpoints stay hours-only — so the pair alone cannot justify keeping it.
    it('drops overnight once the field is no longer in time mode', function () use ($properties, $saveAndReadBehavior) {
        $numberMode = collect($properties(true, true))->map(function ($property) {
            if ($property['id'] === 'stay') {
                $property['mode'] = 'number';
                $property['formula'] = '{entrance}';
            }

            return $property;
        })->all();

        expect($saveAndReadBehavior->call($this, $numberMode))->toBe('text');
    });
});
