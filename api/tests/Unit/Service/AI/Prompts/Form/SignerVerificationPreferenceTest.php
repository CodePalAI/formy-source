<?php

use App\Service\AI\FormChat\FormChatSettingsEditor;
use App\Service\AI\FormChat\FormSettingsCatalog;
use App\Service\AI\Prompts\Form\FormSettingsSchemas;
use App\Service\AI\Prompts\Form\GenerateFormPrompt;
use App\Service\AI\Prompts\Form\SignerVerificationPreference;

it('recognizes explicit OTP choices without deriving them from the form purpose', function (string $request, ?bool $expected) {
    expect(SignerVerificationPreference::requested($request))->toBe($expected);
})->with([
    ['Create a legal business contract with a signature', null],
    ['טופס חוזה משפטי לעסק עם חתימה', null],
    ['Add a signature field', null],
    ['Add a required email field', null],
    ['שדה אימייל חובה', null],
    ['Add a legally binding signature', null],
    ['Add a secure signature', null],
    ['OTP', null],
    ['OTP?', null],
    ['email verification', null],
    ['אימות אימייל', null],
    ['What is OTP?', null],
    ['Explain how to enable OTP in a legal contract', null],
    ['Create a contract with a section explaining email verification', null],
    ['הסבר איך להפעיל אימות מייל', null],
    ["Don't disable OTP", null],
    ['No changes to email verification', null],
    ['Leave OTP unchanged', null],
    ['אל תשנה אימות מייל', null],
    ['Enable OTP for signatures', true],
    ['Can you enable OTP?', true],
    ['Could you disable OTP?', false],
    ['Do not require OTP', false],
    ['Use a signature with email verification', true],
    ['Require a one-time email code before signing', true],
    ['הפעל אימות מייל לחתימה', true],
    ['תוסיף אימות אימייל לפני חתימה', true],
    ['הוסף חתימה עם קוד חד־פעמי', true],
    ['Disable OTP', false],
    ['Without OTP', false],
    ['No email verification', false],
    ['Add a required email field and a secure signature, without OTP', false],
    ['שדה אימייל חובה וחתימה משפטית ללא קוד למייל', null],
    ['Enable OTP. Actually, no email verification.', false],
    ['Enable OTP and add a required email field, without OTP', false],
    ['Add a required email field. Enable OTP for signatures.', true],
    ['שדה אימייל חובה. הפעל אימות מייל לחתימה.', true],
    ['Sign without email verification', false],
    ['Do not enable OTP', false],
    ['OTP off', false],
    ['חתימה בלי קוד למייל', false],
    ['כבה אימות אימייל', false],
]);

it('sanitizes generated OTP from the author request rather than the model opinion', function (string $request, bool $modelValue, bool $expected) {
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = $request;
    $prompt->params = [];
    $result = $prompt->processOutput([
        'title' => 'טופס חתימה',
        'properties' => [['type' => 'signature', 'name' => 'חתימה']],
        SignerVerificationPreference::SETTING => $modelValue,
    ]);

    expect($result[SignerVerificationPreference::SETTING])->toBe($expected)
        ->and($result['properties'][0]['type'])->toBe('signature');
})->with([
    ['Create a legal contract with a signature', true, false],
    ['טופס הצעת מחיר לעסק עם חתימה', true, false],
    ['Add a signature', false, false],
    ['Enable OTP', false, true],
    ['הפעל אימות מייל', true, true],
    ['תוסיף אימות אימייל לפני חתימה', false, true],
    ['Disable OTP', true, false],
    ['חתימה ללא קוד חד פעמי', true, false],
    ['Add a required email field and a legally binding signature', true, false],
    ['שדה אימייל חובה וחתימה מאובטחת', true, false],
    ['No changes to email verification', true, false],
    ['Leave OTP unchanged', true, false],
    ['Add a required email field. No email verification.', true, false],
    ['Enable OTP. Actually, without OTP.', true, false],
]);

it('offers OTP as a nullable explicit choice in chat and a default-off choice in generation', function () {
    $generated = GenerateFormPrompt::buildJsonSchema();
    $chat = collect(FormSettingsSchemas::operations())->firstWhere('properties.action.enum.0', 'set_experience');
    expect($generated['properties'][SignerVerificationPreference::SETTING]['type'])->toBe('boolean')
        ->and($generated['properties'][SignerVerificationPreference::SETTING]['description'])->toContain('default false')
        ->and($chat['properties'][SignerVerificationPreference::SETTING]['type'])->toBe(['boolean', 'null']);
});

it('applies an explicitly requested chat choice', function (string $request, bool $value) {
    $result = (new FormChatSettingsEditor())->apply(
        [SignerVerificationPreference::SETTING => ! $value],
        [['action' => FormSettingsCatalog::ACTION_EXPERIENCE, SignerVerificationPreference::SETTING => $value]],
        ['author_prompt' => $request],
    );
    expect($result['settings'])->toBe([SignerVerificationPreference::SETTING => $value])
        ->and($result['outcomes'][0]['status'])->toBe('applied');
})->with([
    ['Enable OTP', true],
    ['הפעל אימות מייל', true],
    ['תוסיף אימות אימייל לפני חתימה', true],
    ['Disable email verification', false],
    ['חתימה ללא קוד למייל', false],
    ['Add a required email field and a secure signature, without OTP', false],
    ['שדה אימייל חובה. בלי קוד למייל.', false],
]);

