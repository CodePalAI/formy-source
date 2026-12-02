<?php

use App\Mail\Enterprise\EnterpriseNoticeMail;
use Illuminate\Support\Facades\Mail;

/*
 * A notice's lines are plain text. The HTML part reads them as Markdown, so
 * they are escaped there. The plain-text part isn't Markdown, and an escape
 * left in it shows the reader a stray backslash ("21\.10\.2027").
 */
it('sends the lines as written in the plain-text part, and escapes them only for the HTML', function () {
    config()->set('mail.default', 'array');
    $line = 'נותרו 1,000 עד 21.10.2027. חבילה: ₪1,000 + מע״מ (נטו+30) - הזמנה #77 *דחוף* [א] _ב_ !';

    Mail::mailer('array')->to('dana@customer.test')->send(new EnterpriseNoticeMail('נושא', [$line]));

    $sent = Mail::mailer('array')->getSymfonyTransport()->messages()->sole()->getOriginalMessage();
    $text = (string) $sent->getTextBody();
    $html = (string) $sent->getHtmlBody();

    expect($text)->toContain($line)
        ->not->toContain('\\')
        ->and($html)->toContain('21.10.2027.', '(נטו+30)', '- הזמנה #77', '*דחוף*', '[א]', '_ב_ !')
        ->not->toContain('21\\.10', '\\(', '\\*', '<em>', '<strong>');
});
