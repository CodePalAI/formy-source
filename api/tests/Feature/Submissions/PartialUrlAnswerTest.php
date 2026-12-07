<?php

use App\Models\Forms\FormSubmission;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;

/*
 * A draft (a partial, or a save for later) meets only the partial rules, and
 * its owner reads it in the submissions table, where a url answer is a link.
 * A url answer the url rule of a finished response would refuse is not stored
 * with the draft; the rest of the draft still saves.
 */

function urlAnswerDraftForm($test, array $formData = []): array
{
    $user = $test->actingAsBusinessUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, array_merge([
        'enable_partial_submissions' => true,
    ], $formData));
    $urlId = collect($form->properties)->firstWhere('type', 'url')['id'];
    $nameId = collect($form->properties)->firstWhere('name', 'Name')['id'];

    return [$form, $urlId, $nameId];
}

dataset('url answers a finished response refuses', [
    'javascript' => ['javascript:alert(1)'],
    'mixed case' => ['JaVaScRiPt:alert(1)'],
    'leading space' => [' javascript:alert(1)'],
    'leading tab' => ["\tjavascript:alert(1)"],
    'leading control' => ["\x01javascript:alert(1)"],
    'tab inside the scheme' => ["java\tscript:alert(1)"],
    'newline inside the scheme' => ["java\nscript:alert(1)"],
    'data' => ['data:text/html,<p>fake</p>'],
    'vbscript' => ['vbscript:msgbox(1)'],
    'file' => ['file:///etc/hosts'],
    'user part' => ['https://formy.co.il@evil.com'],
    'protocol-relative' => ['//evil.com'],
    'typed up to the dot' => ['www.'],
    'plain words' => ['my site'],
    'not text' => [['javascript:alert(1)']],
]);

dataset('url answers a finished response accepts', [
    'a web address' => ['https://example.com/page?q=1'],
    'a www address' => ['www.example.com'],
    'a bare domain' => ['example.com'],
    'a port without a scheme' => ['example.com:8080/a'],
]);

it('does not store a draft url answer a finished response would refuse', function (mixed $value) {
    [$form, $urlId, $nameId] = urlAnswerDraftForm($this);

    $payload = $this->generateFormSubmissionData($form, [$nameId => 'Fake Name', $urlId => $value]);
    $payload['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $payload)->assertSuccessful();

    $draft = FormSubmission::sole();
    expect($draft->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($draft->data[$nameId])->toBe('Fake Name')
        ->and($draft->data[$urlId] ?? null)->toBeNull();
})->with('url answers a finished response refuses');

it('keeps a draft url answer a finished response accepts', function (string $value) {
    [$form, $urlId] = urlAnswerDraftForm($this);

    $payload = $this->generateFormSubmissionData($form, [$urlId => $value]);
    $payload['is_partial'] = true;

    $this->postJson(route('forms.answer', $form->slug), $payload)->assertSuccessful();

    expect(FormSubmission::sole()->data[$urlId])->toBe($value);
})->with('url answers a finished response accepts');

it('drops a javascript: url answer when a draft is updated', function () {
    [$form, $urlId] = urlAnswerDraftForm($this);

    $first = $this->generateFormSubmissionData($form, [$urlId => 'https://example.com']);
    $first['is_partial'] = true;
    $response = $this->postJson(route('forms.answer', $form->slug), $first)->assertSuccessful();

    $second = $this->generateFormSubmissionData($form, [$urlId => 'javascript:alert(1)']);
    $second['is_partial'] = true;
    $second['submission_hash'] = $response->json('submission_hash');
    $second['expected_submission_revision'] = $response->json('submission_revision');
    $this->postJson(route('forms.answer', $form->slug), $second)->assertSuccessful();

    expect(FormSubmission::sole()->data[$urlId] ?? null)->toBeNull();
});

it('saves a draft for later without its javascript: url answer', function () {
    Mail::fake();
    RateLimiter::clear('save-for-later');
    [$form, $urlId, $nameId] = urlAnswerDraftForm($this, [
        'enable_partial_submissions' => false,
        'save_for_later' => true,
        'visibility' => 'public',
    ]);
    $this->actingAsGuest();
    expect($form->fresh()->offersSaveForLater())->toBeTrue();

    $this->postJson(route('forms.answer', $form->slug), [
        $nameId => 'Fake Name',
        $urlId => 'javascript:alert(1)',
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
        'save_for_later' => ['email' => 'dana@example.com', 'page' => 0, 'history' => [0]],
    ])->assertOk();

    $draft = FormSubmission::sole();
    expect($draft->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($draft->data[$nameId])->toBe('Fake Name')
        ->and($draft->data[$urlId] ?? null)->toBeNull();
});

it('still refuses that url answer in a finished response', function (mixed $value) {
    [$form, $urlId] = urlAnswerDraftForm($this);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, [
        $urlId => $value,
    ]))->assertUnprocessable()->assertJsonValidationErrors($urlId);

    expect(FormSubmission::count())->toBe(0);
})->with([
    'javascript' => ['javascript:alert(1)'],
    'typed up to the dot' => ['www.'],
]);

it('still stores that url answer in a finished response', function (string $value) {
    [$form, $urlId] = urlAnswerDraftForm($this);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form, [
        $urlId => $value,
    ]))->assertSuccessful();

    expect(FormSubmission::sole()->data[$urlId])->toBe($value);
})->with('url answers a finished response accepts');

