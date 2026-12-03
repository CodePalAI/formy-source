<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTriggerRegistry;
use App\Service\Email\TemplateMailer;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    Mail::fake();
    config()->set([
        'mail.default' => 'ses',
        'mail.mailers.ses.options.ConfigurationSetName' => 'transactional',
        'mail.mailers.ses-engagement.options.ConfigurationSetName' => 'engagement',
        'email.sender_identity.contact' => 'support@example.test',
    ]);
});

it('routes optional template mail through engagement tracking without tracking transactional mail', function (string $category, string $mailer) {
    $template = EmailTemplate::factory()->create(['category' => $category]);

    app(TemplateMailer::class)->send(
        $template,
        'recipient@example.test',
        EmailTriggerRegistry::sampleDataFor($template->trigger_key),
    );

    Mail::assertSent(RenderedTemplateMail::class, fn ($mail) => $mail->mailer === $mailer);
})->with([
    'lifecycle' => ['lifecycle', 'ses-engagement'],
    'marketing' => ['marketing', 'ses-engagement'],
    'transactional' => ['transactional', 'ses'],
    'operational' => ['operational', 'ses'],
]);

it('does not silently replace a non-SES transport with SES', function () {
    config()->set('mail.default', 'array');
    $template = EmailTemplate::factory()->create(['category' => 'lifecycle']);

    app(TemplateMailer::class)->send($template, 'recipient@example.test', EmailTriggerRegistry::sampleDataFor($template->trigger_key));

    Mail::assertSent(RenderedTemplateMail::class, fn ($mail) => $mail->mailer === 'array');
});

it('keeps the default SES transport when engagement tracking is not configured', function () {
    config()->set('mail.mailers.ses-engagement.options.ConfigurationSetName', null);
    $template = EmailTemplate::factory()->create(['category' => 'lifecycle']);

    app(TemplateMailer::class)->send($template, 'recipient@example.test', EmailTriggerRegistry::sampleDataFor($template->trigger_key));

    Mail::assertSent(RenderedTemplateMail::class, fn ($mail) => $mail->mailer === 'ses');
});

it('uses the monitored contact for replies and support variables', function () {
    $template = EmailTemplate::factory()->create(['reply_to' => null]);
    $mail = new RenderedTemplateMail($template, 'Subject', '<p>Body</p>');

    expect($mail->envelope()->replyTo[0]->address)->toBe('support@example.test')
        ->and(app(TemplateMailer::class)->withGlobals([])['app']['support_email'])->toBe('support@example.test');
});

it('preserves a template-specific reply address', function () {
    $template = EmailTemplate::factory()->create(['reply_to' => 'billing@example.test']);
    $mail = new RenderedTemplateMail($template, 'Subject', '<p>Body</p>');

    expect($mail->envelope()->replyTo)->toHaveCount(1)
        ->and($mail->envelope()->replyTo[0]->address)->toBe('billing@example.test');
});

it('falls back to the support mailbox when the sender contact is not an email', function () {
    config()->set([
        'email.sender_identity.contact' => 'https://example.test/contact',
        'formy.support_email' => 'help@example.test',
    ]);
    $template = EmailTemplate::factory()->create(['reply_to' => null]);
    $mail = new RenderedTemplateMail($template, 'Subject', '<p>Body</p>');

    expect($mail->envelope()->replyTo[0]->address)->toBe('help@example.test')
        ->and(app(TemplateMailer::class)->withGlobals([])['app']['support_email'])->toBe('help@example.test');
});
