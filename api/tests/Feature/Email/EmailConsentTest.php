<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\SesEventProcessor;
use App\Service\Email\TemplateMailer;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\URL;

/**
 * Consent's contract, in one sentence: a person can stop the mail they chose to
 * receive, and cannot accidentally stop the mail they need.
 *
 * Almost every test here is a variation on that. The pairs matter more than the
 * individual cases — "an unsubscribe blocks a newsletter" is only interesting
 * next to "and the same unsubscribe does not block a password reset".
 */
function sendTest(string $to, string $category = EmailMessage::CATEGORY_LIFECYCLE): void
{
    Mail::raw('Body', function ($message) use ($to, $category) {
        $message->to($to)->subject('Subject');
        $message->getHeaders()->addTextHeader(config('email.headers.category'), $category);
    });
}

it('blocks optional mail for an unsubscribed address', function () {
    EmailSuppression::factory()->create(['email' => 'reader@example.com']);

    sendTest('reader@example.com');

    $record = EmailMessage::query()->first();

    expect($record->status)->toBe(EmailMessage::STATUS_SUPPRESSED)
        ->and($record->suppression_reason)->toBe(EmailSuppression::REASON_UNSUBSCRIBE)
        ->and($record->suppressed_at)->not->toBeNull();
});

it('still delivers transactional mail to an unsubscribed address', function () {
    EmailSuppression::factory()->create(['email' => 'reader@example.com']);

    sendTest('reader@example.com', EmailMessage::CATEGORY_TRANSACTIONAL);

    expect(EmailMessage::query()->first()->status)
        ->not->toBe(EmailMessage::STATUS_SUPPRESSED);
});

it('blocks even transactional mail for a hard-bounced address', function () {
    EmailSuppression::factory()->hardBounce()->create(['email' => 'gone@example.com']);

    sendTest('gone@example.com', EmailMessage::CATEGORY_TRANSACTIONAL);

    expect(EmailMessage::query()->first()->status)->toBe(EmailMessage::STATUS_SUPPRESSED);
});

it('records the block as an event on the same timeline as a bounce', function () {
    EmailSuppression::factory()->create(['email' => 'reader@example.com']);

    sendTest('reader@example.com');

    $event = EmailMessageEvent::query()->where('event_type', EmailMessageEvent::SUPPRESSED)->first();

    expect($event)->not->toBeNull()
        ->and($event->metadata['reason'])->toBe(EmailSuppression::REASON_UNSUBSCRIBE);
});

it('matches a suppression regardless of address casing', function () {
    EmailSuppression::factory()->create(['email' => 'Reader@Example.com']);

    sendTest('READER@example.com');

    expect(EmailMessage::query()->first()->status)->toBe(EmailMessage::STATUS_SUPPRESSED);
});

it('ignores a suppression that has expired', function () {
    EmailSuppression::factory()->expired()->create(['email' => 'reader@example.com']);

    sendTest('reader@example.com');

    expect(EmailMessage::query()->first()->status)->not->toBe(EmailMessage::STATUS_SUPPRESSED);
});

it('can be turned off without a deploy', function () {
    config()->set('email.consent.enabled', false);
    EmailSuppression::factory()->create(['email' => 'reader@example.com']);

    sendTest('reader@example.com');

    expect(EmailMessage::query()->first()->status)->not->toBe(EmailMessage::STATUS_SUPPRESSED);
});

it('honours a per-user topic preference for optional mail', function () {
    $user = User::factory()->create(['email' => 'reader@example.com']);
    app(EmailConsentService::class)->setPreference($user, EmailMessage::CATEGORY_MARKETING, false);

    expect(app(EmailConsentService::class)->allows('reader@example.com', EmailMessage::CATEGORY_MARKETING, $user))
        ->toBeFalse()
        // The same "no" must not reach into mail they cannot decline.
        ->and(app(EmailConsentService::class)->allows('reader@example.com', EmailMessage::CATEGORY_TRANSACTIONAL, $user))
        ->toBeTrue()
        // Nor into a different topic they never said anything about.
        ->and(app(EmailConsentService::class)->allows('reader@example.com', EmailMessage::CATEGORY_LIFECYCLE, $user))
        ->toBeTrue();
});

/*
 * Provider feedback. The line these draw is permanent versus transient: a
 * mailbox that is full is a reason to retry, not a reason to stop forever.
 */

