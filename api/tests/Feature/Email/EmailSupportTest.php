<?php

use App\Events\Forms\FormSubmitted;
use App\Mail\BulkSend\BulkFillInvitationMail;
use App\Mail\EmailVerificationCodeMail;
use App\Mail\Forms\SignerIdentityCodeMail;
use App\Mail\Forms\SigningInvitationMail;
use App\Mail\IntegrationRequestMail;
use App\Mail\OpenFormMailMessage;
use App\Models\BulkSendRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\Forms\Form;
use App\Models\Forms\FormSigningStep;
use App\Models\Forms\FormSubmissionParticipant;
use App\Models\User;
use App\Notifications\Forms\FormEmailNotification;
use App\Notifications\ResetPassword;
use App\Notifications\VerifyEmail;
use App\Service\Email\EmailSupport;
use App\Service\Email\EmailTemplateRenderer;
use App\Service\Email\TemplateMailer;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Notifications\AnonymousNotifiable;
use Illuminate\Notifications\Channels\MailChannel;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Symfony\Component\Mime\Email;

beforeEach(function () {
    config([
        'app.name' => 'Formy',
        'app.url' => 'https://formy.example.test',
        'app.front_url' => 'https://formy.example.test',
        'app.self_hosted' => true,
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'mail.from' => ['address' => 'support@formy.co.il', 'name' => 'Formy'],
        'mail.reply_to' => null,
        'mail.form_from_address' => 'notifications@formy.co.il',
        'formy.support_email' => 'support@formy.co.il',
        'formy.managed_mail_transport' => true,
        'email.sender_identity' => ['name' => 'Formy', 'address' => '', 'contact' => 'support@formy.co.il'],
        'email.consent.enabled' => true,
        'email.ledger.enabled' => true,
        'email.deliverability.enabled' => true,
    ]);
});

function supportMailEnvelope(string $mailer = 'array'): Email
{
    return Mail::mailer($mailer)->getSymfonyTransport()->messages()->sole()->getOriginalMessage();
}

function supportMailTemplate(array $overrides = []): EmailTemplate
{
    return EmailTemplate::factory()->create(array_replace([
        'category' => EmailMessage::CATEGORY_TRANSACTIONAL,
        'advertising_label_enabled' => false,
        'reply_to' => null,
        'content' => [
            'he' => ['subject' => 'An account update', 'blocks' => [['type' => 'paragraph', 'text' => 'Your update is ready.']]],
            'en' => ['subject' => 'An account update', 'blocks' => [['type' => 'paragraph', 'text' => 'Your update is ready.']]],
        ],
    ], $overrides));
}

it('makes account notifications replyable with one localized help invitation in both MIME parts', function (string $kind, string $locale) {
    $user = User::factory()->create(['email_verified_at' => null]);
    $notification = match ($kind) {
        'welcome' => new VerifyEmail(source: 'registration'),
        'verify' => new VerifyEmail(source: 'dashboard'),
        'reset' => new ResetPassword('local-reset-token'),
    };

    Notification::sendNow($user, $notification->locale($locale));
    $sent = supportMailEnvelope();
    $invitation = trans('messages.mail.support.reply', [], $locale);

    expect($sent->getFrom())->toHaveCount(1)
        ->and($sent->getFrom()[0]->getAddress())->toBe('support@formy.co.il')
        ->and($sent->getFrom()[0]->getName())->toBe('Formy')
        ->and($sent->getReplyTo())->toBe([])
        ->and($sent->getHtmlBody())->toContain('mailto:support@formy.co.il')
        ->and($sent->getHtmlBody())->toContain('dir="'.($locale === 'he' ? 'rtl' : 'ltr').'"')
        ->and(substr_count($sent->getHtmlBody(), $invitation))->toBe(1)
        ->and(substr_count($sent->getTextBody(), $invitation))->toBe(1)
        ->and($sent->getHeaders()->has('List-Unsubscribe'))->toBeFalse();
})->with(['welcome', 'verify', 'reset'])->with(['he', 'en']);

it('keeps verification codes private while offering a way to get help', function (string $kind, string $locale) {
    $mail = $kind === 'account'
        ? new EmailVerificationCodeMail(User::factory()->make(), '123456', 10)
        : new SignerIdentityCodeMail(new Form(['title' => 'Agreement']), '123456', 600);

    $mail->locale($locale)->to('reader@example.test')->send(Mail::mailer('array'));
    $sent = supportMailEnvelope();

    foreach ([$sent->getHtmlBody(), $sent->getTextBody()] as $body) {
        expect($body)->toContain('123456')
            ->toContain(trans('messages.mail.support.keep_code_private', [], $locale))
            ->toContain(trans('messages.mail.support.reply', [], $locale));
    }
})->with(['account', 'signing'])->with(['he', 'en']);

