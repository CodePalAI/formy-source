<?php

use App\Mail\AdminAlertMail;
use App\Mail\Forms\FormIntegrationsEventCreationConfirmationMail;
use App\Mail\MorningSetupRequestMail;
use App\Mail\SubmissionFileIntegrityAlert;
use App\Models\AdminAlert;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;

/*
 * These mails print a user's name, a workspace or form title, a file name, a
 * request header or a webhook endpoint's reply into a Markdown mail. e() stops
 * raw HTML but not Markdown, so `![](url)` and `[text](url)` would otherwise
 * become a live remote image or link in a Formy-branded email.
 */

const STAFF_ALERT_MD_IMAGE = '![](https://x.example/p.png)';
const STAFF_ALERT_MD_LINK = '[x](https://x.example)';
const STAFF_ALERT_MD_MESSAGE = "a\n\r[x](https://x.example)";

function staffAlertMarkdownMails(string $text, string $reason): array
{
    return [
        'morning setup request' => new MorningSetupRequestMail(
            ['id' => 7, 'name' => $text, 'email' => $text],
            ['id' => 3, 'name' => $text, 'plan' => 'pro'],
            ['form_id' => 5, 'form_title' => $text, 'ip' => $text, 'user_agent' => $text, 'submitted_at' => '2026-12-07T14:30:00+02:00'],
        ),
        'admin alert' => new AdminAlertMail(new AdminAlert([
            'type' => AdminAlert::TYPE_SPAM_FORM,
            'severity' => AdminAlert::SEVERITY_WARNING,
            'user_name' => $text,
            'user_email' => $text,
            'title' => $text,
            'reason' => $reason,
            'meta' => ['form_slug' => $text, 'nested' => [$text]],
        ])),
        'submission file integrity' => new SubmissionFileIntegrityAlert('1 of 1 file reference(s) are missing', [
            ['state' => 'missing', 'form_id' => 5, 'submission_id' => 9, 'name' => $text],
        ], 1),
    ];
}

function staffAlertMdIntegrationMail(object $test, string $reason): FormIntegrationsEventCreationConfirmationMail
{
    $user = $test->actingAsTierUser('basic');
    $form = $test->createForm($user, $test->createUserWorkspace($user));

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['webhook_url' => 'https://hooks.example.test/formy'],
    ]);

    return new FormIntegrationsEventCreationConfirmationMail($integration->events()->create([
        'integration_id' => $integration->id,
        'status' => FormIntegrationsEvent::STATUS_ERROR,
        'data' => ['message' => 'delivery failed', 'reason' => $reason],
    ]));
}

function expectNoStaffAlertMarkup(string $html, string $name = ''): void
{
    expect($html)->not->toMatch('/<img[^>]*x\.example/i', $name)
        ->and($html)->not->toMatch('/<a[^>]*href="https:\/\/x\.example/i', $name);
}

it('prints a user-made image or link as plain text', function (string $name, string $text) {
    $html = staffAlertMarkdownMails($text, $text)[$name]->render();

    expectNoStaffAlertMarkup($html, $name);
    expect(str_contains($html, $text))->toBeTrue("{$name} should show the text as typed");
})->with(['morning setup request', 'admin alert', 'submission file integrity'])
    ->with([STAFF_ALERT_MD_IMAGE, STAFF_ALERT_MD_LINK]);

it('keeps Markdown after a line break in the alert reason as plain text', function () {
    $html = staffAlertMarkdownMails('Sender', STAFF_ALERT_MD_MESSAGE)['admin alert']->render();

    expectNoStaffAlertMarkup($html);
    expect($html)->toMatch('/a<br\s*\/?>\s*\[x\]\(https:\/\/x\.example\)/');
});

it('breaks the alert reason once per line break', function () {
    expect(staffAlertMarkdownMails('Sender', "שלום,\nתודה")['admin alert']->render())
        ->toMatch('/שלום,<br\s*\/?>\s*תודה/u')
        ->not->toMatch('/<br\s*\/?>\s*<br/');
});

it('keeps a webhook reply in the technical detail as plain text', function (string $reason) {
    $html = staffAlertMdIntegrationMail($this, $reason)->render();

    expectNoStaffAlertMarkup($html);
    expect(html_entity_decode($html, ENT_QUOTES | ENT_HTML5))->toContain(str_replace("\r", "\n", $reason));
})->with([STAFF_ALERT_MD_IMAGE, STAFF_ALERT_MD_LINK, STAFF_ALERT_MD_MESSAGE]);
