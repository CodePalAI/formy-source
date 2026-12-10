<?php

use App\Mail\AbuseReportMail;
use App\Mail\IntegrationRequestMail;
use App\Mail\SalesContactRequestMail;
use App\Mail\SupportContactMail;

/*
 * These staff mails print what a sender typed into a Markdown mail. e() stops
 * raw HTML but not Markdown, so `![](url)` and `[text](url)` would otherwise
 * become a live remote image or link in a Formy-branded email.
 */

const SENDER_IMAGE = '![](https://x.example/p.png)';
const SENDER_LINK = '[x](https://x.example)';
const SENDER_MESSAGE = "a\n\r[x](https://x.example)";

function senderMarkdownMails(string $text, string $message): array
{
    $meta = ['submitted_at' => '2026-12-07 13:30', 'ip' => $text, 'referer' => $text, 'user_agent' => $text];

    return [
        'support contact' => new SupportContactMail([
            'email' => 'person@example.test',
            'name' => $text,
            'topic' => 'support',
            'message' => $message,
        ], 'support-reference'),
        'abuse report' => new AbuseReportMail([
            'reason' => $text,
            'reported_url' => $text,
            'details' => $message,
            'reporter_email' => 'reporter@example.test',
        ], $meta),
        'integration request' => new IntegrationRequestMail(
            ['tool' => $text, 'details' => $message],
            ['name' => $text, 'email' => 'requester@example.test', 'id' => 7, 'form_id' => 3, 'form_title' => $text],
            $meta,
        ),
        'sales contact' => new SalesContactRequestMail([
            'name' => $text,
            'email' => 'buyer@example.test',
            'phone' => $text,
            'company' => $text,
            'subject' => $text,
            'message' => $message,
        ], [['name' => $text, 'size_human' => '1 KB']], $meta),
    ];
}

function expectNoSenderMarkup(string $html): void
{
    expect($html)->not->toMatch('/<img[^>]*x\.example/i')
        ->and($html)->not->toMatch('/<a[^>]*href="https:\/\/x\.example/i');
}

it('prints a sender-made image or link as plain text', function (string $text) {
    foreach (senderMarkdownMails($text, 'A message long enough.') as $name => $mail) {
        $html = $mail->render();

        expectNoSenderMarkup($html);
        expect(str_contains($html, $text))->toBeTrue("{$name} should show the text as typed");
    }
})->with([SENDER_IMAGE, SENDER_LINK]);

it('keeps Markdown after a line break in the message as plain text', function () {
    foreach (senderMarkdownMails('Sender', SENDER_MESSAGE) as $name => $mail) {
        $html = $mail->render();

        expectNoSenderMarkup($html);
        expect($html)->toMatch('/a<br\s*\/?>\s*\[x\]\(https:\/\/x\.example\)/', $name);
    }
});

it('breaks every sender message once per line break', function () {
    foreach (senderMarkdownMails('Sender', "שלום,\nתודה") as $name => $mail) {
        expect($mail->render())->toMatch('/שלום,<br\s*\/?>\s*תודה/u', $name)
            ->not->toMatch('/<br\s*\/?>\s*<br/', $name);
    }
});
