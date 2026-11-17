<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\EmailDeliverabilityGuard;
use Illuminate\Mail\Transport\ArrayTransport;
use Illuminate\Support\Facades\Mail;
use Symfony\Component\Mailer\Envelope;
use Symfony\Component\Mailer\SentMessage;
use Symfony\Component\Mime\RawMessage;

beforeEach(function () {
    config([
        'opnform.admin_emails' => ['template-test-admin@example.test'],
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.consent.enabled' => true,
        'email.ledger.enabled' => true,
        'email.deliverability.enabled' => true,
        'email.deliverability.cache_seconds' => 0,
        'email.sender_identity.contact' => 'support@example.test',
        'app.name' => 'Production app name',
        'app.front_url' => 'https://front.example.test',
    ]);
    $this->actingAs(User::factory()->create(['email' => 'template-test-admin@example.test']));
    $this->testSendTemplate = EmailTemplate::factory()->create([
        'content' => ['he' => [
            'subject' => 'Hello {{ user.first_name }}',
            'blocks' => [
                ['type' => 'paragraph', 'text' => '{{ app.name }} {{ app.support_email }}'],
                ['type' => 'button', 'text' => 'Open app', 'url' => '{{ app.url }}'],
                ['type' => 'button', 'text' => 'Unsubscribe', 'url' => '{{ unsubscribe_url }}'],
                ['type' => 'button', 'text' => 'Preferences', 'url' => '{{ preferences_url }}'],
            ],
        ]],
    ]);
    $this->testSendUrl = '/admin/email-templates/'.$this->testSendTemplate->uuid.'/test';
});

it('reports a real transport handoff and keeps its prefix, ledger identity and production globals', function () {
    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', true)
        ->assertJsonPath('message', __('נשלח אל :email', ['email' => 'qa@example.test']));

    $sent = Mail::mailer('array')->getSymfonyTransport()->messages()->sole()->getOriginalMessage();
    $record = EmailMessage::sole();
    $listUnsubscribeUrl = trim($sent->getHeaders()->get('List-Unsubscribe')->getBodyAsString(), '<>');
    $unsubscribeUrl = app(EmailConsentService::class)->unsubscribeUrl('qa@example.test', 'lifecycle');
    $oneClickUnsubscribeUrl = app(EmailConsentService::class)->oneClickUnsubscribeUrl('qa@example.test', 'lifecycle');

    // `{{ preferences_url }}` is the front-end email route carrying the API
    // route's signed query. The Nuxt page forwards that query to the API, so
    // readers see an app page while Laravel still validates the original route.
    $preferencesUrl = app(EmailConsentService::class)->preferencesUrl('qa@example.test');

    // Asserted against the signature rather than only against the service's
    // own output: comparing the body to whatever `preferencesUrl()` returns
    // passes just as happily when that method starts handing out an
    // unsigned link, which is the one outcome that matters here.
    expect($preferencesUrl)->toContain('signature=')
        ->and($preferencesUrl)->toContain(urlencode('qa@example.test'));

    expect($sent->getSubject())->toBe('[בדיקה] Hello תומר')
        ->and($sent->getHtmlBody())->toContain('Production app name', 'support@example.test')
        ->toContain('https://front.example.test', e($unsubscribeUrl), e($preferencesUrl))
        ->not->toContain('reader%40example.com', 'signature=abc123')
        ->and($sent->getReplyTo()[0]->getAddress())->toBe('support@example.test')
        ->and($sent->getHeaders()->get('List-Unsubscribe-Post')->getBodyAsString())->toBe('List-Unsubscribe=One-Click')
        ->and($listUnsubscribeUrl)->toBe($oneClickUnsubscribeUrl)
        ->and(parse_url($listUnsubscribeUrl, PHP_URL_PATH))->toBe('/api/email/unsubscribe')
        ->and(parse_url($unsubscribeUrl, PHP_URL_PATH))->toBe('/email/unsubscribe')
        ->and($record->status)->toBe(EmailMessage::STATUS_SENT)
        ->and($record->template_key)->toBe($this->testSendTemplate->key)
        ->and($record->to_email)->toBe('qa@example.test')
        ->and($record->events()->where('event_type', EmailMessageEvent::SENT)->count())->toBe(1);

    $this->post($unsubscribeUrl, ['List-Unsubscribe' => 'One-Click'])->assertNoContent();
    expect(EmailSuppression::sole()->email)->toBe('qa@example.test');
});

it('reports false when recipient suppression cancels the normal mail pipeline', function (string $reason, string $scope) {
    app(EmailConsentService::class)->suppress('qa@example.test', $scope, $reason);

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', false)
        ->assertJsonPath('message', __('The test email was not sent. Check recipient suppression and email preferences.'));

    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(0)
        ->and(EmailMessage::sole()->status)->toBe(EmailMessage::STATUS_SUPPRESSED)
        ->and(EmailMessage::sole()->suppression_reason)->toBe($reason)
        ->and(EmailMessageEvent::where('event_type', EmailMessageEvent::SENT)->count())->toBe(0);
})->with([
    'unsubscribe' => [EmailSuppression::REASON_UNSUBSCRIBE, EmailSuppression::SCOPE_OPTIONAL],
    'manual' => [EmailSuppression::REASON_MANUAL, EmailSuppression::SCOPE_OPTIONAL],
    'complaint' => [EmailSuppression::REASON_COMPLAINT, EmailSuppression::SCOPE_OPTIONAL],
    'hard bounce' => [EmailSuppression::REASON_HARD_BOUNCE, EmailSuppression::SCOPE_ALL],
]);