it('keeps invitation replies private to the sender and labels technical support separately', function (string $kind, string $locale) {
    $form = new Form(['title' => 'Agreement']);
    $mail = $kind === 'signing'
        ? new SigningInvitationMail(
            new FormSubmissionParticipant(['name' => 'Dana', 'locale' => $locale, 'action' => FormSigningStep::ACTION_SIGN]),
            $form,
            'https://formy.example.test/signing/personal-token',
            'The sender',
            'owner@customer.test',
        )
        : new BulkFillInvitationMail(
            new BulkSendRecipient(['name' => 'Dana']),
            $form,
            'https://formy.example.test/f/personal-token',
            'The sender',
            'owner@customer.test',
        );

    $mail->locale($locale)->to('reader@example.test')->send(Mail::mailer('array'));
    $sent = supportMailEnvelope();
    $ownerHint = $kind === 'signing' ? 'document_sender' : 'form_sender';

    expect($sent->getReplyTo())->toHaveCount(1)
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('owner@customer.test')
        ->and($sent->getFrom()[0]->getAddress())->toBe('support@formy.co.il');

    foreach ([$sent->getHtmlBody(), $sent->getTextBody()] as $body) {
        expect($body)->toContain(trans('messages.mail.support.'.$ownerHint, [], $locale))
            ->toContain(trans('messages.mail.support.contact', ['app' => 'Formy'], $locale))
            ->toContain('support@formy.co.il')
            ->not->toContain(trans('messages.mail.support.reply', [], $locale));
    }
})->with(['signing', 'bulk'])->with(['he', 'en']);

it('does not add customer-facing support copy to an internal request or change its reply route', function () {
    (new IntegrationRequestMail(
        ['tool' => 'Calendar'],
        ['name' => 'The requester', 'email' => 'requester@example.test'],
        [],
    ))->to('operator@example.test')->send(Mail::mailer('array'));
    $sent = supportMailEnvelope();

    expect($sent->getReplyTo())->toHaveCount(1)
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('requester@example.test');

    foreach ([$sent->getHtmlBody(), $sent->getTextBody()] as $body) {
        expect($body)->not->toContain('mailto:support@formy.co.il')
            ->not->toContain(trans('messages.mail.support.reply', [], 'he'))
            ->not->toContain(trans('messages.mail.support.contact', ['app' => 'Formy'], 'he'));
    }
});

it('keeps tenant content off the support identity and preserves custom SMTP and branding', function (bool $customSmtp, bool $noBranding) {
    Mail::extend('smtp', fn () => new ArrayTransport());
    $owner = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($owner);

    if ($customSmtp) {
        $workspace->settings = ['email_settings' => [
            'host' => 'local-only.example.test', 'port' => '587',
            'username' => 'local-test', 'password' => 'local-test',
            'sender_address' => 'notifications@customer.test',
        ]];
        $workspace->save();
    }

    $form = $this->createForm($owner, $workspace, ['no_branding' => $noBranding]);
    $integration = $this->createFormIntegration('email', $form->id, [
        'send_to' => 'reader@example.test',
        'sender_name' => 'Customer brand',
        'sender_email' => 'support@formy.co.il',
        'reply_to' => 'forms@customer.test',
        'subject' => 'Your submission',
        'email_content' => 'Customer-authored body',
        'include_submission_data' => false,
    ]);
    $notification = new FormEmailNotification(new FormSubmitted($form, $this->generateFormSubmissionData($form)), $integration);
    $notifiable = (new AnonymousNotifiable())->route('mail', 'reader@example.test');
    Mail::mailer('array')->setSymfonyTransport(new ArrayTransport());

    app(MailChannel::class)->send($notifiable, $notification);
    $sent = supportMailEnvelope($customSmtp ? 'custom_smtp' : 'array');

    expect($sent->getFrom()[0]->getAddress())->toBe($customSmtp ? 'notifications@customer.test' : 'notifications@formy.co.il')
        ->and($sent->getFrom()[0]->getName())->toBe('Customer brand')
        ->and($sent->getReplyTo())->toHaveCount(1)
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('forms@customer.test')
        ->and($sent->getHtmlBody())->toContain('Customer-authored body');

    foreach ([$sent->getHtmlBody(), $sent->getTextBody()] as $body) {
        expect($body)->not->toContain('support@formy.co.il')
            ->not->toContain(trans('messages.mail.support.reply', [], 'he'));
        if ($noBranding) {
            expect($body)->not->toContain('©');
        }
    }
})->with([false, true])->with([false, true]);

