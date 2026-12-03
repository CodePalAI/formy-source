<?php

use App\Service\Forms\FormSubmissionProcessor;

it('processes synchronously with editable submissions', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'editable_submissions' => true
    ]);

    $processor = new FormSubmissionProcessor();
    expect($processor->shouldProcessSynchronously($form))->toBeTrue();
});

it('processes synchronously with UUID field in redirect URL', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => 'https://example.com/{field_1}',
        'properties' => [
            [
                'id' => 'field_1',
                'type' => 'text',
                'generates_uuid' => true,
                'name' => 'UUID Field'
            ]
        ]
    ]);

    $processor = new FormSubmissionProcessor();
    expect($processor->shouldProcessSynchronously($form))->toBeTrue();
});

it('processes synchronously with auto increment field in redirect URL', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => 'https://example.com/{field_1}',
        'properties' => [
            [
                'id' => 'field_1',
                'type' => 'text',
                'generates_auto_increment_id' => true,
                'name' => 'Auto Increment Field'
            ]
        ]
    ]);

    $processor = new FormSubmissionProcessor();
    expect($processor->shouldProcessSynchronously($form))->toBeTrue();
});

it('processes asynchronously with no generated fields in redirect URL', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => 'https://example.com/{field_1}',
        'properties' => [
            [
                'id' => 'field_1',
                'type' => 'text',
                'name' => 'Regular Field'
            ]
        ]
    ]);

    $processor = new FormSubmissionProcessor();
    expect($processor->shouldProcessSynchronously($form))->toBeFalse();
});

it('processes asynchronously when generated field is not used in redirect URL', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => 'https://example.com/{field_2}',
        'properties' => [
            [
                'id' => 'field_1',
                'type' => 'text',
                'generates_uuid' => true,
                'name' => 'UUID Field'
            ],
            [
                'id' => 'field_2',
                'type' => 'text',
                'name' => 'Regular Field'
            ]
        ]
    ]);

    $processor = new FormSubmissionProcessor();
    expect($processor->shouldProcessSynchronously($form))->toBeFalse();
});

it('processes asynchronously with no redirect URL', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => null,
        'properties' => [
            [
                'id' => 'field_1',
                'type' => 'text',
                'generates_uuid' => true,
                'name' => 'UUID Field'
            ]
        ]
    ]);

    $processor = new FormSubmissionProcessor();
    expect($processor->shouldProcessSynchronously($form))->toBeFalse();
});

it('processes synchronously when the thank-you page offers the response as a PDF', function () {
    config(['pdf.enabled' => true]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'pdf_settings' => ['enabled' => true, 'show_on_thank_you' => true],
    ]);

    expect((new FormSubmissionProcessor())->shouldProcessSynchronously($form))->toBeTrue();
});

it('processes asynchronously when the thank-you page offers no PDF', function (bool $serverPdf, array $pdfSettings) {
    config(['pdf.enabled' => $serverPdf]);
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, ['pdf_settings' => $pdfSettings]);

    expect((new FormSubmissionProcessor())->shouldProcessSynchronously($form))->toBeFalse();
})->with([
    'PDF rendering off on the server' => [false, ['enabled' => true, 'show_on_thank_you' => true]],
    'PDF off for the form' => [true, ['enabled' => false, 'show_on_thank_you' => true]],
    'no button on the thank-you page' => [true, ['enabled' => true, 'show_on_thank_you' => false]],
]);

it('formats redirect data correctly for pro users', function () {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => 'https://example.com/<span mention mention-field-id="field_1"></span>'
    ]);

    $processor = new FormSubmissionProcessor();
    $redirectData = $processor->getRedirectData($form, [
        'field_1' => 'test-value'
    ]);

    expect($redirectData)->toBe([
        'redirect' => true,
        'redirect_url' => 'https://example.com/test-value'
    ]);
});

it('returns no redirect for non-pro users', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace, [
        'redirect_url' => 'https://example.com/<span mention mention-field-id="field_1"></span>'
    ]);

    $processor = new FormSubmissionProcessor();
    $redirectData = $processor->getRedirectData($form, [
        'field_1' => 'test-value'
    ]);

    expect($redirectData)->toBe([
        'redirect' => false
    ]);
});