function forcedUrlAnswerForm($test): \App\Models\Forms\Form
{
    $user = $test->actingAsBusinessUser();
    $workspace = $test->createUserWorkspace($user);
    $whenCopying = [
        'operatorIdentifier' => 'and',
        'children' => [[
            'identifier' => 'copy_now',
            'value' => [
                'operator' => 'equals',
                'property_meta' => ['id' => 'copy_now', 'type' => 'select'],
                'value' => 'yes',
            ],
        ]],
    ];

    return $test->createForm($user, $workspace, [
        'enable_partial_submissions' => true,
        'properties' => [
            ['id' => 'typed_text', 'name' => 'Text', 'type' => 'text'],
            [
                'id' => 'copy_now',
                'name' => 'Copy',
                'type' => 'select',
                'select' => ['options' => [['id' => 'yes', 'name' => 'yes'], ['id' => 'no', 'name' => 'no']]],
            ],
            [
                'id' => 'copied_url',
                'name' => 'Copied url',
                'type' => 'url',
                'logic' => [
                    'conditions' => $whenCopying,
                    'actions' => ['set-value'],
                    'setValue' => ['source' => 'field', 'fieldId' => 'typed_text'],
                ],
            ],
            [
                'id' => 'fixed_url',
                'name' => 'Fixed url',
                'type' => 'url',
                'logic' => [
                    'conditions' => $whenCopying,
                    'actions' => ['set-value'],
                    'setValue' => ['source' => 'literal', 'value' => 'javascript:alert(1)'],
                ],
            ],
        ],
    ]);
}

it('does not store a url a rule copies into a draft when a finished response would refuse it', function () {
    $form = forcedUrlAnswerForm($this);

    $this->postJson(route('forms.answer', $form->slug), [
        'typed_text' => 'javascript:alert(1)',
        'copy_now' => 'yes',
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    $draft = FormSubmission::sole();
    expect($draft->status)->toBe(FormSubmission::STATUS_PARTIAL)
        ->and($draft->data['typed_text'])->toBe('javascript:alert(1)')
        ->and($draft->data['copied_url'] ?? null)->toBeNull()
        ->and($draft->data['fixed_url'] ?? null)->toBeNull();
});

it('keeps a url a rule copies into a draft when a finished response accepts it', function () {
    $form = forcedUrlAnswerForm($this);

    $this->postJson(route('forms.answer', $form->slug), [
        'typed_text' => 'https://example.com/page',
        'copy_now' => 'yes',
        'is_partial' => true,
        'expected_form_revision' => $form->definition_revision,
    ])->assertSuccessful();

    expect(FormSubmission::sole()->data['copied_url'])->toBe('https://example.com/page');
});

it('still refuses a finished response whose rule writes a url the url rule refuses', function () {
    $form = forcedUrlAnswerForm($this);

    $this->postJson(route('forms.answer', $form->slug), [
        'typed_text' => 'javascript:alert(1)',
        'copy_now' => 'yes',
        'expected_form_revision' => $form->definition_revision,
    ])->assertUnprocessable()->assertJsonValidationErrors(['copied_url', 'fixed_url']);

    expect(FormSubmission::count())->toBe(0);
});