it('suppresses everything after a permanent bounce', function () {
    $message = EmailMessage::factory()->create([
        'to_email' => 'gone@example.com',
        'provider_message_id' => 'ses-1',
    ]);

    app(SesEventProcessor::class)->process([
        'eventType' => 'Bounce',
        'mail' => ['messageId' => 'ses-1'],
        'bounce' => [
            'bounceType' => 'Permanent',
            'bounceSubType' => 'General',
            'timestamp' => now()->toIso8601String(),
            'bouncedRecipients' => [['emailAddress' => 'gone@example.com']],
        ],
    ]);

    $suppression = EmailSuppression::query()->where('email', 'gone@example.com')->first();

    expect($suppression)->not->toBeNull()
        ->and($suppression->scope)->toBe(EmailSuppression::SCOPE_ALL)
        ->and($suppression->reason)->toBe(EmailSuppression::REASON_HARD_BOUNCE)
        ->and($suppression->email_message_id)->toBe($message->id);
});

it('suppresses nothing after a transient bounce', function () {
    EmailMessage::factory()->create(['to_email' => 'full@example.com', 'provider_message_id' => 'ses-2']);

    app(SesEventProcessor::class)->process([
        'eventType' => 'Bounce',
        'mail' => ['messageId' => 'ses-2'],
        'bounce' => [
            'bounceType' => 'Transient',
            'bounceSubType' => 'MailboxFull',
            'timestamp' => now()->toIso8601String(),
            'bouncedRecipients' => [['emailAddress' => 'full@example.com']],
        ],
    ]);

    expect(EmailSuppression::query()->count())->toBe(0);
});

it('leaves transactional mail alone after a complaint', function () {
    EmailMessage::factory()->create(['to_email' => 'annoyed@example.com', 'provider_message_id' => 'ses-3']);

    app(SesEventProcessor::class)->process([
        'eventType' => 'Complaint',
        'mail' => ['messageId' => 'ses-3'],
        'complaint' => [
            'complaintFeedbackType' => 'abuse',
            'timestamp' => now()->toIso8601String(),
            'complainedRecipients' => [['emailAddress' => 'annoyed@example.com']],
        ],
    ]);

    $suppression = EmailSuppression::query()->where('email', 'annoyed@example.com')->first();

    // A complaint means somebody who *does* receive mail does not want ours.
    // They must stay able to reset their own password.
    expect($suppression->scope)->toBe(EmailSuppression::SCOPE_OPTIONAL)
        ->and($suppression->blocks(EmailMessage::CATEGORY_TRANSACTIONAL))->toBeFalse()
        ->and($suppression->blocks(EmailMessage::CATEGORY_MARKETING))->toBeTrue();
});

it('does not re-suppress when the provider redelivers a notification', function () {
    EmailMessage::factory()->create(['to_email' => 'annoyed@example.com', 'provider_message_id' => 'ses-4']);

    $payload = [
        'eventType' => 'Complaint',
        'mail' => ['messageId' => 'ses-4'],
        'complaint' => [
            'complaintFeedbackType' => 'abuse',
            'timestamp' => now()->toIso8601String(),
            'complainedRecipients' => [['emailAddress' => 'annoyed@example.com']],
        ],
    ];

    app(SesEventProcessor::class)->process($payload);
    EmailSuppression::where('email', 'annoyed@example.com')->delete();

    // SES re-delivers at-least-once. A redelivery must not quietly restore a
    // block an admin explicitly lifted in between.
    app(SesEventProcessor::class)->process($payload);

    expect(EmailSuppression::query()->where('email', 'annoyed@example.com')->count())->toBe(0);
});

it('does not lift a hard bounce on resubscribe', function () {
    EmailSuppression::factory()->hardBounce()->create(['email' => 'gone@example.com']);
    EmailSuppression::factory()->create(['email' => 'gone@example.com', 'scope' => EmailSuppression::SCOPE_OPTIONAL]);

    app(EmailConsentService::class)->resubscribe('gone@example.com');

    // Wanting the mail again does not make a non-existent mailbox exist.
    expect(EmailSuppression::query()->where('email', 'gone@example.com')->pluck('reason')->all())
        ->toBe([EmailSuppression::REASON_HARD_BOUNCE]);
});

/*
 * The unsubscribe endpoints. These are reached from a mail client with no
 * session, so the signature is the entire access control.
 */

