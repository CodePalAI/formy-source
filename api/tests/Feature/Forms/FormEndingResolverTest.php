<?php

use App\Models\Forms\Form;
use App\Service\Forms\FormEndingResolver;

/**
 * Conditional endings decide which thank-you a particular answer earns. The
 * cases that matter are the ones where a rule must *not* win: a half-written
 * one, an empty one, one whose conditions do not hold. Every one of those has
 * to fall through to the form's own ending rather than showing the respondent
 * a blank page.
 */
function endingCondition(string $fieldId, string $value): array
{
    return [
        'operatorIdentifier' => 'and',
        'children' => [
            [
                'identifier' => $fieldId,
                'value' => [
                    'operator' => 'equals',
                    'property_meta' => ['id' => $fieldId, 'type' => 'text'],
                    'value' => $value,
                ],
            ],
        ],
    ];
}

function endingForm(array $rules): Form
{
    $form = new Form();
    $form->ending_rules = $rules;
    $form->properties = [
        ['id' => 'budget', 'name' => 'Budget', 'type' => 'text'],
    ];

    return $form;
}

it('returns nothing when the form has no ending rules', function () {
    expect(FormEndingResolver::resolve(endingForm([]), ['budget' => 'high']))->toBeNull();
});

it('returns the first rule whose conditions hold', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'low'),
            'submitted_text' => '<p>Thanks, we will be in touch.</p>',
        ],
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Book a call.</p>',
        ],
    ]);

    $ending = FormEndingResolver::resolve($form, ['budget' => 'high']);

    expect($ending['action'])->toBe('message')
        ->and($ending['submitted_text'])->toBe('<p>Book a call.</p>')
        ->and($ending['redirect_url'])->toBeNull();
});

it('stops at the first match even when a later rule also holds', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>First.</p>',
        ],
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Second.</p>',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'high'])['submitted_text'])
        ->toBe('<p>First.</p>');
});

it('falls through when no rule matches', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Book a call.</p>',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'low']))->toBeNull();
});

it('never treats a rule without conditions as matching everyone', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => null,
            'submitted_text' => '<p>Everyone.</p>',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'low']))->toBeNull();
});

it('skips a rule whose conditions are half written', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [
                    [
                        'identifier' => 'budget',
                        // No `value` key at all: the editor writes this the
                        // moment a field is picked, before anything is typed.
                        'value' => ['property_meta' => ['id' => 'budget', 'type' => 'text']],
                    ],
                ],
            ],
            'submitted_text' => '<p>Half written.</p>',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'low']))->toBeNull();
});

it('skips an ending with nothing in it rather than showing a blank page', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '   ',
        ],
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Real ending.</p>',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'high'])['submitted_text'])
        ->toBe('<p>Real ending.</p>');
});

it('skips a redirect rule with no destination', function () {
    $form = endingForm([
        [
            'action' => 'redirect',
            'conditions' => endingCondition('budget', 'high'),
            'redirect_url' => '',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'high']))->toBeNull();
});

it('ignores a rule with an action it does not recognise', function () {
    $form = endingForm([
        [
            'action' => 'teleport',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Nope.</p>',
        ],
    ]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'high']))->toBeNull();
});

it('returns a redirect rule with its destination', function () {
    $form = endingForm([
        [
            'action' => 'redirect',
            'conditions' => endingCondition('budget', 'high'),
            'redirect_url' => 'https://example.com/book',
        ],
    ]);

    $ending = FormEndingResolver::resolve($form, ['budget' => 'high']);

    expect($ending['action'])->toBe('redirect')
        ->and($ending['redirect_url'])->toBe('https://example.com/book')
        ->and($ending['submitted_text'])->toBeNull();
});

it('survives rules that are not arrays at all', function () {
    $form = endingForm(['nonsense', 42, null]);

    expect(FormEndingResolver::resolve($form, ['budget' => 'high']))->toBeNull();
});

/**
 * The seam where a resolved ending actually reaches the respondent. The
 * resolver being right is worth nothing if the submit response drops it.
 */
it('hands a conditional message back to the client as the thank-you copy', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Book a call.</p>',
        ],
    ]);

    $data = app(\App\Service\Forms\FormSubmissionProcessor::class)
        ->getRedirectData($form, ['budget' => 'high']);

    expect($data['redirect'])->toBeFalse()
        ->and($data['submitted_text'])->toBe('<p>Book a call.</p>');
});

it('leaves the response untouched when no ending rule matches', function () {
    $form = endingForm([
        [
            'action' => 'message',
            'conditions' => endingCondition('budget', 'high'),
            'submitted_text' => '<p>Book a call.</p>',
        ],
    ]);

    $data = app(\App\Service\Forms\FormSubmissionProcessor::class)
        ->getRedirectData($form, ['budget' => 'low']);

    expect($data['redirect'])->toBeFalse()
        ->and($data)->not->toHaveKey('submitted_text');
});
