<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailTemplate;
use App\Service\Email\EmailTemplateValidator;
use App\Service\Email\SenderDomainPolicy;
use Illuminate\Support\Facades\Log;

/*
| Formy's own templates and broadcasts send only from a domain Formy is
| authorised to send as. Refused when a template is saved, flagged at
| broadcast review, and replaced by the platform sender at send time.
*/

beforeEach(function () {
    config(['email.allowed_sender_domains' => '', 'mail.from' => ['address' => 'support@formy.co.il', 'name' => 'Formy']]);
});

it('allows only the platform sender\'s domain by default, exactly', function () {
    $policy = app(SenderDomainPolicy::class);
    expect($policy->domains())->toBe(['formy.co.il'])
        ->and($policy->allows('tomer@formy.co.il'))->toBeTrue()
        ->and($policy->allows('Tomer@FORMY.co.il'))->toBeTrue()
        ->and($policy->allows('x@mail.formy.co.il'))->toBeFalse()
        ->and($policy->allows('x@formy.co.il.evil.example'))->toBeFalse()
        ->and($policy->allows('x@evil.example'))->toBeFalse()
        ->and($policy->allows('formy.co.il'))->toBeFalse()
        ->and($policy->allows(null))->toBeFalse();
});

it('takes a configured list instead', function () {
    config(['email.allowed_sender_domains' => 'formy.co.il, mail.formy.co.il']);
    expect(app(SenderDomainPolicy::class)->allows('x@mail.formy.co.il'))->toBeTrue();
});

it('refuses a template whose sender is on another domain', function () {
    $template = EmailTemplate::factory()->make(['from_email' => 'billing@evil.example']);
    $errors = app(EmailTemplateValidator::class)->validate($template);
    expect(implode(' ', $errors['_'] ?? []))->toContain('billing@evil.example');

    $template->from_email = 'billing@formy.co.il';
    expect(app(EmailTemplateValidator::class)->validate($template)['_'] ?? [])->toBe([]);
});

it('sends from the platform sender, and says so, when a stored template sender is on another domain', function () {
    Log::spy();
    $template = EmailTemplate::factory()->make(['key' => 'legacy', 'from_email' => 'billing@evil.example', 'from_name' => 'Billing']);
    $envelope = (new RenderedTemplateMail($template, 'Subject', '<p>Body</p>'))->envelope();

    expect($envelope->from)->toBeNull();
    Log::shouldHaveReceived('warning')->withArgs(fn (string $message) => str_contains($message, 'replaced by the platform sender'));
});

it('keeps an allowed template sender', function () {
    $template = EmailTemplate::factory()->make(['from_email' => 'tomer@formy.co.il', 'from_name' => 'Tomer']);
    $envelope = (new RenderedTemplateMail($template, 'Subject', '<p>Body</p>'))->envelope();

    expect($envelope->from?->address)->toBe('tomer@formy.co.il');
});

it('replaces a disallowed sender frozen in a broadcast snapshot at send time', function () {
    $template = EmailTemplate::factory()->make(['from_email' => null]);
    $mail = new RenderedTemplateMail($template, 'Subject', '<p>Body</p>', approvedSender: [
        'from' => ['address' => 'billing@evil.example', 'name' => 'Billing'],
        'reply_to' => [],
    ]);
    $message = new \Symfony\Component\Mime\Email();
    foreach ($mail->envelope()->using as $callback) {
        $callback($message);
    }

    expect($message->getFrom()[0]->getAddress())->toBe('support@formy.co.il');
});

it('says what to set when no sender domain is allowed at all', function () {
    config(['mail.from' => ['address' => null, 'name' => 'Formy']]);
    $errors = app(EmailTemplateValidator::class)->validate(EmailTemplate::factory()->make(['from_email' => 'tomer@formy.co.il']));
    expect(implode(' ', $errors['_'] ?? []))->toContain('FORMY_EMAIL_ALLOWED_SENDER_DOMAINS');
});