it('uses the shared support contact in stored templates without changing category or unsubscribe protection', function (string $category, string $locale) {
    $template = supportMailTemplate(['category' => $category]);
    app(TemplateMailer::class)->send($template, 'reader@example.test', locale: $locale);
    $sent = supportMailEnvelope();
    $optional = in_array($category, ['lifecycle', 'marketing'], true);

    expect($sent->getFrom()[0]->getAddress())->toBe('support@formy.co.il')
        ->and($sent->getReplyTo())->toHaveCount(1)
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('support@formy.co.il')
        ->and($sent->getHeaders()->has('List-Unsubscribe'))->toBe($optional)
        ->and(EmailMessage::sole()->category)->toBe($category);

    if ($category === 'operational') {
        expect($sent->getHtmlBody())->not->toContain('mailto:support@formy.co.il');
    } else {
        expect($sent->getHtmlBody())->toContain(trans('messages.mail.support.reply', [], $locale));
    }
})->with(['transactional', 'lifecycle', 'marketing', 'operational'])->with(['he', 'en']);

it('preserves a templates explicit sender and single reply address', function () {
    $template = supportMailTemplate([
        'from_email' => 'billing@formy.co.il',
        'from_name' => 'Formy billing',
        'reply_to' => 'billing@formy.co.il',
    ]);
    app(TemplateMailer::class)->send($template, 'reader@example.test', locale: 'en');
    $sent = supportMailEnvelope();

    expect($sent->getFrom()[0]->getAddress())->toBe('billing@formy.co.il')
        ->and($sent->getFrom()[0]->getName())->toBe('Formy billing')
        ->and($sent->getReplyTo())->toHaveCount(1)
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('billing@formy.co.il')
        ->and($sent->getHtmlBody())->toContain(trans('messages.mail.support.contact', ['app' => 'Formy'], 'en'))
        ->not->toContain(trans('messages.mail.support.reply', [], 'en'));
});

it('previews an unsaved reply address and category exactly as the stored render will', function (?string $replyTo, string $category) {
    config(['opnform.admin_emails' => ['editor@example.test']]);
    $this->actingAs(User::factory()->create(['email' => 'editor@example.test']));
    $template = supportMailTemplate(['reply_to' => $replyTo, 'category' => $category]);
    $content = $template->contentFor('en');
    $rendered = app(EmailTemplateRenderer::class)->render($template, [], 'en');

    $this->postJson('/admin/email-templates/preview', $content + [
        'body_format' => 'blocks',
        'category' => $category,
        'advertising_label_enabled' => false,
        'reply_to' => $replyTo,
        'locale' => 'en',
    ])->assertOk()->assertJsonPath('html', $rendered['html']);
})->with([
    'default support' => [null, 'transactional'],
    'explicit support' => ['support@formy.co.il', 'lifecycle'],
    'different inbox' => ['billing@example.test', 'marketing'],
    'internal' => [null, 'operational'],
]);

it('rejects an invalid preview reply address rather than displaying a misleading route', function () {
    config(['opnform.admin_emails' => ['editor@example.test']]);
    $this->actingAs(User::factory()->create(['email' => 'editor@example.test']));

    $this->postJson('/admin/email-templates/preview', ['reply_to' => 'not-an-email'])
        ->assertUnprocessable()->assertJsonValidationErrors('reply_to');
});

it('does not repeat an authored support paragraph or rewrite the template', function () {
    $template = supportMailTemplate(['content' => ['en' => [
        'subject' => 'Hello',
        'blocks' => [['type' => 'paragraph', 'text' => 'Our support team is at {{ app.support_email }}.']],
    ]]]);
    $originalContent = $template->content;
    app(TemplateMailer::class)->send($template, 'reader@example.test', locale: 'en');

    expect(supportMailEnvelope()->getHtmlBody())->toContain('Our support team is at')
        ->not->toContain(trans('messages.mail.support.reply', [], 'en'))
        ->and($template->fresh()->content)->toBe($originalContent);
});

it('leaves raw HTML authors in control of their document', function () {
    $html = '<html><body><p>A custom account update.</p></body></html>';
    $template = supportMailTemplate([
        'body_format' => 'html',
        'content' => ['en' => ['subject' => 'Hello', 'html' => $html]],
    ]);
    app(TemplateMailer::class)->send($template, 'reader@example.test', locale: 'en');

    expect(supportMailEnvelope()->getHtmlBody())->toBe($html)
        ->and(supportMailEnvelope()->getReplyTo()[0]->getAddress())->toBe('support@formy.co.il');
});