it('unsubscribes from a signed link', function () {
    $url = app(EmailConsentService::class)
        ->unsubscribeUrl('reader@example.com', EmailMessage::CATEGORY_LIFECYCLE);

    $this->postJson($url)->assertOk()->assertJsonPath('unsubscribed', true)
        ->assertJsonPath('preferences_url', fn ($link) => str_contains($link, '/email/preferences?'));

    expect(EmailSuppression::query()->where('email', 'reader@example.com')->first()->scope)
        ->toBe(EmailSuppression::SCOPE_OPTIONAL);
});

it('unsubscribes from every optional category, not only the one clicked', function () {
    $url = app(EmailConsentService::class)
        ->unsubscribeUrl('reader@example.com', EmailMessage::CATEGORY_LIFECYCLE);

    $this->postJson($url)->assertOk();

    $suppression = EmailSuppression::query()->where('email', 'reader@example.com')->first();

    // Honouring only the clicked category is technically compliant and is how
    // a sender gets reported as spam by somebody who did try to leave.
    expect($suppression->blocks(EmailMessage::CATEGORY_MARKETING))->toBeTrue();
});

it('accepts the one-click POST a mail client sends without asking anyone', function () {
    $url = app(EmailConsentService::class)->unsubscribeUrl('reader@example.com');

    $this->post($url, ['List-Unsubscribe' => 'One-Click'])->assertNoContent();

    expect(EmailSuppression::query()->where('email', 'reader@example.com')->exists())->toBeTrue();
});

it('points the one-click URL at the API path while keeping the stripped signature valid', function () {
    $url = app(EmailConsentService::class)
        ->oneClickUnsubscribeUrl('a+b@c.co.il', EmailMessage::CATEGORY_LIFECYCLE);
    $strippedUrl = preg_replace('#/api/email/unsubscribe#', '/email/unsubscribe', $url, 1);

    expect(parse_url($url, PHP_URL_PATH))->toBe('/api/email/unsubscribe')
        ->and($url)->toContain('email=a%2Bb%40c.co.il')
        ->and(URL::hasValidSignature(Request::create($strippedUrl, 'POST')))->toBeTrue();

    $this->post($strippedUrl, ['List-Unsubscribe' => 'One-Click'])->assertNoContent();

    expect(EmailSuppression::query()->where('email', 'a+b@c.co.il')->exists())->toBeTrue();
});

it('rejects an unsubscribe link edited to name somebody else', function () {
    $url = app(EmailConsentService::class)->unsubscribeUrl('reader@example.com');
    $tampered = str_replace('reader%40example.com', 'victim%40example.com', $url);

    $this->postJson($tampered)->assertForbidden();
    $this->get($tampered)->assertForbidden();

    expect(EmailSuppression::query()->count())->toBe(0);
});

it('accepts a signed link whose query was re-escaped on the way, as the landing page sends it', function () {
    // Vue Router normalises the landing URL before the page reads it, turning
    // `%40` back into `@`. The signature covers the same values, so the
    // link must still work; only the escaping differs.
    $consent = app(EmailConsentService::class);
    $url = $consent->unsubscribeUrl('a+b@c.co.il', EmailMessage::CATEGORY_LIFECYCLE);
    expect($url)->toContain('email=a%2Bb%40c.co.il');

    $this->postJson(str_replace('%40', '@', $url))->assertOk()->assertJsonPath('unsubscribed', true);

    $preferences = str_replace('%40', '@', $consent->preferencesUrl('a+b@c.co.il'));
    $this->getJson($preferences)->assertOk();
    $this->postJson($preferences, ['stop_all' => false])->assertSuccessful();
});

it('still rejects a re-escaped link whose values were changed', function () {
    $url = app(EmailConsentService::class)->unsubscribeUrl('reader@example.com');
    $tampered = str_replace('reader%40example.com', 'victim@example.com', $url);

    $this->postJson($tampered)->assertForbidden();
    $this->postJson(str_replace('reader%40example.com', 'reader@example.com&category=marketing', $url))->assertForbidden();

    expect(EmailSuppression::query()->count())->toBe(0);
});

it('rejects an unsigned unsubscribe request', function () {
    $this->postJson('/email/unsubscribe?email=reader@example.com')->assertForbidden();
    $this->post('/email/unsubscribe?email=reader@example.com')->assertForbidden();
});