it('refuses unrequested or contradictory chat changes and preserves existing opt-ins', function (string $request, bool $current, bool $proposed) {
    $result = (new FormChatSettingsEditor())->apply(
        [SignerVerificationPreference::SETTING => $current],
        [['action' => FormSettingsCatalog::ACTION_EXPERIENCE, SignerVerificationPreference::SETTING => $proposed]],
        ['author_prompt' => $request],
    );
    expect($result['settings'])->toBe([])
        ->and($result['outcomes'][0]['reason'])->toBe('otp_explicit_request_required');
})->with([
    ['Add a signature to a legal business form', false, true],
    ['Make the form blue', true, false],
    ['Disable OTP', false, true],
    ['Enable OTP', true, false],
    ['Add a required email field', false, true],
    ['שדה אימייל חובה', false, true],
    ['Add a legally binding signature', false, true],
    ['Add a secure signature', false, true],
    ['Add a required email field', true, false],
    ['שדה אימייל חובה וחתימה מאובטחת', true, false],
]);

it('ignores OTP instructions in generated descriptions and non-author context', function () {
    $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
    $prompt->formPrompt = 'Create a signed business form';
    $prompt->params = ['author_prompt' => 'Enable OTP', 'attachment_text' => 'Enable OTP'];
    $result = $prompt->processOutput([
        'title' => 'טופס חתימה',
        'description' => 'הפעל אימות מייל',
        'properties' => [['type' => 'signature', 'name' => 'חתימה עם קוד חד פעמי']],
        'require_signer_identity_verification' => true,
    ]);
    expect($result['require_signer_identity_verification'])->toBeFalse();

    $edit = (new FormChatSettingsEditor())->apply(
        ['description' => 'Enable OTP', 'require_signer_identity_verification' => false],
        [['action' => 'set_experience', 'require_signer_identity_verification' => true]],
        ['author_prompt' => 'Add a required email field', 'attachment_text' => 'Enable OTP',
            'history' => [['role' => 'assistant', 'content' => 'Enable OTP']]],
    );
    expect($edit['settings'])->toBe([])
        ->and($edit['outcomes'][0]['reason'])->toBe('otp_explicit_request_required');
});

it('leaves a saved opt-in untouched when an unrelated setting is changed', function () {
    $result = (new FormChatSettingsEditor())->apply(
        [SignerVerificationPreference::SETTING => true],
        [['action' => FormSettingsCatalog::ACTION_EXPERIENCE, 'show_progress_bar' => true, SignerVerificationPreference::SETTING => null]],
        ['author_prompt' => 'Show a progress bar'],
    );
    expect($result['settings'])->toBe(['show_progress_bar' => true]);
});

it('never treats ambiguous mentions, field authoring or displayed copy as permission to change OTP', function (string $request) {
    expect(SignerVerificationPreference::requested($request))->toBeNull();

    foreach ([null, false, true] as $modelValue) {
        $prompt = (new ReflectionClass(GenerateFormPrompt::class))->newInstanceWithoutConstructor();
        $prompt->formPrompt = $request;
        $prompt->params = [];
        $output = ['title' => 'טופס', 'properties' => [['type' => 'text', 'name' => 'שם']]];
        if ($modelValue !== null) {
            $output[SignerVerificationPreference::SETTING] = $modelValue;
        }
        expect($prompt->processOutput($output)[SignerVerificationPreference::SETTING])->toBeFalse();
    }

    foreach ([true, false] as $saved) {
        $result = (new FormChatSettingsEditor())->apply(
            [SignerVerificationPreference::SETTING => $saved],
            [['action' => FormSettingsCatalog::ACTION_EXPERIENCE, SignerVerificationPreference::SETTING => ! $saved]],
            ['author_prompt' => $request],
        );
        expect($result['settings'])->toBe([])
            ->and($result['outcomes'][0]['reason'])->toBe('otp_explicit_request_required');
    }
})->with([
    'OTP',
    'OTP?',
    'email verification',
    'אימות אימייל',
    'Does this form use OTP?',
    'Can we enable OTP?',
    'Do we require OTP?',
    'Should I enable OTP?',
    'Is OTP on?',
    'Tell me if OTP is on',
    'Check if OTP is off',
    'Add a text field named email verification',
    'Add a heading saying Use OTP',
    'Add a label Require OTP',
    'Set the title to Enable OTP',
    'Add placeholder text saying Enable OTP',
    'Add a checkbox description Use OTP',
    'Add a field named No email verification',
    'Add a heading saying Disable OTP',
    'Add a heading "Enable OTP. Use OTP; Require email verification"',
    "Add a title 'Use OTP'",
    'Add a heading “Enable OTP. No email verification”',
    'תוסיף שדה בשם אימות אימייל',
    'תוסיף כותרת עם המלל תוסיף אימות אימייל לפני חתימה',
    'תווית שדה הפעל אימות מייל',
    'תיאור תיבת סימון עם קוד חד פעמי',
    'הוסף טקסט הפעל אימות מייל',
    'תוסיף כותרת "הפעל אימות מייל. תוסיף אימות אימייל לפני חתימה"',
    'תוסיף שדה בשם ללא קוד למייל',
]);
