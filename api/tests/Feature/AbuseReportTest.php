<?php

use App\Mail\AbuseReportMail;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    Mail::fake();
    Config::set('formy.moderation.recipient', 'moderation@formy.test');
});

it('accepts a valid abuse report and queues the mail to the configured recipient', function () {
    $response = $this->postJson(route('abuse.report'), [
        'reason' => 'הסתה, גזענות או דברי שנאה',
        'reported_url' => 'https://formy.co.il/forms/xrilba',
        'details' => 'הטופס מכיל תוכן פוגעני שיש להסיר.',
        'reporter_email' => 'reporter@example.com',
        'website' => '',
    ]);

    $response->assertStatus(202);
    $response->assertJsonStructure(['message']);

    Mail::assertQueued(AbuseReportMail::class, function ($mail) {
        return $mail->hasTo('moderation@formy.test')
            && $mail->payload['reported_url'] === 'https://formy.co.il/forms/xrilba'
            && $mail->payload['reason'] === 'הסתה, גזענות או דברי שנאה';
    });
});

it('accepts a report without a reporter email', function () {
    $this->postJson(route('abuse.report'), [
        'reason' => 'ספאם או שימוש לרעה בשירות',
        'reported_url' => 'https://formy.co.il/forms/abcdef',
        'details' => 'שימוש חוזר ונשנה לרעה בשירות.',
    ])->assertStatus(202);

    Mail::assertQueued(AbuseReportMail::class);
});

it('falls back to ADMIN_EMAILS when no moderation recipient is configured', function () {
    Config::set('formy.moderation.recipient', null);
    Config::set('opnform.admin_emails', ['admin@formy.test']);

    $this->postJson(route('abuse.report'), [
        'reason' => 'הונאה, פישינג או ניסיון לגניבת פרטים',
        'reported_url' => 'https://formy.co.il/forms/ghijkl',
        'details' => 'הטופס מנסה לדוג פרטי אשראי.',
    ])->assertStatus(202);

    Mail::assertQueued(AbuseReportMail::class, fn ($mail) => $mail->hasTo('admin@formy.test'));
});

it('returns 503 when no recipient is configured at all', function () {
    Config::set('formy.moderation.recipient', null);
    Config::set('opnform.admin_emails', []);

    $this->postJson(route('abuse.report'), [
        'reason' => 'ספאם או שימוש לרעה בשירות',
        'reported_url' => 'https://formy.co.il/forms/mnopqr',
        'details' => 'תוכן פוגעני שיש לבדוק.',
    ])->assertStatus(503);

    Mail::assertNothingQueued();
});

it('rejects submissions that fill the honeypot', function () {
    $this->postJson(route('abuse.report'), [
        'reason' => 'ספאם',
        'reported_url' => 'https://formy.co.il/forms/spam',
        'details' => 'spam spam spam spam',
        'website' => 'http://spam.example.com',
    ])->assertStatus(422);

    Mail::assertNothingQueued();
});

it('rejects reports that are missing required fields', function () {
    $this->postJson(route('abuse.report'), [
        'reason' => '',
        'reported_url' => '',
        'details' => 'short',
    ])->assertStatus(422);

    Mail::assertNothingQueued();
});
