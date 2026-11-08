<?php

use App\Service\AI\Prompts\Form\UnsupportedPaymentClaimSanitizer;

it('removes invented Stripe and recurring charge claims from a donation form', function () {
    $form = [
        'title' => 'Donation Form',
        'submit_button_text' => 'Donate',
        'submitted_text' => '<p>Stripe will email your payment receipt.</p>',
        'properties' => [
            ['type' => 'text', 'name' => 'Name'],
            ['type' => 'email', 'name' => 'Email'],
            ['type' => 'number', 'name' => 'Donation Amount'],
            [
                'type' => 'checkbox',
                'name' => 'Make this a monthly donation.',
                'help' => 'If checked, we will automatically charge you every month.',
            ],
            [
                'type' => 'nf-text',
                'name' => 'Payment Notice',
                'content' => '<p>Secure payment via Stripe. Your card details are stored securely.</p>',
            ],
        ],
    ];

    $sanitized = UnsupportedPaymentClaimSanitizer::sanitizeForm($form);

    expect(array_column($sanitized['properties'], 'name'))
        ->toBe(['Name', 'Email', 'Donation Amount'])
        ->and($sanitized['submit_button_text'])->toBe('Submit details')
        ->and($sanitized['submitted_text'])->toBe('<p>Thank you. Your details were submitted successfully.</p>');
});

it('removes unsupported Hebrew card-charge claims', function () {
    $form = [
        'title' => 'טופס תרומה',
        'submit_button_text' => 'לתרומה ותשלום',
        'submitted_text' => '<p>תודה על שליחת הפרטים.</p>',
        'properties' => [
            ['type' => 'text', 'name' => 'שם מלא'],
            ['type' => 'number', 'name' => 'סכום התרומה'],
            ['type' => 'nf-text', 'content' => '<p>התשלום מאובטח ונחייב את כרטיס האשראי.</p>'],
        ],
    ];

    $sanitized = UnsupportedPaymentClaimSanitizer::sanitizeForm($form);

    expect(array_column($sanitized['properties'], 'name'))
        ->toBe(['שם מלא', 'סכום התרומה'])
        ->and($sanitized['submit_button_text'])->toBe('שליחת פרטים');
});

it('preserves ordinary donation details and configured payment forms', function () {
    $detailsOnly = [
        'title' => 'Donation pledge',
        'submit_button_text' => 'Submit details',
        'properties' => [
            ['type' => 'number', 'name' => 'Donation Amount'],
            ['type' => 'checkbox', 'name' => 'Contact me about monthly giving'],
        ],
    ];
    $configuredPayment = [
        'properties' => [
            ['type' => 'payment', 'stripe_account_id' => 12],
            ['type' => 'nf-text', 'content' => '<p>Secure payment via Stripe.</p>'],
        ],
    ];

    expect(UnsupportedPaymentClaimSanitizer::sanitizeForm($detailsOnly))->toBe($detailsOnly)
        ->and(UnsupportedPaymentClaimSanitizer::sanitizeForm($configuredPayment))->toBe($configuredPayment);
});
