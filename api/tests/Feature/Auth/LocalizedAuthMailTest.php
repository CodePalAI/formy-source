<?php

use App\Mail\ProGrantOfferEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\User;
use App\Notifications\Forms\MobileEditorEmail;
use App\Notifications\ResetPassword;
use App\Notifications\Subscription\FailedPaymentNotification;
use App\Notifications\VerifyEmail;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Carbon;

/**
 * Any mailable that renders an `mail::panel` with `dir => 'ltr'` exercises the
 * bidi path these tests guard; the gift offer is simply the cheapest one to
 * build.
 */
function localizedLtrPanelMail(): ProGrantOfferEmail
{
    $offer = ProGrantOffer::create([
        'user_id' => User::factory()->create(['name' => 'רות לוי'])->id,
        'tier' => PlanPolicy::TIER_BASIC,
        'number_of_days' => 30,
        'duration_amount' => 1,
        'duration_unit' => 'month',
        'token' => ProGrantOffer::generateToken(),
        'status' => ProGrantOffer::STATUS_PENDING,
        'offer_expires_at' => Carbon::now()->addDays(ProGrantOffer::OFFER_VALID_DAYS),
    ]);

    return new ProGrantOfferEmail($offer->user, $offer, 'https://formy.test/pro-offer/' . $offer->token);
}

it('renders auth notification emails fully in Hebrew', function () {
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');
    config([
        'app.name' => 'Formy',
        'app.front_url' => 'https://formy.co.il',
    ]);

    $user = User::factory()->create([
        'email' => 'hebrew@example.com',
    ]);

    $resetMessage = (new ResetPassword('reset-token'))->toMail($user);
    $resetHtml = $resetMessage->render();

    expect($resetMessage->subject)->toBe('איפוס סיסמה ב-Formy');
    // The h1 names the task; it replaced a bare "שלום!" greeting.
    expect(str_contains($resetHtml, 'איפוס הסיסמה שלכם'))->toBeTrue();
    expect(str_contains($resetHtml, 'הקישור תקף ל-'))->toBeTrue();
    expect(str_contains($resetHtml, 'קיבלתם את המייל הזה כי התקבלה בקשה לאיפוס הסיסמה לחשבון שלכם.'))->toBeTrue();
    expect(str_contains($resetHtml, 'קישור איפוס הסיסמה יפוג בעוד'))->toBeTrue();
    expect(str_contains($resetHtml, 'בברכה,'))->toBeTrue();
    expect(str_contains($resetHtml, 'אם יש בעיה בלחיצה על הכפתור'))->toBeTrue();
    expect(str_contains($resetHtml, 'Hello!'))->toBeFalse();
    expect(str_contains($resetHtml, 'Regards,'))->toBeFalse();
    expect(str_contains($resetHtml, "If you're having trouble"))->toBeFalse();
    expect(str_contains($resetHtml, 'Reset Password Notification'))->toBeFalse();

    $verifyMessage = (new VerifyEmail())->toMail($user);
    $verifyHtml = $verifyMessage->render();

    expect($verifyMessage->subject)->toBe('אימות כתובת המייל ב-Formy');
    expect(str_contains($verifyHtml, 'אישור מהיר של הכתובת.'))->toBeTrue();
    expect(str_contains($verifyHtml, 'אפשר גם ללחוץ על הכפתור למטה כדי לאמת את כתובת המייל שלכם.'))->toBeTrue();
    expect(preg_match('/הקוד לאימות המייל שלכם: <strong[^>]*>\d{6}<\/strong>/u', $verifyHtml))->toBe(1);
    expect(str_contains($verifyHtml, 'אם לא יצרתם חשבון, אין צורך לבצע פעולה כלשהי.'))->toBeTrue();
    expect(str_contains($verifyHtml, 'בברכה,'))->toBeTrue();
    expect(str_contains($verifyHtml, 'אם יש בעיה בלחיצה על הכפתור'))->toBeTrue();
    expect(str_contains($verifyHtml, 'Hello!'))->toBeFalse();
    expect(str_contains($verifyHtml, 'Regards,'))->toBeFalse();
    expect(str_contains($verifyHtml, "If you're having trouble"))->toBeFalse();
    expect(str_contains($verifyHtml, 'Verify Email Address'))->toBeFalse();
});

it('renders Hebrew mail layout with RTL direction and logical text alignment', function () {
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');

    $user = User::factory()->create();
    $html = (new ResetPassword('reset-token'))->toMail($user)->render();

    // The wrapping <html> element must declare Hebrew + rtl, and the content
    // cell carries explicit direction/alignment for email clients that do not
    // fully honor logical CSS values.
    expect(str_contains($html, 'lang="he"'))->toBeTrue();
    expect(str_contains($html, 'dir="rtl"'))->toBeTrue();
    expect(str_contains($html, 'text-align: right'))->toBeTrue();

    expect(str_contains($html, 'direction: rtl'))->toBeTrue();
});

it('keeps technical mail panels LTR inside Hebrew RTL emails', function () {
    $this->app->setLocale('he');
    $this->app->setFallbackLocale('he');
    config([
        'app.name' => 'Formy',
        'app.front_url' => 'https://formy.co.il',
    ]);

    $html = localizedLtrPanelMail()->render();

    expect(str_contains($html, 'dir="rtl"'))->toBeTrue();
    expect(str_contains($html, 'dir="ltr"'))->toBeTrue();
    expect(str_contains($html, 'ltr-content'))->toBeTrue();
    expect($html)->toContain('panel-item ltr-content break-all', 'word-break: break-all');
    expect(str_contains($html, 'unicode-bidi: plaintext'))->toBeTrue();
});

it('renders Formy mailables in Hebrew even when the worker locale drifted to English', function () {
    $this->app->setLocale('en');
    $this->app->setFallbackLocale('en');

    $mail = localizedLtrPanelMail();
    $html = $mail->render();

    expect($mail->subject)->toContain('מתנה בשבילכם');
    expect($html)->toContain('lang="he"');
    expect($html)->toContain('dir="rtl"');
    expect($html)->toContain('כל הזכויות שמורות.');
    expect($html)->not->toContain('A gift for you');
    expect($html)->not->toContain('All rights reserved.');
});

it('renders Formy notifications in Hebrew even when the worker locale drifted to English', function () {
    $this->app->setLocale('en');
    $this->app->setFallbackLocale('en');

    $user = User::factory()->create();
    $reset = new ResetPassword('reset-token');
    $verify = new VerifyEmail();

    $renderNotification = function ($notification) use ($user) {
        $previousLocale = $this->app->getLocale();
        $this->app->setLocale($notification->locale);

        try {
            $message = $notification->toMail($user);

            return [$message, (string) $message->render()];
        } finally {
            $this->app->setLocale($previousLocale);
        }
    };

    [$resetMessage, $resetHtml] = $renderNotification($reset);
    [$verifyMessage, $verifyHtml] = $renderNotification($verify);

    expect($reset->locale)->toBe('he');
    expect($verify->locale)->toBe('he');
    expect((new MobileEditorEmail('test-form'))->locale)->toBe('he');
    expect((new FailedPaymentNotification())->locale)->toBe('he');
    expect($resetMessage->subject)->toBe('איפוס סיסמה ב-NotionForms TESTING');
    expect($verifyMessage->subject)->toBe('אימות כתובת המייל ב-NotionForms TESTING');
    expect($resetHtml)->toContain('lang="he"');
    expect($resetHtml)->toContain('dir="rtl"');
    expect($verifyHtml)->toContain('lang="he"');
    expect($verifyHtml)->toContain('dir="rtl"');
});
