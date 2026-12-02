<?php

use App\Services\Evidence\Rendering\CompletionCertificateRenderer;

function certificateHtml(array $verification): string
{
    return view('evidence.completion-certificate', [
        'request' => (object) [
            'purpose_code' => 'general',
            'signer_capacity' => 'self',
            'completed_at' => null,
            'completion_id' => 'c-1',
            'completion_digest' => 'sha256:abc',
        ],
        'approval' => ['form' => ['title' => 'הסכם']],
        'consent' => ['platform_recorded_at' => '2026-10-22T10:00:00.000Z', 'verification' => $verification],
        'verification' => CompletionCertificateRenderer::verificationLine($verification),
        'levelHe' => 'תיעוד מוגן',
        'levelEn' => 'Protected evidence',
        'descriptionHe' => 'תיאור',
        'descriptionEn' => 'Description',
    ])->render();
}

it('words each code channel instead of printing a raw token', function (string $channel, string $he, string $en) {
    $line = CompletionCertificateRenderer::verificationLine([
        'channel' => $channel,
        'email_masked' => $channel === 'email_otp' ? 'd***@example.test' : null,
        'phone_masked' => $channel === 'email_otp' ? null : '••12',
    ]);

    expect($line['he'])->toContain($he)
        ->and($line['en'])->toContain($en)
        ->and($line['destination'])->toBe($channel === 'email_otp' ? 'd***@example.test' : '••12');
})->with([
    'email' => ['email_otp', 'כתובת הדוא״ל', 'email access'],
    'sms' => ['sms_otp', 'SMS', 'by SMS'],
    'whatsapp' => ['whatsapp_otp', 'וואטסאפ', 'WhatsApp'],
]);

it('says in words that no code check was recorded', function () {
    $line = CompletionCertificateRenderer::verificationLine(['channel' => 'none', 'email_masked' => null]);

    expect($line['he'])->toBe('לא תועד אימות בקוד חד-פעמי')
        ->and($line['en'])->toBe('no one-time code verification recorded')
        ->and($line['destination'])->toBeNull();

    expect(CompletionCertificateRenderer::verificationLine([])['destination'])->toBeNull();
});

it('prints the channel and the masked destination on the certificate', function () {
    $html = certificateHtml(['channel' => 'email_otp', 'email_masked' => 'd***@example.test', 'verified_at' => '2026-10-22T10:00:00.000Z']);

    expect($html)->toContain('הגישה לכתובת הדוא״ל אומתה בקוד חד-פעמי')
        ->and($html)->toContain('email access verified by a one-time code')
        ->and($html)->toContain('<bdi dir="ltr">d***@example.test</bdi>');
});

it('no longer prints the raw word none for an unverified signer', function () {
    $html = certificateHtml(['channel' => 'none', 'email_masked' => null, 'verified_at' => null]);

    expect($html)->toContain('לא תועד אימות בקוד חד-פעמי')
        ->and($html)->toContain('no one-time code verification recorded')
        ->and($html)->not->toMatch('/<td>\s*none\s*<\/td>/');
});

it('qualifies evidence-copy and access-code emails in each runtime locale', function (string $locale, string $pending, string $notCa, string $access) {
    app()->setLocale($locale);
    $html = view('emails.evidence.copy', ['expiresDays' => 7, 'link' => 'https://example.test/copy'])->render();

    expect($html)->toContain($pending)->toContain($notCa);
    expect(trans('messages.mail.signer_identity_code.intro', ['title' => 'Example']))
        ->toContain($access);
})->with([
    'Hebrew' => ['he', 'רק לאחר השלמת העיבוד', 'אינו תעודה דיגיטלית של גורם מאשר', 'הקוד אינו מאמת את זהותכם או את סמכותכם'],
    'English' => ['en', 'protected only after processing completes', 'not a certificate issued by a certification authority', 'does not verify your identity or signing authority'],
]);