it('never unsubscribes on a GET, which mail scanners send to header links by themselves', function () {
    $consent = app(EmailConsentService::class);
    $url = $consent->oneClickUnsubscribeUrl('reader@example.com', EmailMessage::CATEGORY_LIFECYCLE);
    $stripped = preg_replace('#/api/email/unsubscribe#', '/email/unsubscribe', $url, 1);
    $query = parse_url($stripped, PHP_URL_QUERY);

    // A browser that opens the address lands on the page, with the signed
    // query exactly as it arrived; the page unsubscribes with a POST.
    $this->get($stripped)->assertRedirect(front_url('/email/unsubscribe').'?'.$query);
    $this->getJson($stripped)->assertRedirect(front_url('/email/unsubscribe').'?'.$query);
    $this->call('HEAD', $stripped)->assertRedirect();

    expect(EmailSuppression::query()->count())->toBe(0);
});

it('ties the unsubscribe back to the email that prompted it', function () {
    $message = EmailMessage::factory()->create([
        'to_email' => 'reader@example.com',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
    ]);

    $url = app(EmailConsentService::class)
        ->unsubscribeUrl('reader@example.com', EmailMessage::CATEGORY_LIFECYCLE);
    $this->postJson($url)->assertOk();

    expect(EmailSuppression::query()->first()->email_message_id)->toBe($message->id);
});

it('offers a way back that the unsubscribe link itself cannot forge', function () {
    $url = app(EmailConsentService::class)->unsubscribeUrl('reader@example.com');
    $resubscribeUrl = $this->postJson($url)->json('resubscribe_url');

    $this->getJson($resubscribeUrl)->assertOk()->assertJsonPath('unsubscribed', false)
        ->assertJsonPath('preferences_url', fn ($link) => str_contains($link, '/email/preferences?'));

    expect(EmailSuppression::query()->count())->toBe(0);
});

/*
 * Sending a template. The mailer is what automations and broadcasts will call,
 * so its consent behaviour has to match the gate's rather than approximate it.
 */

it('does not render a template for an address that will not receive it', function () {
    Mail::fake();
    EmailSuppression::factory()->create(['email' => 'reader@example.com']);

    $template = EmailTemplate::factory()->create([
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);

    expect(app(TemplateMailer::class)->send($template, 'reader@example.com'))->toBeFalse();

    Mail::assertNothingSent();
});

it('puts an unsubscribe link in optional mail and none in transactional', function () {
    $consent = app(EmailConsentService::class);
    $footerUrl = $consent->unsubscribeUrlFor('reader@example.com', EmailMessage::CATEGORY_MARKETING);
    $oneClickUrl = $consent->oneClickUnsubscribeUrlFor('reader@example.com', EmailMessage::CATEGORY_MARKETING);

    expect(parse_url($footerUrl, PHP_URL_PATH))
        ->toBe('/email/unsubscribe')
        ->and(parse_url($oneClickUrl, PHP_URL_PATH))
        ->toBe('/api/email/unsubscribe')
        ->and($consent->unsubscribeUrlFor('reader@example.com', EmailMessage::CATEGORY_TRANSACTIONAL))
        ->toBeNull()
        ->and($consent->oneClickUnsubscribeUrlFor('reader@example.com', EmailMessage::CATEGORY_TRANSACTIONAL))
        ->toBeNull();
});

it('always defines the unsubscribe variable, even where there is no link', function () {
    // A missing key would be a strict-mode render failure at send time, which
    // turns an editorial mistake into an outage.
    $data = app(TemplateMailer::class)->withGlobals([], 'reader@example.com', null);

    expect($data)->toHaveKey('unsubscribe_url')
        ->and($data['unsubscribe_url'])->toBe('')
        ->and($data['app']['name'])->toBe(config('app.name'));
});

it('lets the caller override a global', function () {
    $data = app(TemplateMailer::class)->withGlobals(['app' => ['name' => 'Override']]);

    expect($data['app']['name'])->toBe('Override')
        // …without wiping the siblings it did not mention.
        ->and($data['app'])->toHaveKey('support_email');
});

it('sends nothing for a template key that is not active', function () {
    Mail::fake();
    EmailTemplate::factory()->create([
        'key' => 'lifecycle.paused',
        'status' => EmailTemplate::STATUS_DRAFT,
    ]);

    expect(app(TemplateMailer::class)->sendByKey('lifecycle.paused', 'reader@example.com'))->toBeFalse();

    Mail::assertNothingSent();
});
