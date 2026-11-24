<?php

use App\Integrations\Handlers\MakeIntegration;

/*
 * Make refuses a webhook request over 5 MB. A form set to send its PDF as a
 * file adds it to the delivery as base64, which a PDF carrying photos can push
 * past that, and the whole response would then never reach the scenario.
 * Every Make delivery, from the app's trigger or from a pasted Custom webhook
 * address, and the sample route are shaped by `MakeIntegration::shapeWebhookData`.
 */

test('a pdf over 4 MB of base64 is left out, and the signed link still goes', function () {
    $shaped = MakeIntegration::shapeWebhookData([
        'form_id' => 1,
        'submission_id' => 42,
        'data' => [],
        'pdf_url' => 'https://formy.test/open/forms/1/submissions/42/pdf?signature=x',
        'pdf_base64' => str_repeat('A', 4 * 1024 * 1024 + 1),
    ]);

    expect($shaped)->not->toHaveKey('pdf_base64')
        ->and($shaped['pdf_url'])->toBe('https://formy.test/open/forms/1/submissions/42/pdf?signature=x')
        ->and($shaped['submission_id'])->toBe(42);
});

test('a pdf up to 4 MB of base64 is kept', function () {
    $atTheCap = str_repeat('A', 4 * 1024 * 1024);

    $shaped = MakeIntegration::shapeWebhookData([
        'form_id' => 1,
        'data' => [],
        'pdf_url' => 'https://formy.test/pdf',
        'pdf_base64' => $atTheCap,
    ]);

    expect($shaped['pdf_base64'])->toBe($atTheCap)
        ->and($shaped['pdf_url'])->toBe('https://formy.test/pdf');
});

test('the deprecated submission and message keys are still dropped', function () {
    $shaped = MakeIntegration::shapeWebhookData([
        'form_id' => 1,
        'data' => ['a1b2c3d4' => ['value' => 'Dana Cohen', 'name' => 'Full name', 'type' => 'text']],
        'submission' => ['Full name' => 'Dana Cohen'],
        'message' => 'deprecated',
        'pdf_url' => 'https://formy.test/pdf',
        'pdf_base64' => 'JVBERi0x',
    ]);

    expect($shaped)->not->toHaveKeys(['submission', 'message'])
        ->and($shaped)->toHaveKeys(['form_id', 'data', 'pdf_url', 'pdf_base64']);
});