it('respects self-hosted contacts and uses a direct link when replies go elsewhere', function () {
    config([
        'app.name' => 'Custom service',
        'email.sender_identity.contact' => 'help@custom.test',
        'formy.support_email' => 'backup@custom.test',
        'mail.from.address' => 'notifications@custom.test',
    ]);
    $mail = new EmailVerificationCodeMail(User::factory()->make(), '123456', 10);
    $mail->locale('en')->to('reader@example.test')->send(Mail::mailer('array'));
    $sent = supportMailEnvelope();

    expect($sent->getFrom()[0]->getAddress())->toBe('notifications@custom.test')
        ->and($sent->getReplyTo())->toBe([])
        ->and($sent->getHtmlBody())->toContain('mailto:help@custom.test')
        ->toContain('For technical help with Custom service')
        ->not->toContain('support@formy.co.il')
        ->not->toContain(trans('messages.mail.support.reply', [], 'en'));
});

it('resolves support without treating a non-email contact or an outbound sender as a help inbox', function () {
    config(['email.sender_identity.contact' => 'https://custom.test/contact', 'formy.support_email' => 'help@custom.test']);
    expect(app(EmailSupport::class)->address())->toBe('help@custom.test')
        ->and(app(TemplateMailer::class)->withGlobals([])['app']['support_email'])->toBe('help@custom.test');

    config(['formy.support_email' => 'not-an-email']);
    expect(app(EmailSupport::class)->address())->toBeNull()
        ->and(app(EmailSupport::class)->footer())->toBeNull()
        ->and(app(TemplateMailer::class)->withGlobals([])['app']['support_email'])->toBe('');
});

it('only invites a reply when all effective reply destinations are support', function (array $replyTo, array $from, ?array $globalReply, bool $canReply) {
    config(['mail.reply_to' => $globalReply]);

    expect(app(EmailSupport::class)->footer($replyTo, $from)['can_reply'])->toBe($canReply);
})->with([
    'global from' => [[], [], null, true],
    'custom from' => [[], ['owner@custom.test'], null, false],
    'case insensitive' => [['SUPPORT@FORMY.CO.IL'], [], null, true],
    'custom reply' => [['owner@custom.test'], [], null, false],
    'multiple replies' => [['support@formy.co.il', 'owner@custom.test'], [], null, false],
    'global reply appends' => [['support@formy.co.il'], [], ['address' => 'owner@custom.test', 'name' => 'Owner'], false],
]);

it('reads mailer-specific defaults without starting a transport', function () {
    config(['mail.mailers.alternate' => [
        'transport' => 'array',
        'from' => ['address' => 'owner@custom.test', 'name' => 'Owner'],
    ]]);
    $message = (new OpenFormMailMessage())->mailer('alternate');

    expect($message->data()['mailSupport']['can_reply'])->toBeFalse();
    $message->replyTo('support@formy.co.il');
    expect($message->data()['mailSupport']['can_reply'])->toBeTrue();
});

it('uses the same engagement transport for footer policy and the actual envelope', function () {
    config([
        'mail.default' => 'ses',
        'mail.mailers.ses' => ['transport' => 'ses'],
        'mail.mailers.ses-engagement' => [
            'transport' => 'ses',
            'options' => ['ConfigurationSetName' => 'engagement'],
            'reply_to' => ['address' => 'another@example.test', 'name' => 'Another inbox'],
        ],
    ]);
    Mail::extend('ses', fn () => new ArrayTransport());
    $template = supportMailTemplate(['category' => 'marketing']);
    app(TemplateMailer::class)->send($template, 'reader@example.test', locale: 'en');
    $sent = supportMailEnvelope('ses-engagement');

    expect($sent->getReplyTo())->toHaveCount(2)
        ->and($sent->getHtmlBody())->toContain(trans('messages.mail.support.contact', ['app' => 'Formy'], 'en'))
        ->not->toContain(trans('messages.mail.support.reply', [], 'en'));
});

it('does not make support-friendly optional templates bypass a recipients opt-out', function () {
    EmailSuppression::factory()->create(['email' => 'reader@example.test']);
    $template = supportMailTemplate(['category' => 'lifecycle']);

    expect(app(TemplateMailer::class)->send($template, 'reader@example.test'))->toBeFalse()
        ->and(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(0);
});