describe('Clear Empty Fields On Update', function () {
    it('sends empty values when editing submission via unique URL', function () {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'editable_submissions' => true,
            'clear_empty_fields_on_update' => false, // Default safe mode
        ]);

        // Submit initial form with data
        $initialData = $this->generateFormSubmissionData($form);
        $response = $this->postJson(route('forms.answer', $form), $initialData + ['expected_form_revision' => $form->definition_revision])
            ->assertSuccessful();

        $submissionId = $response->json('submission_id');

        // Edit submission with empty field (should still send empty to clear it)
        $editData = $this->generateFormSubmissionData($form);
        // Clear one field to test empty value handling
        $firstFieldKey = array_key_first($editData);
        $editData[$firstFieldKey] = null;
        $editData['submission_id'] = $submissionId;
        $editData['expected_submission_revision'] = $response->json('submission_revision');

        $this->postJson(route('forms.answer', $form), $editData + ['expected_form_revision' => $form->definition_revision])
            ->assertSuccessful()
            ->assertJson([
                'type' => 'success',
                'message' => 'Form submission saved.',
            ]);
    });

    it('applies the reviewed empty-field policy to exactly one server-matched row', function (bool $clearEmpty, ?string $expectedNote) {
        $user = $this->actingAsBusinessUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'properties' => [
                ['id' => 'email', 'type' => 'email', 'name' => 'Email'],
                ['id' => 'note', 'type' => 'text', 'name' => 'Note'],
            ],
            'database_fields_update' => ['email'],
            'clear_empty_fields_on_update' => $clearEmpty,
        ]);

        $this->postJson(route('forms.answer', $form), [
            'email' => 'match@example.test', 'note' => 'Keep this',
            'expected_form_revision' => $form->definition_revision,
        ])
            ->assertSuccessful();
        $this->postJson(route('forms.answer', $form), [
            'email' => 'match@example.test', 'note' => null,
            'expected_form_revision' => $form->definition_revision,
        ])
            ->assertSuccessful()
            ->assertJsonPath('submission_target', 'matched')
            ->assertJsonMissingPath('submission_id')
            ->assertJsonMissingPath('submission_revision')
            ->assertJsonMissingPath('etag');
        expect($form->submissions()->count())->toBe(1)
            ->and($form->submissions()->sole()->data['note'])->toBe($expectedNote);
    })->with([[false, 'Keep this'], [true, null]]);
});

describe('redirect url scheme allowlist', function () {
    it('rejects dangerous schemes that FILTER_VALIDATE_URL accepts', function (string $url) {
        expect(FormSubmissionProcessor::isSafeRedirectUrl($url))->toBeFalse();
    })->with([
        'javascript with encoded newline' => 'javascript://%0aalert(1)',
        'javascript mixed case' => 'JaVaScRiPt://%0aalert(1)',
        'data html' => 'data://text/html;base64,PHN2Zz5vbmxvYWQ9YWxlcnQoMSk8L3N2Zz4=',
        'vbscript' => 'vbscript:msgbox(1)',
        'raw newline in scheme' => "java\nscript:alert(1)",
        'relative path' => '/relative/path',
        'not a url' => 'not a url',
    ]);

    it('still allows ordinary http(s) redirect targets', function (string $url) {
        expect(FormSubmissionProcessor::isSafeRedirectUrl($url))->toBeTrue();
    })->with([
        'https' => 'https://example.com/thank-you',
        'http' => 'http://example.com/thank-you',
        'query and fragment' => 'https://example.com/p?q=hello%20world#done',
    ]);

    it('drops a javascript redirect target from the submission response', function () {
        $user = $this->actingAsProUser();
        $workspace = $this->createUserWorkspace($user);
        $form = $this->createForm($user, $workspace, [
            'redirect_url' => 'javascript://%0aalert(document.cookie)',
        ]);

        $redirectData = (new FormSubmissionProcessor())->getRedirectData($form, []);

        expect($redirectData['redirect'])->toBeFalse()
            ->and($redirectData)->not->toHaveKey('redirect_url');
    });
});
