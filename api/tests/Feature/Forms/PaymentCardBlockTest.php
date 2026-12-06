<?php

use App\Models\Forms\Form;

/**
 * End-to-end coverage for the clause 1.6 control: a payment card number must
 * not be able to reach storage through a form answer.
 *
 * The unit test in tests/Unit/Rules covers detection. This covers *wiring* —
 * specifically that the rule is reachable on both submission paths. The partial
 * path is the one that matters: it skips validation by design, and it persists
 * `$request->all()` just like a finished submission does.
 */
it('rejects a card number in a text answer', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $textField = collect($form->properties)->firstWhere('type', 'text');
    $formData = $this->generateFormSubmissionData($form, [
        $textField['id'] => '4242 4242 4242 4242',
    ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors([$textField['id']]);

    expect($form->submissions()->count())->toBe(0);
});

it('still accepts an ordinary text answer', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $textField = collect($form->properties)->firstWhere('type', 'text');
    $formData = $this->generateFormSubmissionData($form, [
        $textField['id'] => 'תעודת זהות 123456789, טלפון 050-1234567',
    ]);

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();

    expect($form->submissions()->count())->toBe(1);
});

it('rejects a card number in a partial submission', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $textField = collect($form->properties)->firstWhere('type', 'text');
    $formData = $this->generateFormSubmissionData($form, [
        $textField['id'] => '4242424242424242',
    ]);
    $formData['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertStatus(422)
        ->assertJsonValidationErrors([$textField['id']]);

    expect($form->submissions()->count())->toBe(0);
});

it('still accepts a partial submission without a card number', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
    ]);

    $textField = collect($form->properties)->firstWhere('type', 'text');

    // Only one field, and required fields left empty on purpose: a partial
    // submission must stay unvalidated apart from the card-number check.
    $formData = [
        $textField['id'] => 'John Partial',
        'is_partial' => true,
    ];

    $this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision])
        ->assertSuccessful();

    expect($form->submissions()->count())->toBe(1);
});

/**
 * A generated field holds a value this server produced, not one a respondent
 * typed. Scanning it can only ever produce a false positive, and a UUID is
 * exactly the shape that produces one: hex written in hyphen-separated groups,
 * which `contains()` reads as a single digit run, so roughly one in ten
 * thousand of them opens with a 4 and reduces to sixteen digits that satisfy
 * Luhn.
 *
 * The UUID below is a real one of those, found by search rather than by luck.
 * Before the exclusion it made the whole submission fail with a message about
 * credit cards, over a hidden field the respondent cannot see and did not fill
 * in. `FormUpdateTest` generates a fresh UUID on every run and had been drawing
 * a safe one until CI drew this class of value and failed.
 */
it('does not scan a generated uuid field for card numbers', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'uuid_field',
                'type' => 'text',
                'name' => 'Reference',
                'generates_uuid' => true,
                'hidden' => true,
            ],
            [
                'id' => 'name',
                'type' => 'text',
                'name' => 'Name',
            ],
        ],
    ]);

    // A valid v4 UUID whose first sixteen digits are a Luhn-valid Visa PAN.
    $uuid = '46804833-0210-4838-a123-456789abcdef';
    expect(App\Rules\NoPaymentCardNumberRule::contains($uuid))->toBeTrue();
    expect(Illuminate\Support\Str::isUuid($uuid))->toBeTrue();

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'ישראל ישראלי',
        'uuid_field' => $uuid,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->count())->toBe(1);
});

it('does not scan a generated auto-increment field for card numbers', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'seq_field',
                'type' => 'text',
                'name' => 'Sequence',
                'generates_auto_increment_id' => true,
                'hidden' => true,
            ],
            [
                'id' => 'name',
                'type' => 'text',
                'name' => 'Name',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'ישראל ישראלי',
        'seq_field' => '4242424242424242',
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect($form->submissions()->count())->toBe(1);
});

/**
 * The exclusion is keyed on the two generator settings, not on `hidden`. An
 * owner can hide an ordinary text field and prefill it from the URL, and that
 * value still reaches storage, email, the PDF and the backups.
 */
