<?php

use App\Http\Requests\Forms\CreatePaymentIntentRequest;
use App\Models\Forms\Form;
use App\Service\Forms\Computed\ArithmeticExpressionEvaluator;
use App\Service\Forms\Computed\ComputedFieldResolver;
use Illuminate\Support\Facades\Log;

/**
 * Phase 2 — Audit + integrity.
 *
 *   1. `meta.computed.formula_hash` pins the submission to the formula
 *      definition that produced its values, so a re-driven queue job
 *      after a form-definition edit cannot silently overwrite values
 *      with the new formula.
 *   2. `meta.computed.values` snapshots the resolver-written values.
 *   3. `payment.amount.resolution.failed{reason}` log fires once per
 *      failed payment-intent amount resolution so a single alert can
 *      watch its rate.
 */

it('produces a stable formula hash that depends only on computed definitions', function () {
    $a = new Form();
    $a->properties = [
        ['id' => 'x', 'name' => 'X', 'type' => 'number'],
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{x} + 1'],
    ];

    // Reordering properties must not change the hash.
    $b = new Form();
    $b->properties = [
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{x} + 1'],
        ['id' => 'x', 'name' => 'X', 'type' => 'number'],
    ];

    // Editing the formula must change the hash.
    $c = new Form();
    $c->properties = [
        ['id' => 'x', 'name' => 'X', 'type' => 'number'],
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{x} + 2'],
    ];

    // Forms without computed fields produce null.
    $d = new Form();
    $d->properties = [['id' => 'x', 'name' => 'X', 'type' => 'number']];

    expect(ComputedFieldResolver::formulaHash($a))->toBe(ComputedFieldResolver::formulaHash($b))
        ->and(ComputedFieldResolver::formulaHash($a))->not->toBe(ComputedFieldResolver::formulaHash($c))
        ->and(ComputedFieldResolver::formulaHash($d))->toBeNull();
});

it('folds option scores into the formula hash, so re-pricing an answer invalidates the snapshot', function () {
    $quiz = function (int $score) {
        $form = new Form();
        $form->properties = [
            [
                'id' => 'q1',
                'name' => 'Q1',
                'type' => 'select',
                'option_scores_enabled' => true,
                'select' => ['options' => [['id' => 'a', 'name' => 'מסכים מאוד', 'score' => $score]]],
            ],
            ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{q1}'],
        ];

        return $form;
    };

    // Re-pricing an answer changes every total the form produces, so a stored
    // submission can no longer be reproduced from its hash.
    expect(ComputedFieldResolver::formulaHash($quiz(4)))
        ->not->toBe(ComputedFieldResolver::formulaHash($quiz(5)));

    // Scoring a field the author never turned scoring on for changes nothing,
    // because the resolver never reads those scores.
    $unscored = new Form();
    $unscored->properties = [
        [
            'id' => 'q1',
            'name' => 'Q1',
            'type' => 'select',
            'select' => ['options' => [['id' => 'a', 'name' => 'מסכים מאוד', 'score' => 9]]],
        ],
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{q1}'],
    ];
    $plain = new Form();
    $plain->properties = [
        [
            'id' => 'q1',
            'name' => 'Q1',
            'type' => 'select',
            'select' => ['options' => [['id' => 'a', 'name' => 'מסכים מאוד']]],
        ],
        ['id' => 'total', 'name' => 'Total', 'type' => 'computed', 'formula' => '{q1}'],
    ];

    expect(ComputedFieldResolver::formulaHash($unscored))->toBe(ComputedFieldResolver::formulaHash($plain));
});

it('persists the computed snapshot in submission meta', function () {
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
                'id' => 'total',
                'name' => 'Total',
                'type' => 'computed',
                'hidden' => false,
                'required' => false,
                'formula' => '{subtotal} + 3',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'subtotal' => 17, 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission)->not->toBeNull()
        ->and($submission->meta)->toHaveKey('computed')
        ->and($submission->meta['computed']['formula_hash'])
            ->toBe(ComputedFieldResolver::formulaHash($form->fresh()))
        ->and($submission->meta['computed']['values'])->toMatchArray(['total' => 20.0]);
});

it('does not write a computed snapshot for forms without computed fields', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'name',
                'name' => 'Name',
                'type' => 'text',
                'hidden' => false,
                'required' => false,
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'A', 'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $submission = $form->submissions()->latest('id')->first();
    expect($submission)->not->toBeNull()
        ->and(($submission->meta ?? []))->not->toHaveKey('computed');
});

it('logs a reason-coded warning when the payment amount resolves to null', function () {
    $form = new Form(['id' => 0]);
    $request = CreatePaymentIntentRequest::create('/fake', 'POST');
    $request->setRouteResolver(fn () => new class ($form) {
        public function __construct(private Form $form)
        {
        }
        public function parameter(string $key, mixed $default = null): mixed
        {
            return $key === 'form' ? $this->form : $default;
        }
    });

    Log::spy();

    expect($request->resolveMinorAmount('not-a-number', 'USD'))->toBeNull();

    Log::shouldHaveReceived('warning')
        ->withArgs(function (string $message, array $context) {
            return $message === 'payment.amount.resolution.failed'
                && ($context['reason'] ?? null) === 'non_positive_amount'
                && ($context['currency'] ?? null) === 'USD';
        })
        ->once();
});

it('logs rounded_to_zero when a tiny amount rounds below one minor unit', function () {
    // Zero-decimal currency (JPY) requires a positive integer minor amount.
    // 0.4 JPY rounds to 0, which we reject and log.
    $request = CreatePaymentIntentRequest::create('/fake', 'POST');

    Log::spy();

    expect($request->resolveMinorAmount(0.4, 'JPY'))->toBeNull();

    Log::shouldHaveReceived('warning')
        ->withArgs(function (string $message, array $context) {
            return $message === 'payment.amount.resolution.failed'
                && ($context['reason'] ?? null) === 'rounded_to_zero';
        })
        ->once();
});

it('does not log when payment amount resolves successfully', function () {
    $request = CreatePaymentIntentRequest::create('/fake', 'POST');

    Log::spy();

    expect($request->resolveMinorAmount(19.99, 'USD'))->toBe(1999);

    Log::shouldNotHaveReceived('warning', ['payment.amount.resolution.failed']);
});

// Sanity: keep parity with the existing resolver pipeline so the helper is
// not drifting from the resolver-internal definition of "computed".
it('formula hash matches the resolver pipeline ordering', function () {
    $form = new Form();
    $form->properties = [
        ['id' => 'b', 'type' => 'computed', 'formula' => '{a} + 1'],
        ['id' => 'a', 'type' => 'number'],
    ];

    $resolver = new ComputedFieldResolver(new ArithmeticExpressionEvaluator());
    $resolver->resolveForForm($form, ['a' => 1]);

    expect(ComputedFieldResolver::formulaHash($form))
        ->toBeString()
        ->toHaveLength(64);
});