it('honors the target accounts preference rather than the testing admins preference', function () {
    $recipient = User::factory()->create(['email' => 'qa@example.test']);
    app(EmailConsentService::class)->setPreference($recipient, EmailMessage::CATEGORY_LIFECYCLE, false);

    $this->postJson($this->testSendUrl, ['email' => 'QA@example.test'])
        ->assertOk()->assertJsonPath('sent', false);

    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(0)
        ->and(EmailMessage::sole()->suppression_reason)->toBe('preference');
});

it('explains a blocked test using the shipped Hebrew catalogue', function () {
    app()->setLocale('he');
    app(EmailConsentService::class)->suppress(
        'qa@example.test',
        EmailSuppression::SCOPE_ALL,
        EmailSuppression::REASON_MANUAL,
    );

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', false)
        ->assertJsonPath('message', 'מייל הבדיקה לא נשלח. בדקו את חסימות הנמען ואת העדפות הדיוור שלו.');
});

it('reports false when the configured transport does not accept the message', function () {
    Mail::mailer('array')->setSymfonyTransport(new class () extends ArrayTransport {
        public function send(RawMessage $message, ?Envelope $envelope = null): ?SentMessage
        {
            return null;
        }
    });

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', false);

    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(0)
        ->and(EmailMessageEvent::where('event_type', EmailMessageEvent::SENT)->count())->toBe(0);
});

it('can diagnose a paused breaker without bypassing recipient preferences', function (bool $optedOut) {
    $recipient = User::factory()->create(['email' => 'qa@example.test']);
    $guard = app(EmailDeliverabilityGuard::class);
    $guard->pause(EmailDeliverabilityGuard::REASON_MANUAL);

    if ($optedOut) {
        app(EmailConsentService::class)->setPreference($recipient, EmailMessage::CATEGORY_LIFECYCLE, false);
    }

    expect($guard->allows(EmailMessage::CATEGORY_LIFECYCLE))->toBeFalse();
    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', ! $optedOut);

    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount($optedOut ? 0 : 1)
        ->and($guard->allows(EmailMessage::CATEGORY_LIFECYCLE))->toBeFalse();
})->with([false, true]);

it('keeps protected test mail sendable without optional unsubscribe links', function (string $category) {
    $this->testSendTemplate->update(['category' => $category]);
    EmailSuppression::factory()->create(['email' => 'qa@example.test']);

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', true);

    $sent = Mail::mailer('array')->getSymfonyTransport()->messages()->sole()->getOriginalMessage();
    expect($sent->getHeaders()->has('List-Unsubscribe'))->toBeFalse()
        ->and($sent->getHeaders()->has('List-Unsubscribe-Post'))->toBeFalse()
        ->and($sent->getHtmlBody())->not->toContain('/email/unsubscribe', '/unsubscribe/abc123');
})->with([EmailMessage::CATEGORY_TRANSACTIONAL, EmailMessage::CATEGORY_OPERATIONAL]);

it('still blocks hard bounces on protected test mail', function () {
    $this->testSendTemplate->update(['category' => EmailMessage::CATEGORY_TRANSACTIONAL]);
    EmailSuppression::factory()->hardBounce()->create(['email' => 'qa@example.test']);

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', false);
    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(0);
});

it('uses the configured SES engagement transport only for optional test mail', function (string $category, string $expectedMailer) {
    config([
        'mail.default' => 'ses',
        'mail.mailers.ses' => ['transport' => 'ses', 'options' => ['ConfigurationSetName' => 'transactional']],
        'mail.mailers.ses-engagement' => ['transport' => 'ses', 'options' => ['ConfigurationSetName' => 'engagement']],
    ]);
    Mail::extend('ses', fn () => new ArrayTransport());
    $this->testSendTemplate->update(['category' => $category]);

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', true);

    expect(Mail::mailer($expectedMailer)->getSymfonyTransport()->messages())->toHaveCount(1)
        ->and(Mail::mailer($expectedMailer === 'ses' ? 'ses-engagement' : 'ses')->getSymfonyTransport()->messages())->toHaveCount(0);
})->with([
    'lifecycle' => [EmailMessage::CATEGORY_LIFECYCLE, 'ses-engagement'],
    'marketing' => [EmailMessage::CATEGORY_MARKETING, 'ses-engagement'],
    'transactional' => [EmailMessage::CATEGORY_TRANSACTIONAL, 'ses'],
    'operational' => [EmailMessage::CATEGORY_OPERATIONAL, 'ses'],
]);

it('keeps a non-SES test transport even when an engagement configuration exists', function () {
    config(['mail.mailers.ses-engagement.options.ConfigurationSetName' => 'engagement']);

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', true);
    expect(Mail::mailer('array')->getSymfonyTransport()->messages())->toHaveCount(1);
});

it('keeps the default SES transport when engagement tracking is not configured', function () {
    config([
        'mail.default' => 'ses',
        'mail.mailers.ses' => ['transport' => 'ses', 'options' => ['ConfigurationSetName' => 'transactional']],
        'mail.mailers.ses-engagement.options.ConfigurationSetName' => null,
    ]);
    Mail::extend('ses', fn () => new ArrayTransport());

    $this->postJson($this->testSendUrl, ['email' => 'qa@example.test'])
        ->assertOk()->assertJsonPath('sent', true);
    expect(Mail::mailer('ses')->getSymfonyTransport()->messages())->toHaveCount(1);
});