it('still scans an ordinary hidden text field', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'properties' => [
            [
                'id' => 'hidden_field',
                'type' => 'text',
                'name' => 'Hidden',
                'hidden' => true,
            ],
            [
                'id' => 'name',
                'type' => 'text',
                'name' => 'Name',
            ],
        ],
    ]);

    $this->postJson(route('forms.answer', $form->slug), [
        'name' => 'ישראל ישראלי',
        'hidden_field' => '4242424242424242',
        'expected_form_revision' => $form->definition_revision,
    ])->assertStatus(422)->assertJsonValidationErrors(['hidden_field']);

    expect($form->submissions()->count())->toBe(0);
});

/*
 * What the refusal tells the respondent. It may point at the form's payment
 * field only when the form has one that can take the payment; otherwise there
 * is nothing to point at, and it sends them to the business's own secure way
 * of paying.
 */
function refusedCardMessage(\Illuminate\Testing\TestResponse $response, string $field): string
{
    $response->assertStatus(422)->assertJsonValidationErrors([$field]);

    return $response->json("errors.{$field}.0");
}

it('points at no payment field when the form has none', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $textField = collect($form->properties)->firstWhere('type', 'text');
    $formData = $this->generateFormSubmissionData($form, [$textField['id'] => '4242 4242 4242 4242']);

    $message = refusedCardMessage($this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->definition_revision]), $textField['id']);

    expect($message)->toBe(trans('validation.no_payment_card_number'))
        ->and($message)->not->toBe(trans('validation.no_payment_card_number_payment_field'));
});

it('points at no payment field for the dormant Stripe block, which takes no payment', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);
    $form->forceFill(['properties' => [...$form->properties, ['id' => 'stripe_block', 'name' => 'תשלום', 'type' => 'payment']]])->save();
    $textField = collect($form->properties)->firstWhere('type', 'text');
    $formData = $this->generateFormSubmissionData($form, [$textField['id'] => '4242 4242 4242 4242']);
    unset($formData['stripe_block']);

    $message = refusedCardMessage($this->postJson(route('forms.answer', $form->slug), $formData + ['expected_form_revision' => $form->refresh()->definition_revision]), $textField['id']);

    expect($message)->toBe(trans('validation.no_payment_card_number'));
});

it('points at the payment field when the form can take the payment', function () {
    \Tests\Helpers\PaymentScenario::enable();
    \Illuminate\Support\Facades\Http::preventStrayRequests();
    $scenario = \Tests\Helpers\PaymentScenario::create($this);
    $form = $scenario->form->refresh();
    expect(\App\Service\Payments\FormPaymentState::for($form)?->isReady())->toBeTrue();

    $message = refusedCardMessage($this->postJson(route('forms.answer', $form->slug), [
        'name' => '4242 4242 4242 4242',
        'expected_form_revision' => $form->definition_revision,
    ]), 'name');

    expect($message)->toBe(trans('validation.no_payment_card_number_payment_field'));
});

it('says it in Hebrew, and names the payment field only in the line for a form that has one', function () {
    expect(trans('validation.no_payment_card_number', [], 'he'))
        ->toBe('אין להזין בטופס מספר כרטיס אשראי. לתשלום, פנו לעסק בדרך המאובטחת שהוא מציע.')
        ->and(trans('validation.no_payment_card_number_payment_field', [], 'he'))->toContain('שדה התשלום המאובטח של הטופס')
        ->and(trans('validation.no_payment_card_number', [], 'en'))->not->toContain('payment field');
});

it('gives repeater cells the same choice of line', function () {
    $refusal = function (array $rules): ?string {
        $message = null;
        foreach ($rules as $rule) {
            if ($rule instanceof \App\Rules\NoPaymentCardNumberRule) {
                $rule->validate('cell', '4242 4242 4242 4242', function (string $failure) use (&$message) {
                    $message = $failure;
                });
            }
        }

        return $message;
    };
    $text = ['id' => 'cell', 'type' => 'text'];

    expect($refusal(\App\Service\Forms\RepeaterCell::rules($text)))->toBe(trans('validation.no_payment_card_number'))
        ->and($refusal(\App\Service\Forms\RepeaterCell::rules($text, false, true)))->toBe(trans('validation.no_payment_card_number_payment_field'))
        ->and($refusal(\App\Service\Forms\RepeaterCell::rules(['id' => 'cell', 'type' => 'number'], false, true)))->toBe(trans('validation.no_payment_card_number_payment_field'));
});
